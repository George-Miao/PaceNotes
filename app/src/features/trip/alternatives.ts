import { z } from "zod";
import { calendarDayMinutes, calendarMinuteForTime } from "./calendar-layout";
import {
  type ItineraryItem,
  lodgingSchema,
  type TripDay,
  type TripItem,
  type TripSnapshot,
  travelModeSchema,
  tripDates,
} from "./model";
import { byParent, current, memberships, owner, required } from "./option-tree";

const id = z
  .string()
  .min(1)
  .max(64)
  .refine((value) => !Object.hasOwn(Object.prototype, value));
const name = z.string().trim().min(1).max(120);
const note = z.string().max(4000);
const dayId = z.iso.date();
const optionId = id;
const choiceId = id;
const itemId = id;

// Positions are ranks in the shared order. Only schedules, not item details, belong to a path.
export const placementSchema = z.object({
  itemId,
  dayId,
  startTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullable(),
  timeChoice: z.enum(["earlier", "later"]).nullable(),
  durationMinutes: z.number().int().min(0).max(10080),
  travelMode: travelModeSchema,
  lodging: lodgingSchema.nullable(),
  position: z.number(),
});
export const tripOptionSchema = z.object({ id, name, note, placements: z.array(placementSchema) });
export const tripChoiceSchema = z.object({
  id,
  name,
  dayId,
  parentOptionId: id.nullable(),
  selectedId: id,
  options: z.array(tripOptionSchema).min(1),
});
export const optionSelectionSchema = z.record(id, id);
export const alternativeChangeSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("create"),
    id,
    name,
    dayId,
    parentOptionId: id.optional(),
    optionId,
    optionName: name,
    itemIds: z.array(id),
  }),
  z.strictObject({
    kind: z.literal("addOption"),
    choiceId,
    optionId,
    name,
    note: note.optional(),
    copyFromId: id.optional(),
  }),
  z.strictObject({ kind: z.literal("editChoice"), choiceId, name }),
  z.strictObject({ kind: z.literal("editOption"), optionId, name, note }),
  z.strictObject({ kind: z.literal("select"), optionId }),
  z.strictObject({
    kind: z.literal("assign"),
    optionId,
    itemId,
    fromOptionId: id.optional(),
    newId: id.optional(),
    dayId: dayId.optional(),
    timeChoice: z.enum(["earlier", "later"]).optional(),
  }),
  z.strictObject({ kind: z.literal("remove"), optionId, itemId }),
  z.strictObject({ kind: z.literal("removeOption"), optionId }),
  z.strictObject({ kind: z.literal("collapse"), choiceId }),
]);

export type Placement = z.infer<typeof placementSchema>;
export type TripOption = z.infer<typeof tripOptionSchema>;
export type TripChoice = z.infer<typeof tripChoiceSchema>;
export type OptionSelection = z.infer<typeof optionSelectionSchema>;
export type AlternativeChange = z.infer<typeof alternativeChangeSchema>;

export function itemsInOrder<T extends ItineraryItem>({
  items,
  order,
}: {
  items: Record<string, T>;
  order: string[];
}): T[] {
  return order.map((id) => required(items[id]));
}

export function resolveOptions(
  choices: TripChoice[],
  displayed?: OptionSelection,
): OptionSelection {
  return Object.fromEntries(choices.map((choice) => [choice.id, current(choice, displayed).id]));
}

export function activeChoices(choices: TripChoice[], displayed?: OptionSelection): TripChoice[] {
  const children = byParent(choices);
  const active: TripChoice[] = [];
  function add(parent: string | null) {
    for (const choice of children.get(parent) ?? []) {
      active.push(choice);
      add(current(choice, displayed).id);
    }
  }
  add(null);
  return active;
}

export function optionForItem(
  choices: TripChoice[],
  displayed: OptionSelection,
  itemId: string,
): TripOption | undefined {
  if (!choices.length) return;
  for (const choice of activeChoices(choices, displayed)) {
    const option = current(choice, displayed);
    if (option.placements.some((p) => p.itemId === itemId)) return option;
  }
}

export function optionOwners(choices: TripChoice[], itemId: string): TripOption[] {
  return choices.flatMap((choice) =>
    choice.options.filter((option) => option.placements.some((p) => p.itemId === itemId)),
  );
}

function ancestors(choices: TripChoice[], optionId: string): Map<string, string> {
  const path = new Map<string, string>();
  let next: string | null = optionId;
  while (next) {
    const choice = owner(choices, next);
    if (!choice || path.has(choice.id)) throw new RangeError("Invalid option path");
    path.set(choice.id, next);
    next = choice.parentOptionId;
  }
  return path;
}

export function selectOption(
  choices: TripChoice[],
  displayed: OptionSelection,
  optionId: string,
): OptionSelection {
  return { ...displayed, ...Object.fromEntries(ancestors(choices, optionId)) };
}

// A comparison column can include several independent choices under the same option.
export function selectRoute(choices: TripChoice[], optionIds: readonly string[]) {
  const selection: OptionSelection = {};
  for (const optionId of optionIds) {
    for (const [id, option] of ancestors(choices, optionId)) {
      if (selection[id] && selection[id] !== option) throw new RangeError("Conflicting options");
      selection[id] = option;
    }
  }
  return {
    selection,
    choices: choices.map((choice) => {
      const selectedId = selection[choice.id];
      return selectedId && selectedId !== choice.selectedId ? { ...choice, selectedId } : choice;
    }),
  };
}

// Two placements of a linked entry must disagree on at least one choice.
export function canShareItem(choices: TripChoice[], optionId: string, itemId: string): boolean {
  const path = ancestors(choices, optionId);
  return optionOwners(choices, itemId).every((other) =>
    exclusive(path, ancestors(choices, other.id)),
  );
}

function exclusive(a: Map<string, string>, b: Map<string, string>) {
  for (const [key, value] of a) if (b.has(key) && b.get(key) !== value) return true;
  return false;
}

export function choiceBranch(choices: TripChoice[], choiceId: string): TripChoice[] {
  const root = choices.find((choice) => choice.id === choiceId);
  if (!root) return [];
  const children = byParent(choices);
  const result = [root];
  for (const choice of result)
    for (const option of choice.options) result.push(...(children.get(option.id) ?? []));
  return result;
}

export function choiceDays(choices: TripChoice[], choiceId: string): string[] {
  const branch = choiceBranch(choices, choiceId);
  const dates = new Set<string>();
  for (const choice of branch) {
    for (const option of choice.options)
      for (const p of option.placements) {
        dates.add(p.dayId);
        if (p.lodging)
          for (const day of tripDates(p.lodging.startDate, p.lodging.endDate)) dates.add(day);
      }
    if (
      choice.options.every((option) => !option.placements.length) &&
      !branch.some((other) => choice.options.some((option) => option.id === other.parentOptionId))
    )
      dates.add(choice.dayId);
  }
  return [...dates].sort();
}

// Compare one decision at a time. Keep unrelated previews, but use saved options below it.
export function* alternativePaths(
  choices: TripChoice[],
  displayed: OptionSelection,
  choiceId: string,
): Generator<OptionSelection> {
  const [root, ...nested] = choiceBranch(choices, choiceId);
  if (!root) return;
  const selection = resolveOptions(choices, displayed);
  for (const child of nested) selection[child.id] = child.selectedId;
  const base = root.parentOptionId
    ? selectOption(choices, selection, root.parentOptionId)
    : selection;
  const currentId = base[root.id];
  yield base;
  for (const option of root.options) {
    if (option.id !== currentId) yield { ...base, [root.id]: option.id };
  }
}

export function placedItem<T extends ItineraryItem>(item: T | undefined, p: Placement): T {
  return {
    ...required(item),
    dayId: p.dayId,
    startTime: p.startTime,
    timeChoice: p.timeChoice,
    durationMinutes: p.durationMinutes,
    travelMode: p.travelMode,
    lodging: p.lodging,
  };
}

export function placement(item: TripItem, position: number): Placement {
  if (!item.dayId) throw new RangeError("Choose a day for this entry");
  return {
    itemId: item.id,
    dayId: item.dayId,
    startTime: item.startTime,
    timeChoice: item.timeChoice ?? null,
    durationMinutes: item.durationMinutes,
    travelMode: item.travelMode,
    lodging: item.lodging,
    position,
  };
}

export function projectItems<T extends ItineraryItem>(
  items: T[],
  choices: TripChoice[],
  displayed?: OptionSelection,
  owners?: Map<string, string>,
): T[] {
  if (!choices.length) return items;
  const managed = memberships(choices);
  const active = new Map<string, Placement>();
  for (const choice of activeChoices(choices, displayed)) {
    const option = current(choice, displayed);
    for (const p of option.placements) {
      active.set(p.itemId, p);
      owners?.set(p.itemId, option.id);
    }
  }
  const visible: { item: T; position: number }[] = [];
  for (const [position, item] of items.entries()) {
    const p = active.get(item.id);
    if (p) visible.push({ item: placedItem(item, p), position: p.position });
    else if (!managed.has(item.id)) visible.push({ item, position });
  }
  return visible.sort((a, b) => a.position - b.position).map(({ item }) => item);
}

export function projectTrip<
  T extends { items: Record<string, ItineraryItem>; order: string[]; choices?: TripChoice[] },
>(snapshot: T, displayed?: OptionSelection, owners?: Map<string, string>): T {
  if (!snapshot.choices?.length) return snapshot;
  const visible = projectItems(itemsInOrder(snapshot), snapshot.choices, displayed, owners);
  return {
    ...snapshot,
    items: Object.fromEntries(visible.map((item) => [item.id, item])),
    order: visible.map((item) => item.id),
  };
}

function anchor(dayId: string, days: TripDay[]): string {
  return days.find((day) => day.id >= dayId)?.id ?? required(days.at(-1)).id;
}

export function resizeAlternatives(snapshot: TripSnapshot, days: TripDay[]): TripChoice[] {
  const allowed = new Set(days.map((day) => day.id));
  return (snapshot.choices ?? []).map((choice) => ({
    ...choice,
    dayId: anchor(choice.dayId, days),
    options: choice.options.map((option) => ({
      ...option,
      placements: option.placements.filter((p) => allowed.has(p.dayId)),
    })),
  }));
}

export function rangeImpact(snapshot: TripSnapshot, startDate: string, endDate: string) {
  const outside = (day: string) => day < startDate || day > endDate;
  const removed = (item: Pick<TripItem, "dayId" | "lodging">) =>
    item.dayId && (outside(item.dayId) || (item.lodging && item.lodging.startDate >= endDate));
  const retained = new Set<string>();
  const lost = new Set<string>();
  const options: string[] = [];
  for (const item of Object.values(snapshot.items)) if (removed(item)) lost.add(item.id);
  for (const choice of snapshot.choices ?? []) {
    for (const option of choice.options) {
      let affected = outside(choice.dayId) && !option.placements.length;
      for (const p of option.placements) {
        if (removed(p)) {
          lost.add(p.itemId);
          affected = true;
        } else retained.add(p.itemId);
        if (p.lodging && outside(p.lodging.endDate)) affected = true;
        if (
          !affected &&
          p.startTime &&
          endDate < snapshot.endDate &&
          p.durationMinutes + calendarMinuteForTime(p.startTime, snapshot.calendarStartHour) >
            tripDates(p.dayId, endDate).length * calendarDayMinutes
        )
          affected = true;
      }
      if (affected) options.push(`${choice.name}: ${option.name}`);
    }
  }
  for (const id of retained) lost.delete(id);
  return { inboxCount: lost.size, options };
}

/** Only rooted options can survive a concurrent parent deletion. Discard dangling links,
 * never the underlying entry. Resolve concurrent incompatible assignments by stable ID. */
export function cleanChoices(
  choices: TripChoice[],
  items: Record<string, ItineraryItem>,
  days: TripDay[],
): TripChoice[] {
  if (!choices.length || !days.length) return [];
  const valid = new Set(days.map((d) => d.id));
  const children = byParent(choices);
  const pending = [...(children.get(null) ?? [])];
  const seen = new Set<string>();
  const paths = new Map<string, Map<string, string>>();
  const rooted: TripChoice[] = [];
  for (const choice of pending) {
    if (seen.has(choice.id) || !choice.options.length) continue;
    seen.add(choice.id);
    const options: TripOption[] = [];
    for (const option of choice.options) {
      if (seen.has(option.id)) continue;
      seen.add(option.id);
      paths.set(
        option.id,
        new Map(choice.parentOptionId ? paths.get(choice.parentOptionId) : undefined).set(
          choice.id,
          option.id,
        ),
      );
      options.push(option);
      pending.push(...(children.get(option.id) ?? []));
    }
    if (!options.length) continue;
    const selectedId = options.some((o) => o.id === choice.selectedId)
      ? choice.selectedId
      : required(options[0]).id;
    rooted.push({ ...choice, dayId: anchor(choice.dayId, days), selectedId, options });
  }
  const owners = new Map<string, Map<string, string>[]>();
  const placed = new Map<string, Placement[]>();
  for (const option of rooted
    .flatMap((c) => c.options)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const path = required(paths.get(option.id));
    placed.set(
      option.id,
      option.placements.filter((p) => {
        if (!Object.hasOwn(items, p.itemId) || !valid.has(p.dayId)) return false;
        const others = owners.get(p.itemId);
        if (others) {
          if (!others.every((other) => exclusive(path, other))) return false;
          others.push(path);
        } else owners.set(p.itemId, [path]);
        return true;
      }),
    );
  }
  return rooted.map((choice) => ({
    ...choice,
    options: choice.options.map((o) => ({ ...o, placements: required(placed.get(o.id)) })),
  }));
}
