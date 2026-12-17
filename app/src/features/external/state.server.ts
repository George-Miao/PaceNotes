import { createHash } from "node:crypto";
import {
  type OptionSelection,
  projectTrip,
  resolveOptions,
  selectOption,
} from "../trip/alternatives";
import { LocalTimeError, type TripItem, type TripSnapshot, validateItemTimes } from "../trip/model";
import { ExternalError } from "./contract";

export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, entry: unknown) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry;
    return Object.fromEntries(
      Object.entries(entry).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    );
  });
}

export function version(value: unknown): string {
  return createHash("sha256").update(canonical(value)).digest("hex");
}

export function tripRecord(snapshot: TripSnapshot) {
  const {
    id,
    title,
    startDate,
    endDate,
    timeZone,
    destination,
    tripLanguage,
    distanceUnit,
    defaultTravelMode,
    calendarStartHour,
    currency,
  } = snapshot;
  return {
    id,
    title,
    startDate,
    endDate,
    timeZone,
    destination,
    tripLanguage,
    distanceUnit,
    defaultTravelMode,
    calendarStartHour,
    currency,
  };
}

export function displayedOptions(
  snapshot: TripSnapshot,
  displayed?: OptionSelection,
  optionId?: string,
): OptionSelection | undefined {
  if (!displayed && !optionId) return;
  const choices = snapshot.choices ?? [];
  const resolved = resolveOptions(choices, displayed);
  const selection = optionId ? selectOption(choices, resolved, optionId) : resolved;
  // Never silently redirect a stale or contradictory request to the selected route.
  if (displayed && Object.keys(displayed).some((id) => selection[id] !== displayed[id])) {
    throw new ExternalError("INVALID_PARAMS", "Invalid route selection");
  }
  return selection;
}

type Owners = ReadonlyMap<string, string>;
const noOwners: Owners = new Map();
export type Itinerary = {
  saved: TripSnapshot;
  snapshot: TripSnapshot;
  owners: Owners;
  selection: OptionSelection | undefined;
};

export function itinerary(
  saved: TripSnapshot,
  displayed?: OptionSelection,
  optionId?: string,
): Itinerary {
  const selection = displayedOptions(saved, displayed, optionId);
  if (!saved.choices?.length) return { saved, snapshot: saved, owners: noOwners, selection };
  const owners = new Map<string, string>();
  const snapshot = projectTrip(saved, selection, owners);
  return { saved, snapshot, owners, selection };
}

// Equal schedules on two linked options must not authorize writes to each other.
export function itemVersion(item: TripItem, owners?: Owners) {
  const owner = owners?.get(item.id);
  return version(owner ? [owner, item] : item);
}

export function orderVersion(order: string[], owners?: Owners) {
  return version(owners?.size ? [order, Object.fromEntries(owners)] : order);
}

export function currentItem(route: Itinerary, id: string) {
  const items = route.snapshot.items;
  const current = Object.hasOwn(items, id) ? (items[id] ?? null) : null;
  return current
    ? { current, version: itemVersion(current, route.owners) }
    : { current: null, version: null };
}

export function versions(snapshot: TripSnapshot, owners?: Owners) {
  return {
    trip: version(tripRecord(snapshot)),
    order: orderVersion(snapshot.order, owners),
    items: Object.fromEntries(
      Object.entries(snapshot.items).map(([id, value]) => [id, itemVersion(value, owners)]),
    ),
    tripmates: Object.fromEntries(
      Object.entries(snapshot.friends).map(([id, value]) => [id, version(value)]),
    ),
    expenses: Object.fromEntries(
      Object.entries(snapshot.expenses).map(([id, value]) => [id, version(value)]),
    ),
    payments: Object.fromEntries(
      Object.entries(snapshot.settlements).map(([id, value]) => [id, version(value)]),
    ),
  };
}

export function assertVersion<T>(
  current: T | null,
  expected: string,
  actual = current === null ? null : version(current),
): asserts current is T {
  if (current === null || actual !== expected) {
    throw new ExternalError("CONFLICT", "The record changed. Read the current record and retry", {
      current,
      version: actual,
    });
  }
}

export function assertItem(route: Itinerary, id: string, expected: string): TripItem {
  const { current, version } = currentItem(route, id);
  assertVersion(current, expected, version);
  return current;
}

export function assertOrder(route: Itinerary, expected: string): void {
  const { order } = route.snapshot;
  assertVersion(order, expected, orderVersion(order, route.owners));
}

export function assertNew(current: unknown): void {
  if (current !== undefined)
    throw new ExternalError("CONFLICT", "The record already exists", {
      current,
      version: version(current),
    });
}

export function invalidLocalTime(error: RangeError) {
  return new ExternalError(
    "INVALID_PARAMS",
    error instanceof LocalTimeError ? error.message : "Invalid local time",
    error instanceof LocalTimeError && error.offsets ? { offsets: error.offsets } : undefined,
  );
}

export function assertItemTimes(item: TripItem, zone: string): void {
  try {
    validateItemTimes(item, zone);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw invalidLocalTime(error);
  }
}

export function assertItemSchedule(item: TripItem, snapshot: TripSnapshot): void {
  if (item.dayId && !snapshot.days.some((day) => day.id === item.dayId)) {
    throw new ExternalError("INVALID_PARAMS", "The item day is outside the trip");
  }
  if (item.type === "reservation" && (!item.dayId || !item.startTime)) {
    throw new ExternalError("INVALID_PARAMS", "A reservation needs a day and time");
  }
  assertItemTimes(item, snapshot.timeZone);
}

export function pageOf<T extends { id: string }>(
  records: T[],
  kind: string,
  limit = 100,
  cursor?: string,
) {
  let start = 0;
  if (cursor) {
    try {
      const decoded: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
      if (
        !decoded ||
        typeof decoded !== "object" ||
        !("kind" in decoded) ||
        !("after" in decoded) ||
        decoded.kind !== kind ||
        typeof decoded.after !== "string"
      )
        throw new Error("Invalid cursor");
      start = records.findIndex((entry) => entry.id === decoded.after) + 1;
      if (start === 0) throw new Error("Cursor is no longer in this result");
    } catch {
      throw new ExternalError("INVALID_PARAMS", "Invalid or expired cursor");
    }
  }
  const page = records.slice(start, start + limit);
  return {
    records: page,
    nextCursor:
      start + limit < records.length
        ? Buffer.from(JSON.stringify({ kind, after: page.at(-1)?.id })).toString("base64url")
        : null,
  };
}

export function paginate<T extends { id: string }>(
  records: T[],
  kind: string,
  limit?: number,
  cursor?: string,
  recordVersion: (record: T) => string = version,
) {
  const { records: page, nextCursor } = pageOf(records, kind, limit, cursor);
  return {
    records: page.map((record) => ({ record, version: recordVersion(record) })),
    nextCursor,
  };
}
