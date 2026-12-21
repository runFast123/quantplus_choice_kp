/**
 * Read every page of a PostgREST query (it returns at most 1,000 rows a call). An error on ANY page throws: treating it
 * as "no more rows" would hand back a silently truncated series (a chart or a trade log missing its newest or oldest
 * sessions with no sign anything was wrong).
 */
export async function readAllPages<Row>(
  readPage: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: { message: string } | null }>,
  pageSize: number,
  what = "rows",
): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await readPage(from, from + pageSize - 1);
    if (error) throw new Error(`${what}: page at ${from} failed: ${error.message}`);
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < pageSize) return out;
  }
}
