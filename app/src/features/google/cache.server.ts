import { createHmac } from "node:crypto";
import { z } from "zod";
import { seal, unseal } from "./sealed.server";
import { sharedCache } from "./valkey.server";

type Reservation<T> = { result: Promise<T>; ready?: Promise<unknown> };

export function googleCache<T>(
  namespace: string,
  schema: z.ZodType<T>,
  capacity: number,
  ttlMs: number,
  cacheable: (value: T) => boolean = (value) => value !== null,
  budget?: { max: number; size: (value: T) => number },
) {
  type Entry = { value: T; expires: number };
  const results = new Map<string, Entry>();
  const inFlight = new Map<string, Promise<T>>();
  const record = z.object({ expires: z.int(), value: schema });
  let size = 0;

  function drop(id: string) {
    const entry = results.get(id);
    if (budget && entry) size -= budget.size(entry.value);
    results.delete(id);
  }

  function remember(id: string, entry: Entry) {
    if (budget) {
      const weight = budget.size(entry.value);
      if (weight > budget.max) return false;
      drop(id);
      size += weight;
    }
    results.set(id, entry);
    while (results.size > capacity || (budget && size > budget.max)) {
      const oldest = results.keys().next().value;
      if (oldest === undefined) break;
      drop(oldest);
    }
    return true;
  }

  // Reserve before doing I/O. Route batches wait for the cache decisions, not for
  // the provider promises they are responsible for fulfilling.
  function reserve(
    key: string,
    input: string,
    load: () => Promise<T>,
    pending = inFlight,
  ): Reservation<T> | null {
    const hash = createHmac("sha256", key).update(input).digest("base64url");
    const id = `pacenotes:google:v1:${namespace}:${hash}`;
    const hit = results.get(id);
    if (hit) {
      if (hit.expires > Date.now()) {
        results.delete(id);
        results.set(id, hit);
        return { result: Promise.resolve(hit.value) };
      }
      drop(id);
    }
    const shared = pending.get(id);
    if (shared) return { result: shared };
    if (pending.size >= capacity) return null;

    const store = sharedCache();
    async function miss() {
      const value = await load();
      if (cacheable(value)) {
        const entry = { value, expires: Date.now() + ttlMs };
        if (remember(id, entry) && store) await store.set(id, seal(key, id, entry), ttlMs);
      }
      return value;
    }
    const ready = store?.get(id).then((data) => {
      const entry = data && unseal(key, id, data, record);
      if (entry && entry.expires > Date.now()) {
        // Preserve the original deadline even when the process just started.
        remember(id, entry);
        return { value: entry.value };
      }
      return { value: miss() };
    });
    const result = (ready ? ready.then(({ value }) => value) : miss()).finally(() => {
      pending.delete(id);
    });
    pending.set(id, result);
    return ready ? { ready, result } : { result };
  }

  function get(key: string, input: string, load: () => Promise<T>, pending = inFlight) {
    return reserve(key, input, load, pending)?.result ?? load();
  }
  return Object.assign(get, { reserve });
}
