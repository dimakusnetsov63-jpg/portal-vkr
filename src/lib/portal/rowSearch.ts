/**
 * PortalContext replaces a changed row with a new object. Index by that object,
 * not its database id: edits, day snapshots and session changes must never
 * reuse text from another version. Unreferenced rows are garbage collectable.
 */
export function rowSearchText<T extends object>(fields: (row: T) => (string | null | undefined)[]) {
  const index = new WeakMap<T, string>();
  return (row: T) => {
    let text = index.get(row);
    if (text === undefined) {
      text = fields(row).filter(Boolean).join(" ").toLowerCase();
      index.set(row, text);
    }
    return text;
  };
}
