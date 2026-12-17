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

type StablePosition = {
  from: number;
  to: number;
  previous: StablePosition | undefined;
};

// A longest increasing sequence of target positions is a longest common
// subsequence of IDs. Retain those Yjs entries so a concurrent move or
// deletion is not overwritten by a fresh copy of an untouched item.
function stablePositions(
  previous: readonly string[],
  ids: readonly string[],
  start: number,
  previousEnd: number,
  targetEnd: number,
) {
  const positions = new Map<string, number>();
  let earlier: Map<number, number> | undefined;
  for (let to = start; to < targetEnd; to++) {
    const id = ids[to];
    if (id === undefined) continue;
    const duplicate = positions.get(id);
    if (duplicate !== undefined) {
      earlier ??= new Map();
      earlier.set(to, duplicate);
    }
    positions.set(id, to);
  }

  // tails[i] ends a subsequence of length i + 1 at the lowest possible
  // target index. Visit duplicate matches backwards to use each source once.
  const tails: StablePosition[] = [];
  for (let from = start; from < previousEnd; from++) {
    const id = previous[from];
    if (id === undefined) continue;
    for (let to = positions.get(id); to !== undefined; to = earlier?.get(to)) {
      let low = 0;
      let high = tails.length;
      while (low < high) {
        const middle = Math.floor((low + high) / 2);
        const tail = tails[middle];
        if (tail && tail.to < to) low = middle + 1;
        else high = middle;
      }
      if (tails[low]?.to !== to) tails[low] = { from, to, previous: tails[low - 1] };
    }
  }
  return tails.at(-1);
}

// Adjacent swaps have two equally short edit scripts. Move the actual dragged
// entry, not its neighbour: another editor may have moved that neighbour too.
function moveOne(
  order: Y.Array<string>,
  previous: readonly string[],
  ids: readonly string[],
  first: number,
  last: number,
  movedId: string,
) {
  const forward = previous[first] === movedId;
  const from = forward ? first : last;
  const to = forward ? last : first;
  if (previous[from] !== movedId || ids[to] !== movedId) return false;
  for (let i = first; i < last; i++) {
    if (forward ? previous[i + 1] !== ids[i] : previous[i] !== ids[i + 1]) return false;
  }
  order.delete(from, 1);
  order.insert(to, [movedId]);
  return true;
}

export function writeOrder(document: Y.Doc, ids: readonly string[], movedId?: string) {
  const order = document.getArray<string>(orderKey);
  const previous = order.toArray();
  let start = 0;
  let previousEnd = previous.length;
  let targetEnd = ids.length;
  while (start < previousEnd && start < targetEnd && previous[start] === ids[start]) start++;
  while (
    start < previousEnd &&
    start < targetEnd &&
    previous[previousEnd - 1] === ids[targetEnd - 1]
  ) {
    previousEnd--;
    targetEnd--;
  }

  if (
    movedId !== undefined &&
    start < previousEnd &&
    previousEnd === targetEnd &&
    moveOne(order, previous, ids, start, previousEnd - 1, movedId)
  ) {
    return;
  }

  // Simple inserts and deletes have no matches left to find. Work backwards
  // through the gaps so edits never shift the remaining source indices.
  let stable =
    start < previousEnd && start < targetEnd
      ? stablePositions(previous, ids, start, previousEnd, targetEnd)
      : undefined;
  while (start < previousEnd || start < targetEnd) {
    const removeFrom = stable ? stable.from + 1 : start;
    const insertFrom = stable ? stable.to + 1 : start;
    if (removeFrom < previousEnd) order.delete(removeFrom, previousEnd - removeFrom);
    if (insertFrom < targetEnd) order.insert(removeFrom, ids.slice(insertFrom, targetEnd));
    if (!stable) break;
    previousEnd = stable.from;
    targetEnd = stable.to;
    stable = stable.previous;
  }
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
