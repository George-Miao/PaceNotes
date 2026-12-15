import { createHmac } from "node:crypto";

export function googleCache<T>(
  capacity: number,
  ttlMs: number,
  cacheable: (value: T) => boolean = (value) => value !== null,
  budget?: { max: number; size: (value: T) => number },
) {
  const results = new Map<string, { value: T; expires: number }>();
  const inFlight = new Map<string, Promise<T>>();
  let size = 0;

  function drop(id: string) {
    const entry = results.get(id);
    if (budget && entry) size -= budget.size(entry.value);
    results.delete(id);
  }

  return async (key: string, input: string, load: () => Promise<T>, pending = inFlight) => {
    // Separate credentials without retaining keys or request text in the index.
    const id = createHmac("sha256", key).update(input).digest("base64url");
    const hit = results.get(id);
    if (hit) {
      if (hit.expires > Date.now()) {
        results.delete(id);
        results.set(id, hit);
        return hit.value;
      }
      drop(id);
    }
    const shared = pending.get(id);
    if (shared) return shared;
    if (pending.size >= capacity) return load();
    const request = load();
    pending.set(id, request);
    try {
      const value = await request;
      if (cacheable(value)) {
        if (budget) {
          const weight = budget.size(value);
          if (weight > budget.max) return value;
          drop(id);
          size += weight;
        }
        results.set(id, { value, expires: Date.now() + ttlMs });
        while (results.size > capacity || (budget && size > budget.max)) {
          const oldest = results.keys().next().value;
          if (oldest === undefined) break;
          drop(oldest);
        }
      }
      return value;
    } finally {
      pending.delete(id);
    }
  };
}
