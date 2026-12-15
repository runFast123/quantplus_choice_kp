/**
 * What a browser notification says and where clicking it goes, from an in-app notification row.
 * Pure, so the sender (server/privileged/push.ts) and the tests agree.
 */
export interface PushPayload {
  title: string;
  body: string;
  /** App path opened on click. */
  url: string;
  /** Replaces an earlier notification with the same tag instead of stacking. */
  tag: string;
}

const SYMBOL = /^[A-Z0-9&\-.]{1,20}$/;

export function notificationUrl(type: string, data: Record<string, unknown> | null | undefined): string {
  const symbol = typeof data?.symbol === "string" && SYMBOL.test(data.symbol) ? data.symbol : null;
  switch (type) {
    // Each opens the stock, at the part the notification is about (ADR-082; the Alerts page is hidden for now).
    case "price_alert":
      return symbol ? `/app/markets/${encodeURIComponent(symbol)}` : "/app/markets";
    case "exit_signal":
      return symbol ? `/app/markets/${encodeURIComponent(symbol)}#trades` : "/app/signals";
    case "research_stance":
      return symbol ? `/app/markets/${encodeURIComponent(symbol)}#research` : "/app/research";
    case "holding_adjusted":
      return "/app/portfolio#adjustments";
    case "plan_expiry":
      return "/app/billing";
    default:
      return "/app";
  }
}

export function toPushPayload(n: {
  id: string;
  type: string;
  title: string;
  body?: string | null;
  data?: Record<string, unknown> | null;
}): PushPayload {
  return {
    title: n.title.slice(0, 120),
    body: (n.body ?? "").slice(0, 240),
    url: notificationUrl(n.type, n.data),
    tag: `${n.type}:${n.id}`,
  };
}
