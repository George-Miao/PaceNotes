import * as Y from "yjs";
import {
  cleanChoices,
  type Placement,
  placementSchema,
  type TripChoice,
  type TripOption,
  tripChoiceSchema,
  tripOptionSchema,
} from "../trip/alternatives";
import type { TripSnapshot } from "../trip/model";
import { choicesKey, writeFields } from "./document-records";

// Every level has stable keys. In particular, create the placements map even for an
// empty option so two editors adding its first entries merge instead of competing.
type Rows = Y.Map<Y.Map<unknown>>;

function childRows(record: Y.Map<unknown>, field: string): Rows {
  const current = record.get(field);
  if (current instanceof Y.Map) return current;
  const rows = new Y.Map<Y.Map<unknown>>();
  record.set(field, rows);
  return rows;
}

function syncRows<T extends { id: string } | Placement>(
  rows: Rows,
  values: readonly T[],
  previous: readonly T[] | undefined,
  write: (record: Y.Map<unknown>, value: T, prior: T | undefined) => void,
) {
  if (values === previous) return;
  const retained = new Set<string>();
  for (const [rank, value] of values.entries()) {
    const id = "id" in value ? value.id : value.itemId;
    retained.add(id);
    let record = rows.get(id);
    if (!(record instanceof Y.Map)) {
      record = new Y.Map<unknown>();
      rows.set(id, record);
    }
    // A permanent item deletion can leave gaps even on an unchanged sibling.
    if (record.get("rank") !== rank) record.set("rank", rank);
    const prior = previous?.[rank];
    if (value === prior) continue;
    write(
      record,
      value,
      prior && ("id" in prior ? prior.id : prior.itemId) === id ? prior : undefined,
    );
  }
  for (const id of rows.keys()) if (!retained.has(id)) rows.delete(id);
}

export function writeChoices(document: Y.Doc, choices: TripChoice[], previous?: TripChoice[]) {
  syncRows(
    document.getMap<Y.Map<unknown>>(choicesKey),
    choices,
    previous,
    (choice, value, prior) => {
      const { name, dayId, parentOptionId, selectedId, options } = value;
      writeFields(choice, { name, dayId, parentOptionId, selectedId });
      syncRows(childRows(choice, "options"), options, prior?.options, (option, value, prior) => {
        writeFields(option, { name: value.name, note: value.note });
        syncRows(
          childRows(option, "placements"),
          value.placements,
          prior?.placements,
          (record, p) => {
            // A disambiguation belongs to these local times, not to a concurrent move.
            const { dayId, startTime, timeChoice, lodging, durationMinutes, travelMode, position } =
              p;
            writeFields(record, {
              when: { dayId, startTime, timeChoice, lodging },
              durationMinutes,
              travelMode,
              position,
            });
          },
        );
      });
    },
  );
}

function rankedRows(rows: unknown) {
  const entries: { id: string; record: Y.Map<unknown>; rank: number }[] = [];
  if (rows instanceof Y.Map) {
    for (const [id, record] of rows) {
      if (!(record instanceof Y.Map)) continue;
      const rank = record.get("rank");
      entries.push({
        id,
        record,
        rank: typeof rank === "number" && Number.isSafeInteger(rank) ? rank : 0,
      });
    }
  }
  // Concurrent appends have the same rank. Never depend on local map insertion order.
  return entries.sort((a, b) => a.rank - b.rank || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

const choiceFields = tripChoiceSchema.omit({ options: true, selectedId: true });
const optionFields = tripOptionSchema.omit({ placements: true });

export function readChoices(
  document: Y.Doc,
  items: TripSnapshot["items"],
  days: TripSnapshot["days"],
) {
  const choices: TripChoice[] = [];
  for (const { id, record } of rankedRows(document.getMap(choicesKey))) {
    const header = choiceFields.safeParse({
      id,
      name: record.get("name"),
      dayId: record.get("dayId"),
      parentOptionId: record.get("parentOptionId"),
    });
    if (!header.success) continue;
    const options: TripOption[] = [];
    for (const { id, record: option } of rankedRows(record.get("options"))) {
      const fields = optionFields.safeParse({
        id,
        name: option.get("name"),
        note: option.get("note"),
      });
      if (!fields.success) continue;
      const placements: Placement[] = [];
      for (const { id: itemId, record: row } of rankedRows(option.get("placements"))) {
        const item = items[itemId];
        const when = row.get("when");
        if (!item || !when || typeof when !== "object") continue;
        const parsed = placementSchema.safeParse({
          ...when,
          itemId,
          durationMinutes: row.get("durationMinutes"),
          travelMode: row.get("travelMode"),
          position: row.get("position"),
        });
        if (!parsed.success || (item.type === "reservation" && !parsed.data.startTime)) continue;
        if (item.type === "note") {
          parsed.data.startTime = null;
          parsed.data.durationMinutes = 0;
        }
        placements.push(parsed.data);
      }
      options.push({ ...fields.data, placements });
    }
    const selectedId = record.get("selectedId");
    choices.push({
      ...header.data,
      options,
      selectedId: typeof selectedId === "string" ? selectedId : "",
    });
  }
  return cleanChoices(choices, items, days);
}

export function firstPlacementDates(choices: TripChoice[] | undefined) {
  if (!choices?.length) return;
  const dates = new Map<string, string>();
  for (const choice of choices) {
    for (const option of choice.options) {
      for (const { itemId, dayId } of option.placements) {
        if (!dates.has(itemId)) dates.set(itemId, dayId);
      }
    }
  }
  return dates;
}

export function removePlacements(document: Y.Doc, id: string, index: number) {
  for (const choice of document.getMap(choicesKey).values()) {
    const options = choice instanceof Y.Map && choice.get("options");
    if (!(options instanceof Y.Map)) continue;
    for (const option of options.values()) {
      const placements = option instanceof Y.Map && option.get("placements");
      if (!(placements instanceof Y.Map)) continue;
      placements.delete(id);
      if (index < 0) continue;
      for (const row of placements.values()) {
        if (!(row instanceof Y.Map)) continue;
        const rank = row.get("position");
        if (typeof rank !== "number" || rank <= index - 1) continue;
        // Join the two gaps around the deleted slot without crossing any of
        // the fractional positions on either side, including hidden routes.
        row.set("position", rank >= index + 1 ? rank - 1 : (rank + index - 1) / 2);
      }
    }
  }
}
