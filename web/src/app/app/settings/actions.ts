"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { CONSENT_VERSION } from "@/lib/consents";
import { friendlyDbError, type ActionState } from "@/lib/errors";
import { RULE_KEYS } from "@/lib/rules";
import { getLiveRuleKeys } from "@/server/live-rules";
import { applyConsentWithdrawal, deleteAccount } from "@/server/privileged/account";
import { PrivilegedError } from "@/server/privileged/guards";
import { sendTestPush } from "@/server/privileged/push";
import { can, requireSession } from "@/server/session";

export async function updateProfile(_: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  const full_name = String(form.get("full_name") ?? "").trim().slice(0, 120) || null;
  const rawPhone = String(form.get("phone") ?? "").replace(/[\s-]/g, "");
  if (rawPhone && !/^\+?[0-9]{10,15}$/.test(rawPhone)) return { error: "Phone should be 10–15 digits, optionally starting with +." };
  const { error } = await s.supabase.from("profiles").update({ full_name, phone: rawPhone || null }).eq("user_id", s.userId);
  if (error) return { error: friendlyDbError(error.message) };
  revalidatePath("/app", "layout");
  return { ok: true, message: "Profile saved." };
}

export async function changePassword(_: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  const password = String(form.get("password") ?? "");
  if (password.length < 8) return { error: "Use at least 8 characters." };
  if (password !== form.get("confirm")) return { error: "The two passwords don't match." };
  const { error } = await s.supabase.auth.updateUser({ password });
  if (error) return { error: error.message };
  return { ok: true, message: "Password updated." };
}

/**
 * Grant or withdraw a consent. Withdrawing has consequences the spec requires:
 * ai_processing → AI keys removed.
 */
export async function setConsent(purpose: string, granted: boolean): Promise<ActionState> {
  const s = await requireSession();
  if (!(purpose in CONSENT_VERSION)) return { error: "Unknown consent." };
  if (!granted && (purpose === "terms" || purpose === "privacy_policy")) {
    return { error: "These are required to use QuantsPulse. To withdraw them, delete your account." };
  }
  if (granted) {
    const { error } = await s.supabase.from("user_consents").insert({ purpose, version: CONSENT_VERSION[purpose] });
    if (error) return { error: friendlyDbError(error.message) };
  } else {
    const { error } = await s.supabase
      .from("user_consents")
      .update({ withdrawn_at: new Date().toISOString() })
      .eq("purpose", purpose)
      .is("withdrawn_at", null);
    if (error) return { error: friendlyDbError(error.message) };
    try {
      await applyConsentWithdrawal(s.userId, purpose);
    } catch {
      return { error: "Your consent is withdrawn, but we couldn't remove your AI keys. Delete them under Integrations, or try again." };
    }
  }
  revalidatePath("/app/settings");
  revalidatePath("/app/integrations");
  return { ok: true };
}

export async function deleteMyAccount(_: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  if (form.get("confirm") !== "DELETE") return { error: "Type DELETE to confirm." };
  try {
    await deleteAccount(s.userId);
  } catch (e) {
    return { error: e instanceof PrivilegedError ? e.message : "We couldn't delete the account. Nothing was removed from your workspace data." };
  }
  await s.supabase.auth.signOut();
  redirect("/?deleted=1");
}

// ---------- Browser notifications (Web Push) ----------

const pushSubscription = z.object({
  endpoint: z.url().startsWith("https://").max(1000),
  keys: z.object({ p256dh: z.string().min(40).max(200), auth: z.string().min(10).max(60) }),
});

/** Turn notifications on in this browser. Re-subscribing the same browser replaces its row. */
export async function savePushSubscription(subscription: unknown, userAgent: string): Promise<ActionState> {
  const s = await requireSession();
  const parsed = pushSubscription.safeParse(subscription);
  if (!parsed.success) return { error: "Your browser sent a subscription we can't use. Try again." };
  const { endpoint, keys } = parsed.data;
  await s.supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
  const { error } = await s.supabase
    .from("push_subscriptions")
    .insert({ endpoint, p256dh: keys.p256dh, auth: keys.auth, user_agent: String(userAgent ?? "").slice(0, 300) || null });
  if (error) return { error: friendlyDbError(error.message) };
  await s.supabase.rpc("track_event", { p_event_type: "push_enabled" });
  revalidatePath("/app", "layout");
  return { ok: true, message: "Notifications are on in this browser." };
}

export async function removePushSubscription(endpoint: string): Promise<ActionState> {
  const s = await requireSession();
  const parsed = z.url().max(1000).safeParse(endpoint);
  if (!parsed.success) return { error: "Unknown browser." };
  const { error } = await s.supabase.from("push_subscriptions").delete().eq("endpoint", parsed.data);
  if (error) return { error: friendlyDbError(error.message) };
  await s.supabase.rpc("track_event", { p_event_type: "push_disabled" });
  revalidatePath("/app", "layout");
  return { ok: true, message: "Notifications are off in this browser." };
}

export async function sendTestPushAction(): Promise<ActionState> {
  const s = await requireSession();
  if (!s.activeTenantId) return { error: "No active workspace." };
  try {
    const { sent } = await sendTestPush(s.userId, s.activeTenantId);
    return sent ? { ok: true, message: "Test sent. It should appear in a few seconds." } : { error: "The browser didn't accept it. Turn notifications off and on again." };
  } catch (e) {
    return { error: e instanceof PrivilegedError ? e.message : "Couldn't send the test." };
  }
}

// ---------- Which rules message you about stocks you hold (migration 50) ----------

/** Save the rules whose closed trades message you when you hold the stock. None ticked is allowed: no such messages. */
export async function saveExitRules(_: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  const picked = form.getAll("rule").map(String);
  // Only the live rules are offered (ADR-086). A rule that is hidden now keeps its earlier tick, so the choice is still
  // there if the rule goes live again.
  const live = await getLiveRuleKeys(s.supabase);
  if (!picked.every((k) => live.includes(k))) return { error: "One of those rules doesn't exist." };
  const { data: before } = await s.supabase.from("notification_prefs").select("exit_rules").maybeSingle();
  const kept = ((before?.exit_rules ?? []) as string[]).filter((k) => !live.includes(k));
  const exit_rules = RULE_KEYS.filter((k) => picked.includes(k) || kept.includes(k));
  // The Stay-in Plan's message is a paid feature (migration 61): saved only when the plan includes it.
  const stay = can(s, "stay_in") ? { stay_in: form.get("stay_in") === "on" } : {};
  const { data, error } = await s.supabase
    .from("notification_prefs")
    .upsert({ exit_rules, ...stay }, { onConflict: "user_id,tenant_id" })
    .select("exit_rules");
  if (error) return { error: friendlyDbError(error.message) };
  if (!data?.length) return { error: "We couldn't save that in this workspace." };
  revalidatePath("/app/settings");
  return {
    ok: true,
    message: picked.length ? "Saved. Only the ticked rules will message you." : "Saved. No rule will message you about stocks you hold.",
  };
}
