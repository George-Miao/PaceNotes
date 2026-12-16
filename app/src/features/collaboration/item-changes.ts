import type * as Y from "yjs";
import { changeAlternatives, reorderSchedule, saveSchedule } from "../trip/alternative-changes";
import { type OptionSelection, projectTrip } from "../trip/alternatives";
import {
  calendarStartHourSchema,
  defaultCalendarStartHour,
  type TripItem,
  tripDates,
  tripItemSchema,
  validateItemTimes,
} from "../trip/model";
import { removePlacements } from "./choice-records";
import { readTripDocument } from "./document-projection";
import { choicesKey, itemsKey, metadataKey, orderKey, writeOrder } from "./document-records";
import { detachExpensesForItem, freezeAttachments } from "./expense-attachments";
import { itemRecord } from "./media-records";
import {
  editableRoute,
  reorderVisible,
  requireReservationSchedule,
  saveItem,
  writePlan,
} from "./route-changes";
import { clampCalendarItem, daysFor, tripRange, writeRange } from "./trip-range";

export function addTripItem(
  document: Y.Doc,
  item: TripItem,
  destinationIndex?: number,
  displayed?: OptionSelection,
  optionId?: string,
): void {
  addTripItemWithNextTravelMode(document, item, null, destinationIndex, displayed, optionId);
}

export function addTripItemWithNextTravelMode(
  document: Y.Doc,
  item: TripItem,
  next: { id: string; travelMode: TripItem["travelMode"] } | null,
  destinationIndex?: number,
  displayed?: OptionSelection,
  optionId?: string,
): void {
  const parsed = requireReservationSchedule(tripItemSchema.parse(item));
  const metadata = document.getMap(metadataKey);
  validateItemTimes(parsed, String(metadata.get("timeZone")));
  if (parsed.type === "lodging" && parsed.lodging && parsed.dayId) {
    const { startDate, endDate } = tripRange(metadata);
    const stay = parsed.lodging;
    if (stay.startDate > endDate || stay.endDate < startDate) parsed.dayId = null;
    else if (stay.startDate < startDate) parsed.dayId = startDate;
    else parsed.dayId = stay.startDate;
  }
  const items = document.getMap<Y.Map<unknown>>(itemsKey);
  if (items.has(parsed.id)) throw new RangeError("Duplicate item ID");
  const { before, change, target } = editableRoute(document, displayed, optionId);
  const parsedNext = next && change(next.id, { travelMode: next.travelMode });
  if (before) {
    let after = saveSchedule(before, parsed, target);
    if (parsedNext) after = saveSchedule(after, parsedNext, target);
    if (optionId !== undefined) {
      after = changeAlternatives(after, { kind: "assign", optionId, itemId: parsed.id });
    }
    if (destinationIndex !== undefined) {
      const order = projectTrip(after, target).order.filter((id) => id !== parsed.id);
      order.splice(Math.max(0, destinationIndex), 0, parsed.id);
      after = reorderSchedule(after, order, target);
    }
    document.transact(() => writePlan(document, before, after), "add-item");
    return;
  }
  if (optionId !== undefined) throw new RangeError("Unknown option");
  document.transact(() => {
    items.set(parsed.id, itemRecord(parsed));
    const order = document.getArray<string>(orderKey);
    const index =
      destinationIndex === undefined
        ? order.length
        : Math.max(0, Math.min(destinationIndex, order.length));
    order.insert(index, [parsed.id]);
    if (parsedNext) saveItem(document, parsedNext);
  }, "add-item");
}

function editItem(
  document: Y.Doc,
  id: string,
  patch: Partial<TripItem>,
  displayed?: OptionSelection,
  ids?: string[],
) {
  const { before, change } = editableRoute(document, displayed);
  const next = change(id, patch);
  if (!next) return;
  const origin = ids ? "reorder-item" : "update-item";
  if (before) {
    if (next.dayId !== null && !before.days.some((day) => day.id === next.dayId)) {
      throw new RangeError("Choose a day in this trip");
    }
    let after = saveSchedule(before, next, displayed);
    if (ids) after = reorderVisible(after, ids, displayed);
    document.transact(() => writePlan(document, before, after, { movedId: id }), origin);
  } else {
    document.transact(() => {
      saveItem(document, next);
      if (ids) writeOrder(document, ids, id);
    }, origin);
  }
}

export function updateTripItem(
  document: Y.Doc,
  id: string,
  patch: Partial<TripItem>,
  displayed?: OptionSelection,
): void {
  editItem(document, id, patch, displayed);
}

export function removeTripItem(document: Y.Doc, id: string): void {
  const before = document.getMap(choicesKey).size ? readTripDocument(document) : null;
  document.transact(() => {
    if (before) {
      freezeAttachments(document, before);
      removePlacements(document, id, before.order.indexOf(id));
    }
    detachExpensesForItem(document, id);
    document.getMap<Y.Map<unknown>>(itemsKey).delete(id);
    const order = document.getArray<string>(orderKey);
    const positions = order.toArray();
    for (let i = positions.length - 1; i >= 0; i--) {
      if (positions[i] === id) order.delete(i, 1);
    }
  }, "delete-item");
}

export function setTripOrder(
  document: Y.Doc,
  ids: string[],
  displayed?: OptionSelection,
  movedId?: string,
): void {
  if (!document.getMap(choicesKey).size) {
    document.transact(() => writeOrder(document, ids, movedId), "reorder-item");
    return;
  }
  const before = readTripDocument(document);
  const after = reorderVisible(before, ids, displayed);
  document.transact(() => writePlan(document, before, after, { movedId }), "reorder-item");
}

export function moveTripItem(
  document: Y.Doc,
  id: string,
  dayId: string | null,
  startTime: string | null,
  ids: string[],
  travelMode: TripItem["travelMode"] | undefined = undefined,
  timeChoice: TripItem["timeChoice"] = undefined,
  displayed?: OptionSelection,
): void {
  editItem(
    document,
    id,
    {
      dayId,
      startTime,
      ...(timeChoice !== undefined ? { timeChoice } : {}),
      ...(travelMode ? { travelMode } : {}),
    },
    displayed,
    ids,
  );
}

export function scheduleTripItem(
  document: Y.Doc,
  id: string,
  startTime: string,
  ids: string[],
  timeChoice?: TripItem["timeChoice"],
  displayed?: OptionSelection,
): void {
  editItem(
    document,
    id,
    {
      startTime,
      ...(timeChoice !== undefined ? { timeChoice } : {}),
    },
    displayed,
    ids,
  );
}

export type CalendarItemChange = {
  id: string;
  patch: Partial<
    Pick<TripItem, "dayId" | "startTime" | "durationMinutes" | "lodging" | "timeChoice">
  >;
  order?: string[];
  extendThrough?: string;
};

export function applyCalendarItemChange(
  document: Y.Doc,
  change: CalendarItemChange,
  displayed?: OptionSelection,
): { endDate: string; clamped: boolean } {
  return applyCalendarItemChanges(document, [change], change.order, displayed);
}

export function applyCalendarItemChanges(
  document: Y.Doc,
  changes: readonly CalendarItemChange[],
  order?: readonly string[],
  displayed?: OptionSelection,
): { endDate: string; clamped: boolean } {
  const metadata = document.getMap<unknown>(metadataKey);
  const { startDate, endDate: currentEnd } = tripRange(metadata);
  const hour = calendarStartHourSchema.safeParse(metadata.get("calendarStartHour"));
  const startHour = hour.success ? hour.data : defaultCalendarStartHour;
  const requestedEnd = changes.reduce(
    (end, change) =>
      change.extendThrough && change.extendThrough > end ? change.extendThrough : end,
    currentEnd,
  );
  const requestedDays = tripDates(startDate, requestedEnd);
  const endDate = requestedDays[29] ?? requestedDays.at(-1) ?? currentEnd;
  const { before, change: edit } = editableRoute(document, displayed);
  const prepared = changes.flatMap((change) => {
    const parsed = edit(change.id, change.patch);
    if (!parsed) return [];
    const next = parsed.dayId ? clampCalendarItem(parsed, endDate, startHour) : parsed;
    if (next.dayId !== null && (!requestedDays.includes(next.dayId) || next.dayId > endDate)) {
      throw new RangeError("Choose a day in this trip");
    }
    if (next !== parsed) validateItemTimes(next, String(metadata.get("timeZone")));
    return [{ parsed, next }];
  });
  const clamped =
    requestedEnd > endDate ||
    prepared.some(
      ({ parsed, next }) =>
        next.dayId !== parsed.dayId ||
        next.startTime !== parsed.startTime ||
        next.durationMinutes !== parsed.durationMinutes ||
        next.lodging?.startDate !== parsed.lodging?.startDate ||
        next.lodging?.endDate !== parsed.lodging?.endDate,
    );

  let after = before;
  if (before) {
    after =
      endDate === currentEnd
        ? before
        : { ...before, endDate, days: daysFor({ startDate, endDate }) };
    for (const { next } of prepared) after = saveSchedule(after, next, displayed);
    if (order) after = reorderVisible(after, order, displayed);
  }
  const movedId = prepared.length === 1 ? prepared[0]?.next.id : undefined;
  document.transact(() => {
    if (before && after) writePlan(document, before, after, { movedId });
    else {
      for (const { next } of prepared) saveItem(document, next);
      if (order) writeOrder(document, order, movedId);
    }
    if (endDate !== currentEnd) writeRange(metadata, startDate, endDate);
  }, "calendar-item");
  return { endDate, clamped };
}
