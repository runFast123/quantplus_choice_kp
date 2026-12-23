import "server-only";

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { WealthIndex, WealthPack } from "@/lib/wealth-report";
import { isPlatformAdmin } from "./admin";
import { PrivilegedError } from "./guards";
import { serviceRole } from "./service-role";

/**
 * QuantGrowth's private data (ADR-096). The owner's prices and signals sit in a Storage bucket no member can read;
 * the simulation runs here on the server and only its results leave. Every caller checks `wealthAccess` first.
 */
const BUCKET = "wealth-data";
const POINTER_TTL = 10 * 60_000;
const MAX_CACHED = 80;

/** Development and tests only: read the files from a folder instead. Never on the deployed site. */
const localDir = () => (process.env.VERCEL ? null : process.env.WEALTH_DATA_DIR || null);

export type WealthAccess = "member" | "preview" | null;

/**
 * Who may open the page: everyone once a platform admin has turned it on, platform admins before that ("preview").
 * A setting that can't be read counts as hidden.
 */
export const wealthAccess = cache(async (userId: string): Promise<WealthAccess> => {
  if (localDir()) return "member";
  const { data } = await serviceRole().from("page_settings").select("status").eq("key", "wealth").maybeSingle();
  if (data?.status === "live") return "member";
  return (await isPlatformAdmin(userId)) ? "preview" : null;
});

async function readObject(path: string): Promise<Buffer | null> {
  const dir = localDir();
  if (dir) return readFile(join(dir, ...path.split("/"))).catch(() => null);
  const { data, error } = await serviceRole().storage.from(BUCKET).download(path);
  if (error || !data) return null;
  return Buffer.from(await data.arrayBuffer());
}
const unpack = <T,>(b: Buffer) => JSON.parse(gunzipSync(b).toString("utf8")) as T;

let current: { at: number; index: WealthIndex } | null = null;
const packs = new Map<string, WealthPack>();

/** The stock list, calendar and data quality; null when no data has been loaded. */
export async function getWealthIndex(): Promise<WealthIndex | null> {
  if (current && Date.now() - current.at < POINTER_TTL) return current.index;
  const pointer = await readObject("current.json");
  if (!pointer) return current?.index ?? null;
  const { snapshot } = JSON.parse(pointer.toString("utf8")) as { snapshot: string };
  if (current?.index.snapshot !== snapshot) {
    const file = await readObject(`${snapshot}/index.json.gz`);
    if (!file) return current?.index ?? null;
    current = { at: Date.now(), index: unpack<WealthIndex>(file) };
  } else current = { at: Date.now(), index: current.index };
  return current.index;
}

/** The files of the chosen stocks, all from one snapshot. `symbols` must come from the index. */
export async function getWealthPacks(index: WealthIndex, symbols: string[]): Promise<WealthPack[]> {
  const known = new Set(index.stocks.map((s) => s.symbol));
  return Promise.all(
    symbols.map(async (s) => {
      if (!known.has(s)) throw new PrivilegedError("NOT_FOUND");
      const key = `${index.snapshot}/s/${s}.json.gz`;
      const hit = packs.get(key);
      if (hit) return hit;
      const file = await readObject(key);
      if (!file) throw new PrivilegedError("NOT_FOUND");
      const pack = unpack<WealthPack>(file);
      if (packs.size >= MAX_CACHED) packs.delete(packs.keys().next().value!);
      packs.set(key, pack);
      return pack;
    }),
  );
}

/** A generous limit for a person; it stops one account copying the whole signal history. A failed count lets the run go. */
export async function allowWealthRun(userId: string, what: "run" | "chart" = "run"): Promise<boolean> {
  const who = createHash("sha256").update(userId).digest("hex").slice(0, 40);
  const { data, error } = await serviceRole().rpc("svc_rate_limit_hit", { p_bucket: `${what === "chart" ? "wealth-chart" : "wealth"}:${who}`, p_max: 60, p_window_seconds: 600 });
  if (error) console.error("rate limit check failed", "wealth", error.code);
  return data !== false;
}

export interface PageSetting {
  key: string;
  status: "live" | "hidden";
  updatedAt: string | null;
}

/** The console's switch for optional pages. Platform admins only; empty until migration 85 is applied. */
export async function getPageSettings(actorId: string): Promise<PageSetting[]> {
  if (!(await isPlatformAdmin(actorId))) throw new PrivilegedError("NOT_AUTHORIZED");
  const { data } = await serviceRole().from("page_settings").select("key, status, updated_at").order("key");
  return ((data ?? []) as { key: string; status: "live" | "hidden"; updated_at: string | null }[]).map((r) => ({ key: r.key, status: r.status, updatedAt: r.updated_at }));
}

/** The database function checks the caller's own token again and writes the audit row. */
export async function setPageStatus(actorId: string, db: SupabaseClient, key: string, status: "live" | "hidden"): Promise<void> {
  if (!(await isPlatformAdmin(actorId))) throw new PrivilegedError("NOT_AUTHORIZED");
  const { error } = await db.rpc("set_page_status", { p_key: key, p_status: status });
  if (error) throw new PrivilegedError(error.message);
}
