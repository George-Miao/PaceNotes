import { balances, suggestSettlements } from "../expense/money";
import type { TripItem, TripSnapshot } from "../trip/model";
import { ExternalError } from "./contract";
import type { Input } from "./live-actions.server";
import {
  currentItem,
  type Itinerary,
  itemVersion,
  itinerary,
  orderVersion,
  paginate,
  tripRecord,
  version,
  versions,
} from "./state.server";

export function recordResult(snapshot: TripSnapshot) {
  const record = tripRecord(snapshot);
  return { record, version: version(record) };
}

export function alternativesRecord({ choices = [], items, order }: TripSnapshot) {
  return { choices, items, order };
}

export function alternativesResult(snapshot: TripSnapshot) {
  const record = alternativesRecord(snapshot);
  return { kind: "alternatives", ...record, version: version(record) };
}

export function itemResult(route: Itinerary, id: string, includeOrder = false) {
  const { current, version } = currentItem(route, id);
  if (!current) throw new ExternalError("NOT_FOUND", "Item not found");
  return {
    record: current,
    version,
    ...(includeOrder ? { orderVersion: orderVersion(route.snapshot.order, route.owners) } : {}),
  };
}

export function financeRecord<T>(record: T | undefined): { record: T; version: string } {
  if (!record) throw new ExternalError("NOT_FOUND", "Record not found");
  return { record, version: version(record) };
}

export function requireCurrency(snapshot: TripSnapshot): string {
  if (!snapshot.currency) throw new ExternalError("INVALID_PARAMS", "Choose a trip currency first");
  return snapshot.currency;
}

export function readSelection(
  snapshot: TripSnapshot,
  { select, displayed }: Input<"trip.read">,
): unknown {
  switch (select.kind) {
    case "alternatives":
      return alternativesResult(snapshot);
    case "snapshot": {
      const route = itinerary(snapshot, displayed);
      const { media: _media, ...shared } = route.snapshot;
      return {
        kind: "snapshot",
        snapshot: shared,
        versions: versions(route.snapshot, route.owners),
      };
    }
    case "items": {
      const route = itinerary(snapshot, displayed);
      const items = route.snapshot.order
        .map((id) => route.snapshot.items[id])
        .filter((item): item is TripItem => !!item)
        .filter((item) => select.dayId === undefined || item.dayId === select.dayId)
        .filter((item) => select.type === undefined || item.type === select.type);
      const scope =
        route.owners.size && (select.cursor || items.length > (select.limit ?? 100))
          ? `:${orderVersion(route.snapshot.order, route.owners)}`
          : "";
      return {
        kind: "items",
        ...paginate(
          items,
          `items:${select.dayId ?? (select.dayId === null ? "null" : "all")}:${select.type ?? "all"}${scope}`,
          select.limit,
          select.cursor,
          (item) => itemVersion(item, route.owners),
        ),
      };
    }
    case "item":
      return { kind: "item", ...itemResult(itinerary(snapshot, displayed), select.id) };
    case "tripmates":
      return {
        kind: "tripmates",
        ...paginate(
          Object.values(snapshot.friends).sort((a, b) => a.id.localeCompare(b.id)),
          "tripmates",
          select.limit,
          select.cursor,
        ),
      };
    case "tripmate":
      return { kind: "tripmate", ...financeRecord(snapshot.friends[select.id]) };
    case "expenses":
      return {
        kind: "expenses",
        ...paginate(
          Object.values(snapshot.expenses)
            .filter((expense) => select.date === undefined || expense.date === select.date)
            .sort((a, b) => a.id.localeCompare(b.id)),
          `expenses:${select.date ?? (select.date === null ? "null" : "all")}`,
          select.limit,
          select.cursor,
        ),
      };
    case "expense":
      return { kind: "expense", ...financeRecord(snapshot.expenses[select.id]) };
    case "payments":
      return {
        kind: "payments",
        ...paginate(
          Object.values(snapshot.settlements).sort((a, b) => a.id.localeCompare(b.id)),
          "payments",
          select.limit,
          select.cursor,
        ),
      };
    case "payment":
      return { kind: "payment", ...financeRecord(snapshot.settlements[select.id]) };
    case "finance":
      return {
        kind: "finance",
        currency: requireCurrency(snapshot),
        balances: balances(snapshot),
        suggestions: suggestSettlements(snapshot),
      };
  }
}
