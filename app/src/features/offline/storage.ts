import { z } from "zod";
import type { TripSnapshot } from "../trip/model";
import { decodeMap, encodeMap, type OfflineMap } from "./map";
import {
  decodeSummary,
  decodeTrip,
  encodeTrip,
  type OfflineSummary,
  rowId,
  scopeFor,
  sessionKey,
} from "./records";

const database = "pacenotes-offline";
const storeName = "trips";
const indexKey = "recent";
const limit = 12;
const digest = z.base64().length(44);
const indexSchema = z.object({
  scope: digest.nullable(),
  rows: z.array(z.object({ hash: digest, summary: z.unknown() })).max(limit),
});
type Index = z.infer<typeof indexSchema>;

function connect(): Promise<IDBDatabase> {
  const request = indexedDB.open(database, 1);
  const { promise, resolve, reject } = Promise.withResolvers<IDBDatabase>();
  let blocked = false;
  request.onblocked = () => {
    blocked = true;
    reject(new Error("Offline storage blocked"));
  };
  request.onerror = () => reject(request.error);
  request.onupgradeneeded = () => request.result.createObjectStore(storeName);
  request.onsuccess = () => {
    const db = request.result;
    if (blocked) return db.close();
    db.onversionchange = () => db.close();
    resolve(db);
  };
  return promise;
}

function transaction<T>(
  db: IDBDatabase,
  mode: "readonly" | "readwrite",
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const tx = db.transaction(storeName, mode);
  const request = run(tx.objectStore(storeName));
  const { promise, resolve, reject } = Promise.withResolvers<T>();
  tx.onabort = () => reject(tx.error);
  tx.oncomplete = () => resolve(request.result);
  return promise;
}

// Order calls before starting asynchronous crypto, so a slow save cannot undo
// a later removal. Web Locks also order operations from different tabs.
let pending = Promise.resolve();
async function access<T>(fallback: T, work: (db: IDBDatabase) => Promise<T>): Promise<T> {
  async function run() {
    const db = await connect();
    try {
      return await work(db);
    } finally {
      db.close();
    }
  }
  try {
    if (globalThis.navigator?.locks) return await navigator.locks.request(database, run);
    const result = pending.then(run);
    pending = result.then(
      () => undefined,
      () => undefined,
    );
    return await result;
  } catch {
    // Private browsing, quota, unavailable crypto and database errors are cache misses.
    return fallback;
  }
}

// The compact ordered index and its bodies change atomically. A new session
// replaces the entire prior scope, including any plaintext link-only data.
async function updateIndex(
  db: IDBDatabase,
  scope: string | null | undefined,
  change: (rows: Index["rows"], store: IDBObjectStore) => Index["rows"],
): Promise<void> {
  await transaction(db, "readwrite", (store) => {
    const request = store.get(indexKey);
    request.onsuccess = () => {
      let index = indexSchema.safeParse(request.result).data;
      if (!index || (scope !== undefined && index.scope !== scope)) {
        store.clear();
        index = { scope: scope ?? null, rows: [] };
      }
      index.rows = change(index.rows, store);
      store.put(index, indexKey);
    };
    return request;
  });
}

function deleteTripRecords(store: IDBObjectStore, hash: string) {
  store.delete(hash);
  store.delete(`map:${hash}`);
}

export async function saveOfflineTrip(snapshot: TripSnapshot, key: string | null): Promise<void> {
  return access(undefined, async (db) => {
    const { hash, scope, summary, body } = await encodeTrip(snapshot, key);
    await updateIndex(db, scope, (rows, store) => {
      const next = rows.filter((row) => row.hash !== hash);
      next.unshift({ hash, summary });
      for (const old of next.splice(limit)) deleteTripRecords(store, old.hash);
      store.put(body, hash);
      return next;
    });
  });
}

async function currentRows(db: IDBDatabase, key: string | null): Promise<Index["rows"]> {
  const data: unknown = await transaction(db, "readonly", (store) => store.get(indexKey));
  const index = indexSchema.safeParse(data).data;
  return index && index.scope === (await scopeFor(key)) ? index.rows : [];
}

export async function loadOfflineTrip(
  id: string,
  key: string | null,
): Promise<TripSnapshot | null> {
  return access(null, async (db) => {
    const [hash, rows] = await Promise.all([rowId(id), currentRows(db, key)]);
    if (!rows.some((row) => row.hash === hash)) return null;
    const [body, secret] = await Promise.all([
      transaction(db, "readonly", (store) => store.get(hash)),
      sessionKey(key),
    ]);
    return decodeTrip(body, hash, secret);
  });
}

export function offlineMapStatus(id: string, key: string | null) {
  return access<"ready" | "saved" | "unavailable">("unavailable", async (db) => {
    const [hash, rows] = await Promise.all([rowId(id), currentRows(db, key)]);
    if (!rows.some((row) => row.hash === hash)) return "unavailable";
    const found = await transaction(db, "readonly", (store) => store.getKey(`map:${hash}`));
    return found ? "saved" : "ready";
  });
}

export function loadOfflineMap(id: string, key: string | null): Promise<OfflineMap | null> {
  return access(null, async (db) => {
    const [hash, rows] = await Promise.all([rowId(id), currentRows(db, key)]);
    if (!rows.some((row) => row.hash === hash)) return null;
    const data: unknown = await transaction(db, "readonly", (store) => store.get(`map:${hash}`));
    return data ? decodeMap(data, hash, await sessionKey(key)) : null;
  });
}

export function saveOfflineMap(
  id: string,
  key: string | null,
  map: OfflineMap | null,
  signal: AbortSignal,
): Promise<boolean> {
  return access(false, async (db) => {
    const [hash, scope] = await Promise.all([rowId(id), scopeFor(key)]);
    const record = map && (await encodeMap(map, hash, await sessionKey(key)));
    // A deletion, logout or eviction during the download must not resurrect the trip.
    // Check membership in the same transaction that swaps the complete tile set.
    let changed = false;
    await transaction(db, "readwrite", (store) => {
      const request = store.get(indexKey);
      request.onsuccess = () => {
        const index = indexSchema.safeParse(request.result).data;
        if (signal.aborted || !index || scope !== index.scope) return;
        if (!index.rows.some((row) => row.hash === hash)) return;
        if (record) store.put(record, `map:${hash}`);
        else store.delete(`map:${hash}`);
        changed = true;
      };
      return request;
    });
    return changed;
  });
}

export async function listOfflineTrips(key: string | null): Promise<OfflineSummary[]> {
  return access([], async (db) => {
    const rows = await currentRows(db, key);
    if (!rows.length) return [];
    const secret = await sessionKey(key);
    const trips = await Promise.all(
      rows.map(({ hash, summary }) => decodeSummary(summary, hash, secret)),
    );
    return trips.filter((trip) => trip !== null);
  });
}

export async function removeOfflineTrip(id: string): Promise<void> {
  return access(undefined, async (db) => {
    const hash = await rowId(id);
    await updateIndex(db, undefined, (rows, store) => {
      deleteTripRecords(store, hash);
      return rows.filter((row) => row.hash !== hash);
    });
  });
}

export async function pruneOfflineTrips(ids: readonly string[], key: string | null): Promise<void> {
  return access(undefined, async (db) => {
    const [scope, hashes] = await Promise.all([scopeFor(key), Promise.all(ids.map(rowId))]);
    const keep = new Set(hashes);
    await updateIndex(db, scope, (rows, store) =>
      rows.filter(({ hash }) => {
        if (keep.has(hash)) return true;
        deleteTripRecords(store, hash);
        return false;
      }),
    );
  });
}

export async function clearOfflineTrips(): Promise<void> {
  return access(undefined, async (db) => {
    await transaction(db, "readwrite", (store) => store.clear());
  });
}
