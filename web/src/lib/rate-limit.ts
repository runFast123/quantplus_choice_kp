import { createHmac } from "node:crypto";

/** How many tries each form allows (ADR-079). Generous for a person; too few to guess a password or flood an inbox. */
export const AUTH_LIMITS = {
  signIn: { perEmail: { max: 10, windowSeconds: 15 * 60 }, perIp: { max: 50, windowSeconds: 15 * 60 } },
  signUp: { perEmail: { max: 3, windowSeconds: 60 * 60 }, perIp: { max: 5, windowSeconds: 60 * 60 } },
  email: { perEmail: { max: 3, windowSeconds: 60 * 60 }, perIp: { max: 20, windowSeconds: 60 * 60 } },
} as const;

export type AuthAction = keyof typeof AUTH_LIMITS;

/** What each form says when its limit is reached. */
export const LIMIT_MESSAGE: Record<AuthAction, string> = {
  signIn: "Too many sign-in attempts. Wait 15 minutes, then try again.",
  signUp: "Too many sign-ups from here just now. Wait an hour, then try again.",
  email: "Too many emails were asked for just now. Wait an hour, then try again.",
};

/**
 * The counter's key: the action, what is counted, and a keyed hash of the value. The email or address itself never
 * reaches the database, and without the server's secret the hash can't be turned back into one.
 */
export function rateBucket(action: AuthAction, kind: "email" | "ip", value: string, pepper: string): string {
  const digest = createHmac("sha256", `rate-limit:${pepper}`).update(value.trim().toLowerCase()).digest("hex").slice(0, 40);
  return `${action}:${kind}:${digest}`;
}
