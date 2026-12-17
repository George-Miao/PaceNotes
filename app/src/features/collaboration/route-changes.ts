import type * as Y from "yjs";
import { changeAlternatives, reorderSchedule } from "../trip/alternative-changes";
import {
  type AlternativeChange,
  type OptionSelection,
  optionForItem,
  optionOwners,
  placedItem,
  projectTrip,
  selectOption,
  selectRoute,
  type TripOption,
} from "../trip/alternatives";
import { type TripItem, type TripSnapshot, tripItemSchema, validateItemTimes } from "../trip/model";
import { writeChoices } from "./choice-records";
import { readTripDocument } from "./document-projection";
import {
  choicesKey,
  itemsKey,
  metadataKey,
  readItemFields,
  storedItem,
  writeFields,
  writeOrder,
} from "./document-records";
import { freezeAttachments, syncExpenseDateForItem } from "./expense-attachments";
import { itemRecord } from "./media-records";

export function saveItem(document: Y.Doc, next: TripItem) {
  const items = document.getMap<Y.Map<unknown>>(itemsKey);
  const record = items.get(next.id);
  if (record?.get("dayId") !== next.dayId) {
    syncExpenseDateForItem(document, next.id, next.dayId);
  }
  if (record) writeFields(record, storedItem(next));
  else items.set(next.id, itemRecord(next));
}

export function writePlan(
  document: Y.Doc,
  before: TripSnapshot,
  after: TripSnapshot,
  edit?: { added?: TripOption | undefined; movedId?: string | undefined },
) {
  if (after.choices !== before.choices) {
    freezeAttachments(document, before, edit?.added);
    writeChoices(document, after.choices ?? [], before.choices);
  }
  if (after.items !== before.items) {
    for (const [id, item] of Object.entries(after.items)) {
      if (item !== before.items[id]) saveItem(document, item);
    }
  }
  if (after.order !== before.order) writeOrder(document, after.order, edit?.movedId);
}

export function validatePlacements(snapshot: TripSnapshot, option: TripOption, itemId?: string) {
  for (const p of option.placements) {
    if (itemId !== undefined && p.itemId !== itemId) continue;
    const item = requireReservationSchedule(placedItem(snapshot.items[p.itemId], p));
    validateItemTimes(item, snapshot.timeZone);
  }
}

export function selectTripRoute(document: Y.Doc, optionIds: readonly string[]): OptionSelection {
  const before = readTripDocument(document);
  const { choices, selection } = selectRoute(before.choices ?? [], optionIds);
  document.transact(() => writePlan(document, before, { ...before, choices }), "alternative");
  return selection;
}

export function applyAlternativeChange(document: Y.Doc, change: AlternativeChange): void {
  const before = readTripDocument(document);
  const after = changeAlternatives(before, change);
  let added: TripOption | undefined;
  if (change.kind === "create" || change.kind === "assign" || change.kind === "addOption") {
    for (const choice of after.choices ?? []) {
      added = choice.options.find((option) => option.id === change.optionId);
      if (added) break;
    }
    if (added)
      validatePlacements(
        after,
        added,
        change.kind === "assign" ? (change.newId ?? change.itemId) : undefined,
      );
  }
  document.transact(() => writePlan(document, before, after, { added }), "alternative");
}

export function editableRoute(document: Y.Doc, displayed?: OptionSelection, optionId?: string) {
  const before = document.getMap(choicesKey).size ? readTripDocument(document) : null;
  const target =
    optionId === undefined
      ? displayed
      : selectOption(before?.choices ?? [], displayed ?? {}, optionId);
  let visible: TripSnapshot | undefined;
  const items = document.getMap<Y.Map<unknown>>(itemsKey);
  const change = (id: string, patch: Partial<TripItem>) => {
    const record = items.get(id);
    if (!record) return;
    if (before) visible ??= projectTrip(before, target);
    const current = visible ? visible.items[id] : tripItemSchema.parse(readItemFields(record));
    if (!current) throw new RangeError("This entry is not on the displayed route");
    const managed = current.dayId !== null && before?.items[id]?.dayId === null;
    const next = checkedChange(document, current, patch, managed);
    if (
      before?.choices &&
      managed &&
      current.type !== "reservation" &&
      next.type === "reservation"
    ) {
      const active = optionForItem(before.choices, target ?? {}, id);
      for (const owner of optionOwners(before.choices, id)) {
        if (owner !== active && owner.placements.some((p) => p.itemId === id && !p.startTime)) {
          throw new RangeError("Choose a time for this reservation in every option");
        }
      }
    }
    return next;
  };
  return { before, change, target };
}

function checkedChange(
  document: Y.Doc,
  current: TripItem,
  patch: Partial<TripItem>,
  managed: boolean,
) {
  const changedTime =
    (patch.dayId !== undefined && patch.dayId !== current.dayId) ||
    (patch.startTime !== undefined && patch.startTime !== current.startTime) ||
    (patch.lodging !== undefined &&
      JSON.stringify(patch.lodging) !== JSON.stringify(current.lodging));
  const next = tripItemSchema.parse({
    ...current,
    ...patch,
    id: current.id,
    timeChoice:
      patch.timeChoice !== undefined ? patch.timeChoice : changedTime ? null : current.timeChoice,
  });
  if (
    next.gohanUrl &&
    next.gohanUrl === current.gohanUrl &&
    next.place?.placeId !== current.place?.placeId
  ) {
    next.gohanUrl = null;
  }
  if (managed && next.dayId === null && next.type === current.type) return next;
  if (current.type !== "reservation" || current.dayId || next.dayId || !next.startTime) {
    requireReservationSchedule(next);
  }
  if (changedTime || patch.timeChoice !== undefined) {
    validateItemTimes(next, String(document.getMap(metadataKey).get("timeZone")));
  }
  return next;
}

export function requireReservationSchedule(item: TripItem): TripItem {
  if (item.type === "reservation" && (!item.dayId || !item.startTime)) {
    throw new RangeError("Choose a date and time for this reservation");
  }
  return item;
}

// A move to the inbox can remove this route's last link to an entry that is
// still scheduled elsewhere. A concurrent add can also be missing from ids.
export function reorderVisible(
  snapshot: TripSnapshot,
  ids: readonly string[],
  displayed?: OptionSelection,
) {
  const remaining = new Set(projectTrip(snapshot, displayed).order);
  const order = ids.filter((id) => remaining.delete(id));
  for (const id of remaining) order.push(id);
  return reorderSchedule(snapshot, order, displayed);
}
