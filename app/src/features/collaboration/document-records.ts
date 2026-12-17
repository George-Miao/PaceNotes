import * as Y from "yjs";
import { z } from "zod";
import type { TripItem } from "../trip/model";

export const metadataKey = "metadata";
export const orderKey = "order";
export const itemsKey = "items";
export const choicesKey = "choices";
export const friendsKey = "friends";
export const expensesKey = "expenses";
export const settlementsKey = "settlements";

// Concurrent moves can insert the same ID twice. Never let a duplicate or
// a stale position hide a record, including before the next local reorder.
export function orderedIds(document: Y.Doc, keys: Iterable<string>): string[] {
  const remaining = new Set(keys);
  const result: string[] = [];
  for (const id of document.getArray<string>(orderKey).toArray()) {
    if (remaining.delete(id)) result.push(id);
  }
  if (remaining.size) result.push(...Array.from(remaining).sort());
  return result;
}

export function writeOrder(document: Y.Doc, ids: readonly string[]) {
  const order = document.getArray<string>(orderKey);
  const previous = order.toArray();
  let start = 0;
  while (start < previous.length && previous[start] === ids[start]) start++;
  let tail = 0;
  while (
    tail < previous.length - start &&
    tail < ids.length - start &&
    previous[previous.length - tail - 1] === ids[ids.length - tail - 1]
  )
    tail++;
  const remove = previous.length - start - tail;
  if (remove > 0) order.delete(start, remove);
  if (ids.length - tail > start) order.insert(start, ids.slice(start, ids.length - tail));
}

// A concurrent place change must not inherit a link saved for the previous place.
// Bind both values in one Yjs field without making link edits overwrite the place.
export function storedItem(item: TripItem) {
  if (!item.gohanUrl) return item;
  return { ...item, gohanUrl: { placeId: item.place?.placeId ?? null, url: item.gohanUrl } };
}

export function readItemFields(record: Y.Map<unknown>) {
  const fields = record.toJSON();
  const link = fields.gohanUrl;
  if (link != null) {
    fields.gohanUrl = link.placeId === (fields.place?.placeId ?? null) ? link.url : null;
  }
  return fields;
}

export function recordToMap(record: object): Y.Map<unknown> {
  const map = new Y.Map<unknown>();
  for (const [key, value] of Object.entries(record)) map.set(key, value);
  return map;
}

export function upsertRecord<T extends { id: string }>(
  root: Y.Map<Y.Map<unknown>>,
  record: T,
): void {
  const map = root.get(record.id);
  if (!(map instanceof Y.Map)) {
    root.set(record.id, recordToMap(record));
    return;
  }
  writeFields(map, record);
}

export function writeFields(map: Y.Map<unknown>, record: object) {
  for (const [key, value] of Object.entries(record)) {
    const previous = map.get(key);
    if (
      Object.is(previous, value) ||
      (previous !== null &&
        value !== null &&
        typeof previous === "object" &&
        typeof value === "object" &&
        JSON.stringify(previous) === JSON.stringify(value))
    ) {
      continue;
    }
    map.set(key, value);
  }
}

const creationReceipt = z.object({
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  recordId: z.string().min(1).max(128),
  response: z.unknown(),
  expires: z.number().int(),
});

export type CreationReceipt = z.output<typeof creationReceipt>;

export function readCreationReceipt(document: Y.Doc, marker: string): CreationReceipt | null {
  const parsed = creationReceipt.safeParse(document.getMap("externalIdempotency").get(marker));
  return parsed.success && parsed.data.expires > Date.now() ? parsed.data : null;
}

/** The caller writes the record and its receipt in the same transaction. */
export function saveCreationReceipt(
  document: Y.Doc,
  marker: string,
  receipt: CreationReceipt,
): void {
  const receipts = document.getMap("externalIdempotency");
  receipts.set(marker, receipt);
  const now = Date.now();
  for (const [key, value] of receipts) {
    const parsed = creationReceipt.safeParse(value);
    if (!parsed.success || parsed.data.expires <= now) receipts.delete(key);
  }
}
