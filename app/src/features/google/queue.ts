// Each provider gets its own queue, so downloading photos cannot delay routing.
// Join concurrent requests in the cache before consuming a slot or quota.
export function googleQueue() {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async function run<T>(signal: AbortSignal, load: () => Promise<T>): Promise<T | null> {
    if (active < 8) active++;
    else {
      if (waiting.length >= 1_024) return null;
      const { promise, resolve } = Promise.withResolvers<void>();
      waiting.push(resolve);
      await promise;
    }
    try {
      return signal.aborted ? null : await load();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}
