// Matches api.max_rows in supabase/config.toml. The caller must order by
// the same unique id and apply gt("id", after) on every subsequent page.
export async function readById<T extends { id: string }>(
  read: (after: string | undefined, limit: number) => Promise<T[]>,
  signal: AbortSignal,
) {
  const limit = 1000;
  const rows: T[] = [];
  let after: string | undefined;
  for (;;) {
    signal.throwIfAborted();
    const page = await read(after, limit);
    signal.throwIfAborted();
    rows.push(...page);
    if (page.length < limit) return rows;
    const last = page[page.length - 1].id;
    if (!last || last === after) throw new Error("Не удалось получить следующую страницу");
    after = last;
  }
}
