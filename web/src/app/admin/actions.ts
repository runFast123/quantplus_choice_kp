"use server";

import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/lib/errors";
import {
  ADMIN_COUNTS_TAG,
  activatePlan,
  isPlatformAdmin,
  reviewPriceCheck,
  triggerMarketAnalytics,
  triggerResearchRefresh,
  triggerEodNotifier,
  triggerEodSync,
} from "@/server/privileged/admin";
import { ingestNews } from "@/server/privileged/news";
import { RULE_SETTINGS_TAG, setRuleStatus } from "@/server/privileged/rules";
import { PrivilegedError } from "@/server/privileged/guards";
import { setPageStatus } from "@/server/privileged/wealth";
import { requireSession } from "@/server/session";

const schema = z.object({
  userId: z.string().uuid(),
  tenantId: z.string().uuid(),
  plan: z.enum(["basic", "pro", "pro_plus"]),
  months: z.coerce.number().int().min(1).max(24),
  amountRupees: z.coerce.number().min(0),
  method: z.enum(["upi", "bank_transfer", "cash", "other"]),
  reference: z.string().trim().max(80).optional(),
});

export async function activatePlanAction(_: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;
  try {
    const sub = await activatePlan(s.userId, {
      userId: d.userId,
      tenantId: d.tenantId,
      plan: d.plan,
      months: d.months,
      amountPaise: Math.round(d.amountRupees * 100),
      method: d.method,
      reference: d.reference,
    });
    revalidatePath("/admin");
    updateTag(ADMIN_COUNTS_TAG);
    return { ok: true, message: `Activated ${sub.plan_code} until ${new Date(sub.current_period_end).toLocaleDateString("en-IN")}.` };
  } catch (e) {
    const m = e instanceof PrivilegedError ? e.message : "";
    return { error: m.includes("NOT_AUTHORIZED") ? "Not a platform admin." : m.includes("USER_NOT_IN_TENANT") ? "User isn't in that workspace." : m.includes("INVALID_INPUT") ? "Months must be 1–24." : "Activation failed." };
  }
}

const priceReview = z.object({
  symbol: z.string().trim().min(1).max(40),
  exchange: z.enum(["NSE", "BSE"]),
  day: z.iso.date(),
  status: z.enum(["real", "bad", "suspect"]),
});

/** An admin's verdict on a day whose price looked wrong (ADR-053). */
export async function reviewPriceAction(_: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  const parsed = priceReview.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  try {
    const r = await reviewPriceCheck(s.userId, parsed.data);
    revalidatePath("/admin");
    updateTag(ADMIN_COUNTS_TAG);
    const verdict = parsed.data.status === "real" ? "Marked real" : parsed.data.status === "bad" ? "Set aside" : "Back to waiting";
    return { ok: true, message: r.rebuilt ? `${verdict}; the rules on this stock were worked out again.` : `${verdict}.` };
  } catch (e) {
    const m = e instanceof PrivilegedError ? e.message : "";
    return { error: m.includes("NOT_AUTHORIZED") ? "Not a platform admin." : m.includes("NOT_FOUND") ? "That day is no longer flagged." : "The review didn't save." };
  }
}

export async function fetchNewsNow(): Promise<ActionState> {
  const s = await requireSession();
  if (!(await isPlatformAdmin(s.userId))) return { error: "Not a platform admin." };
  try {
    const r = await ingestNews({ searchSymbols: 40 });
    revalidatePath("/admin");
    updateTag(ADMIN_COUNTS_TAG);
    const failed = r.sources.filter((x) => x.status === "error").length;
    return { ok: true, message: `${r.inserted} new headlines, ${r.linked} stock links, ${r.researchRows ?? 0} notes rebuilt${failed ? `; ${failed} source(s) failed` : ""} (${Math.round(r.durationMs / 1000)}s).` };
  } catch (e) {
    return { error: `Ingestion failed: ${(e as Error).message}` };
  }
}

export async function refreshMarketAnalyticsAction(): Promise<ActionState> {
  const s = await requireSession();
  if (!(await isPlatformAdmin(s.userId))) return { error: "Not a platform admin." };
  try {
    const res = await triggerMarketAnalytics(s.userId, 10);
    revalidatePath("/admin");
    updateTag(ADMIN_COUNTS_TAG);
    return {
      ok: true,
      message: `Analytics refreshed: ${res.quotes} quotes updated, ${res.signals} signals produced, ${res.rsi_events} RSI milestones calculated, ${res.signal_checks} signal checks written.`,
    };
  } catch (e) {
    return { error: `Analytics calculation failed: ${(e as Error).message}` };
  }
}

export async function refreshResearchNotesAction(): Promise<ActionState> {
  const s = await requireSession();
  if (!(await isPlatformAdmin(s.userId))) return { error: "Not a platform admin." };
  try {
    const res = await triggerResearchRefresh(s.userId);
    revalidatePath("/admin");
    updateTag(ADMIN_COUNTS_TAG);
    return {
      ok: true,
      message: `Research notes rebuild complete: ${res.rows} symbols updated with multi-factor stances.`,
    };
  } catch (e) {
    return { error: `Research notes rebuild failed: ${(e as Error).message}` };
  }
}

export async function runEodNotifierAction(): Promise<ActionState> {
  const s = await requireSession();
  if (!(await isPlatformAdmin(s.userId))) return { error: "Not a platform admin." };
  try {
    const res = await triggerEodNotifier(s.userId);
    revalidatePath("/admin");
    updateTag(ADMIN_COUNTS_TAG);
    return {
      ok: true,
      message: `EOD Notifier executed successfully: alerts, exit signals, and plan expiries dispatched (${JSON.stringify(res)}).`,
    };
  } catch (e) {
    return { error: `EOD Notifier execution failed: ${(e as Error).message}` };
  }
}

export async function syncEodMarketPricesAction(_: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  if (!(await isPlatformAdmin(s.userId))) return { error: "Not a platform admin." };

  const rawScope = form.get("scope")?.toString() || "active";
  const customSymbolsRaw = form.get("customSymbols")?.toString() || "";
  const daysRaw = Number(form.get("days")?.toString() || 10);
  // An unchecked checkbox is absent from the form, so absence means "off".
  const rawIncludeToday = form.get("includeToday")?.toString();
  const includeToday = rawIncludeToday === "true" || rawIncludeToday === "on";

  const scope = rawScope === "top" || rawScope === "all" || rawScope === "custom" ? rawScope : "active";
  const days = Number.isFinite(daysRaw) && daysRaw > 0 ? daysRaw : 10;
  const symbols = scope === "custom" && customSymbolsRaw
    ? customSymbolsRaw.split(/[,;\s]+/).map((t) => t.trim().toUpperCase()).filter(Boolean)
    : undefined;

  try {
    const report = await triggerEodSync(s.userId, { scope, symbols, days, includeToday });
    revalidatePath("/admin");
    updateTag(ADMIN_COUNTS_TAG);
    return {
      ok: true,
      message: `✓ EOD Ingestion Complete: ${report.symbolsUpdated}/${report.symbolsTargeted} symbols updated (${report.candlesUpserted} candles written). Analytics recalculated for ${Object.keys(report.analyticsTotals).length > 0 ? "active" : "0"} symbols. Finished in ${(report.durationMs / 1000).toFixed(1)}s.`,
    };
  } catch (e) {
    return { error: `EOD Ingestion failed: ${(e as Error).message}` };
  }
}


const ruleSwitch = z.object({ key: z.string().trim().regex(/^[a-z0-9_]{2,40}$/), status: z.enum(["live", "hidden"]) });

/** Switch a signal rule Live or Hidden for every member (ADR-086). Platform admins only: checked here and again in the database. */
export async function setRuleStatusAction(input: { key: string; status: "live" | "hidden" }): Promise<ActionState> {
  const s = await requireSession();
  const parsed = ruleSwitch.safeParse(input);
  if (!parsed.success) return { error: "That isn't a rule." };
  try {
    const r = await setRuleStatus(s.userId, s.supabase, parsed.data.key, parsed.data.status);
    updateTag(RULE_SETTINGS_TAG);
    updateTag(ADMIN_COUNTS_TAG);
    revalidatePath("/", "layout");
    const word = parsed.data.status === "live" ? "live: every member sees it now" : "hidden: no member sees it now";
    return { ok: true, message: r.refreshed ? `Saved. The rule is ${word}.` : `Saved. The rule is ${word}. The stock lists catch up after tonight's run.` };
  } catch (e) {
    const m = e instanceof PrivilegedError ? e.message : "";
    return { error: m.includes("NOT_AUTHORIZED") ? "Not a platform admin." : m.includes("NOT_FOUND") ? "That rule isn't in the list." : "The switch didn't save." };
  }
}

/** Show or hide an optional page for every member (ADR-096). Platform admins only: checked here and again in the database. */
export async function setPageStatusAction(input: { key: string; status: "live" | "hidden" }): Promise<ActionState> {
  const s = await requireSession();
  const parsed = ruleSwitch.safeParse(input);
  if (!parsed.success) return { error: "That isn't a page." };
  try {
    await setPageStatus(s.userId, s.supabase, parsed.data.key, parsed.data.status);
    revalidatePath("/", "layout");
    return { ok: true, message: parsed.data.status === "live" ? "Saved. Every member sees the page now." : "Saved. Only platform admins see the page now." };
  } catch (e) {
    const m = e instanceof PrivilegedError ? e.message : "";
    return { error: m.includes("NOT_AUTHORIZED") ? "Not a platform admin." : "The switch didn't save." };
  }
}
