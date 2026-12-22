/** Up to this many stocks, headlines are read from the stocks' own links instead of walking the whole feed. */
export const STOCK_FIRST_MAX = 10;

/**
 * How many links to ask for to fill `limit` headlines. One stock links an article once; several stocks can share one,
 * so more are read and `uniqueNewest` drops the repeats.
 */
export function linksToRead(limit: number, symbols: number): number {
  return symbols === 1 ? limit : Math.min(1000, limit * 3);
}

/**
 * The first `limit` different articles of links sorted newest first, or null when repeats used up the links that were
 * read while more may exist (the caller then reads the feed instead, so a list is never short by accident).
 */
export function uniqueNewest<T extends { id: number }>(rows: T[], limit: number, read: number): T[] | null {
  const seen = new Set<number>();
  const out = rows.filter((r) => !seen.has(r.id) && seen.add(r.id)).slice(0, limit);
  return out.length === limit || rows.length < read ? out : null;
}
