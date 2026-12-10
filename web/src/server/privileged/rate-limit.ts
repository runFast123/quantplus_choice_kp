import "server-only";

import { headers } from "next/headers";
import { AUTH_LIMITS, rateBucket, type AuthAction } from "@/lib/rate-limit";
import { serviceRole } from "./service-role";

/**
 * Attempt limits for the sign-in, sign-up and email forms (ADR-079). Supabase Auth sees every request coming from our
 * server, so its own per-address limits can't tell visitors apart; we count per hashed email and per hashed network
 * address in private.rate_limits. Neither the email nor the address is stored or logged.
 *
 * If the counter can't be reached the attempt goes ahead (Supabase Auth still has its own project-wide limits): a
 * database hiccup must not lock everyone out of signing in.
 */
async function clientIp(): Promise<string> {
  const h = await headers();
  // Vercel sets both and overwrites any value a client sends.
  return h.get("x-real-ip")?.trim() || h.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

export async function allowAuthAttempt(action: AuthAction, email: string): Promise<boolean> {
  const pepper = process.env.QP_SECRETS_KEY_V1 ?? "";
  const limits = AUTH_LIMITS[action];
  const ip = await clientIp();
  try {
    const db = serviceRole();
    const [byEmail, byIp] = await Promise.all([
      db.rpc("svc_rate_limit_hit", { p_bucket: rateBucket(action, "email", email, pepper), p_max: limits.perEmail.max, p_window_seconds: limits.perEmail.windowSeconds }),
      db.rpc("svc_rate_limit_hit", { p_bucket: rateBucket(action, "ip", ip, pepper), p_max: limits.perIp.max, p_window_seconds: limits.perIp.windowSeconds }),
    ]);
    if (byEmail.error || byIp.error) {
      console.error("rate limit check failed", action, byEmail.error?.code ?? byIp.error?.code);
      return true;
    }
    return byEmail.data !== false && byIp.data !== false;
  } catch {
    console.error("rate limit check failed", action);
    return true;
  }
}
