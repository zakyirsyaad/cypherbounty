/** Share one read per key between callers for a few seconds. Failed reads aren't kept. */
export function sharedReads(ttl = 5_000, now = Date.now) {
  type Entry<T> = { at: number; running: boolean; value: Promise<T> };
  const entries = new Map<string, Entry<unknown>>();

  /** Replaces the shared entry, so later callers see the new value too. */
  function fresh<T>(key: string, load: () => Promise<T>) {
    const entry: Entry<T> = { at: now(), running: true, value: load() };
    entries.set(key, entry);
    entry.value.then(() => { entry.running = false; }, () => {
      if (entries.get(key) === entry) entries.delete(key);
    });
    return entry.value;
  }
  function get<T>(key: string, load: () => Promise<T>) {
    const entry = entries.get(key) as Entry<T> | undefined;
    return entry && (entry.running || now() - entry.at < ttl) ? entry.value : fresh(key, load);
  }
  return { get, fresh, forget: (key: string) => { entries.delete(key); } };
}
