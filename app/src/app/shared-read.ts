/**
 * Runs `read` for `key` unless a read of it is already in flight in
 * `reading`; that one is then shared. The entry goes once the read settles.
 */
export function sharedRead<K, T>(
  reading: Map<K, Promise<T>>,
  key: K,
  read: () => Promise<T>,
): Promise<T> {
  let shared = reading.get(key);
  if (!shared) {
    const started = read().finally(() => {
      if (reading.get(key) === started) reading.delete(key);
    });
    reading.set(key, started);
    shared = started;
  }
  return shared;
}
