type Reply = { version: string; rows: unknown[] | null };
type Entry<T> = { version: string; value: T };

// No optimistic reads. Reuse an array only after the server recalculates
// the same fingerprint under the current viewer's row-level policies.
export function validatedReads<T>(
  capacity: number,
  fetchVersion: (key: string, known: string | undefined, signal: AbortSignal) => Promise<Reply>,
  decode: (rows: unknown[]) => T,
) {
  const entries = new Map<string, Entry<T>>();
  let generation = 0;
  return {
    clear() {
      generation++;
      entries.clear();
    },
    async read(key: string, signal: AbortSignal): Promise<T> {
      signal.throwIfAborted();
      const current = generation;
      const previous = entries.get(key);
      const reply = await fetchVersion(key, previous?.version, signal);
      signal.throwIfAborted();
      if (current !== generation) throw new DOMException("Read cancelled", "AbortError");
      if (!reply || typeof reply.version !== "string" || !reply.version) {
        throw new Error("Не удалось проверить версию данных");
      }
      let entry: Entry<T>;
      if (Array.isArray(reply.rows)) {
        entry = { version: reply.version, value: decode(reply.rows) };
      } else if (reply.rows === null && previous && reply.version === previous.version) {
        entry = previous;
      } else {
        throw new Error("Неполный ответ при проверке данных");
      }
      entries.delete(key);
      entries.set(key, entry);
      if (entries.size > capacity) entries.delete(entries.keys().next().value!);
      return entry.value;
    },
  };
}
