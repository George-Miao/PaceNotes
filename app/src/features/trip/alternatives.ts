import { z } from "zod";
import { calendarDayMinutes, calendarMinuteForTime } from "./calendar-layout";
import {
  type ItineraryItem,
  lodgingForDates,
  lodgingSchema,
  type TripDay,
  type TripItem,
  type TripSnapshot,
  travelModeSchema,
  tripDates,
  validateItemTimes,
} from "./model";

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

// Every reference must resolve before a mutation can reach the document.
function required<T>(value: T | undefined): T {
  if (value === undefined) throw new RangeError("Incomplete route");
  return value;
}

export function itemsInOrder<T extends ItineraryItem>({
  items,
  order,
}: {
  items: Record<string, T>;
  order: string[];
}): T[] {
  return order.map((id) => required(items[id]));
}

function owner(choices: TripChoice[], optionId: string) {
  return choices.find((choice) => choice.options.some((option) => option.id === optionId));
}

function optionById(choices: TripChoice[], optionId: string): TripOption {
  const option = owner(choices, optionId)?.options.find((option) => option.id === optionId);
  if (!option) throw new RangeError("Unknown option");
  return option;
}

function current(choice: TripChoice, displayed?: OptionSelection): TripOption {
  return (
    choice.options.find((option) => option.id === displayed?.[choice.id]) ??
    choice.options.find((option) => option.id === choice.selectedId) ??
    required(choice.options[0])
  );
}

export function resolveOptions(
  choices: TripChoice[],
  displayed?: OptionSelection,
): OptionSelection {
  return Object.fromEntries(choices.map((choice) => [choice.id, current(choice, displayed).id]));
}

function byParent(choices: TripChoice[]) {
  const children = new Map<string | null, TripChoice[]>();
  for (const choice of choices) {
    const siblings = children.get(choice.parentOptionId);
    if (siblings) siblings.push(choice);
    else children.set(choice.parentOptionId, [choice]);
  }
  return children;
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

function memberships(choices: TripChoice[]) {
  const ids = new Set<string>();
  for (const choice of choices)
    for (const option of choice.options) for (const p of option.placements) ids.add(p.itemId);
  return ids;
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

function updateOption(choices: TripChoice[], next: TripOption): TripChoice[] {
  const choice = owner(choices, next.id);
  if (!choice) throw new RangeError("Unknown option");
  return choices.map((c) =>
    c === choice ? { ...c, options: c.options.map((o) => (o.id === next.id ? next : o)) } : c,
  );
}

export function saveSchedule(
  snapshot: TripSnapshot,
  item: TripItem,
  displayed?: OptionSelection,
): TripSnapshot {
  const choices = snapshot.choices ?? [];
  const previous = snapshot.items[item.id];
  const option = optionForItem(choices, displayed ?? {}, item.id);
  if (!option) {
    if (previous && optionOwners(choices, item.id).length)
      throw new RangeError("This entry is not on the displayed route");
    return {
      ...snapshot,
      items: { ...snapshot.items, [item.id]: item },
      order: previous ? snapshot.order : [...snapshot.order, item.id],
    };
  }
  const placements = item.dayId
    ? option.placements.map((p) => (p.itemId === item.id ? placement(item, p.position) : p))
    : option.placements.filter((p) => p.itemId !== item.id);
  const { startTime, timeChoice, durationMinutes, travelMode, lodging } = required(previous);
  const shared = {
    ...item,
    dayId: null,
    startTime,
    timeChoice: timeChoice ?? null,
    durationMinutes,
    travelMode,
    lodging,
  };
  return {
    ...snapshot,
    items: { ...snapshot.items, [item.id]: shared },
    choices: updateOption(choices, { ...option, placements }),
  };
}

/** Common rows keep their shared slots. Space the active rows between their common neighbors. */
export function reorderSchedule(
  snapshot: TripSnapshot,
  ids: string[],
  displayed?: OptionSelection,
): TripSnapshot {
  const choices = snapshot.choices;
  if (!choices?.length) return { ...snapshot, order: ids };
  const managed = memberships(choices);
  const common = ids.filter((id) => !managed.has(id));
  let cursor = 0;
  const order = snapshot.order.map((id) => (managed.has(id) ? id : (common[cursor++] ?? id)));
  const positions = new Map(order.map((id, index) => [id, index]));
  let previous = -1;
  let left = -1;
  for (let i = 0; i <= ids.length; i++) {
    const id = ids[i];
    if (id && managed.has(id)) continue;
    const right = id ? required(positions.get(id)) : order.length;
    for (let j = previous + 1; j < i; j++)
      positions.set(required(ids[j]), left + ((right - left) * (j - previous)) / (i - previous));
    previous = i;
    left = right;
  }
  const active = new Set(
    activeChoices(choices, displayed).map((choice) => current(choice, displayed).id),
  );
  return {
    ...snapshot,
    order,
    choices: choices.map((choice) => ({
      ...choice,
      options: choice.options.map((option) =>
        !active.has(option.id)
          ? option
          : {
              ...option,
              placements: option.placements.map((p) => ({
                ...p,
                position: required(positions.get(p.itemId)),
              })),
            },
      ),
    })),
  };
}

function selectedPlacements(choices: TripChoice[], root: TripOption): Placement[] {
  const children = byParent(choices);
  const options = [root];
  const placements: Placement[] = [];
  for (const option of options) {
    placements.push(...option.placements);
    for (const child of children.get(option.id) ?? []) options.push(current(child));
  }
  return placements;
}

function collapse(snapshot: TripSnapshot, choice: TripChoice, keepChildren: boolean): TripSnapshot {
  const choices = required(snapshot.choices);
  const kept = current(choice);
  const placements = keepChildren ? kept.placements : selectedPlacements(choices, kept);
  const subtree = new Set(choiceBranch(choices, choice.id));
  const remaining = choices.filter((candidate) => !subtree.has(candidate));
  if (keepChildren) {
    for (const child of choices.filter((c) => c.parentOptionId === kept.id)) {
      const [, ...descendants] = choiceBranch(choices, child.id);
      remaining.push({ ...child, parentOptionId: choice.parentOptionId }, ...descendants);
    }
  }
  if (choice.parentOptionId) {
    const parent = optionById(remaining, choice.parentOptionId);
    return {
      ...snapshot,
      choices: updateOption(remaining, {
        ...parent,
        placements: [...parent.placements, ...placements],
      }),
    };
  }
  const items = { ...snapshot.items };
  const oldIndex = new Map(snapshot.order.map((id, i) => [id, i]));
  const rank = new Map<string, number>();
  for (const p of placements) {
    items[p.itemId] = placedItem(items[p.itemId], p);
    if (oldIndex.get(p.itemId) !== p.position) rank.set(p.itemId, p.position);
  }
  const next: TripSnapshot = { ...snapshot, items, choices: remaining };
  if (rank.size) {
    // Promoted items now take integer slots. Keep all other placements between
    // their neighbors, even on a route that is not currently on screen.
    const points: { itemId: string; position: number; placement?: Placement }[] =
      snapshot.order.map((itemId, index) => ({ itemId, position: rank.get(itemId) ?? index }));
    next.choices = remaining.map((c) => ({
      ...c,
      options: c.options.map((option) => ({
        ...option,
        placements: option.placements.map((p) => {
          const copy = { ...p };
          points.push({ itemId: p.itemId, position: p.position, placement: copy });
          return copy;
        }),
      })),
    }));
    points.sort(
      (a, b) =>
        a.position - b.position ||
        required(oldIndex.get(a.itemId)) - required(oldIndex.get(b.itemId)),
    );
    const order: string[] = [];
    let left = -1;
    for (let i = 0; i <= points.length; i++) {
      const point = points[i];
      if (point?.placement) continue;
      for (let j = left + 1; j < i; j++) {
        required(points[j]?.placement).position = order.length - 1 + (j - left) / (i - left);
      }
      if (point) order.push(point.itemId);
      left = i;
    }
    next.order = order;
  }
  if (!remaining.length) delete next.choices;
  return next;
}

function checkFresh(choices: TripChoice[], id: string) {
  if (choices.some((choice) => choice.id === id) || owner(choices, id))
    throw new RangeError("Duplicate alternative ID");
}

function requireDay(snapshot: TripSnapshot, day: string | null): asserts day is string {
  if (!day || !snapshot.days.some((d) => d.id === day))
    throw new RangeError("Choose a day in this trip");
}

function assign(
  snapshot: TripSnapshot,
  change: Extract<AlternativeChange, { kind: "assign" }>,
): TripSnapshot {
  const choices = snapshot.choices ?? [];
  const target = optionById(choices, change.optionId);
  const { itemId, fromOptionId, newId } = change;
  const item = snapshot.items[itemId];
  if (!item || !Object.hasOwn(snapshot.items, itemId)) throw new RangeError("Unknown entry");
  if (newId && snapshot.order.length >= 500) throw new RangeError("The trip already has 500 items");
  const owners = optionOwners(choices, itemId);
  const source = fromOptionId ? optionById(choices, fromOptionId) : owners[0];
  const previous = source?.placements.find((p) => p.itemId === itemId);
  if (source && !previous) throw new RangeError("Entry is not in this option");
  if (!newId && !canShareItem(choices, target.id, itemId))
    throw new RangeError("Choose a separate copy for this route");
  if (newId && Object.hasOwn(snapshot.items, newId)) throw new RangeError("Duplicate item ID");
  const original = previous ? placedItem(item, previous) : item;
  const day = change.dayId ?? original.dayId;
  requireDay(snapshot, day);
  let lodging = original.lodging;
  if (lodging && lodging.startDate !== day) {
    const dates = tripDates(lodging.startDate, lodging.endDate);
    const start = snapshot.days.findIndex((d) => d.id === day);
    const end = snapshot.days[start + dates.length - 1];
    if (!end) throw new RangeError("Stay ends outside the trip");
    const previousStay = lodging;
    lodging = lodgingForDates(
      day,
      end.date,
      Object.fromEntries(
        dates
          .slice(1)
          .map((date, i) => [
            required(snapshot.days[start + i + 1]).date,
            required(previousStay.leaveTimes[date]),
          ]),
      ),
    );
  }
  if (original.type === "reservation" && !original.startTime)
    throw new RangeError("Choose a time for this reservation");
  const scheduled = {
    ...original,
    id: newId ?? itemId,
    dayId: day,
    lodging,
    timeChoice:
      change.timeChoice ?? (day === original.dayId ? (original.timeChoice ?? null) : null),
  };
  validateItemTimes(scheduled, snapshot.timeZone);
  const p = placement(scheduled, previous?.position ?? snapshot.order.indexOf(itemId));
  const placements =
    newId && source === target
      ? target.placements.map((entry) => (entry.itemId === itemId ? p : entry))
      : [...target.placements, p];
  return {
    ...snapshot,
    choices: updateOption(choices, { ...target, placements }),
    items:
      previous && !newId
        ? snapshot.items
        : { ...snapshot.items, [scheduled.id]: { ...scheduled, dayId: null } },
    order: newId ? [...snapshot.order, newId] : snapshot.order,
  };
}

export function changeAlternatives(snapshot: TripSnapshot, input: AlternativeChange): TripSnapshot {
  const change = alternativeChangeSchema.parse(input);
  let choices = snapshot.choices ?? [];
  if (change.kind === "create") {
    checkFresh(choices, change.id);
    checkFresh(choices, change.optionId);
    if (change.id === change.optionId) throw new RangeError("Duplicate alternative ID");
    requireDay(snapshot, change.dayId);
    const parent = change.parentOptionId ? optionById(choices, change.parentOptionId) : null;
    const ids = new Set(change.itemIds);
    const items = { ...snapshot.items };
    const placements: Placement[] = [];
    const managed = memberships(choices);
    for (const id of ids) {
      const item = items[id];
      if (!item || !Object.hasOwn(items, id)) throw new RangeError("Unknown entry");
      const existing = parent?.placements.find((p) => p.itemId === id);
      if (existing) placements.push(existing);
      else {
        if (managed.has(id)) throw new RangeError("This entry is already in another option");
        requireDay(snapshot, item.dayId);
        placements.push(placement(item, snapshot.order.indexOf(id)));
        items[id] = { ...item, dayId: null };
      }
    }
    if (parent)
      choices = updateOption(choices, {
        ...parent,
        placements: parent.placements.filter((p) => !ids.has(p.itemId)),
      });
    const option = { id: change.optionId, name: change.optionName, note: "", placements };
    return {
      ...snapshot,
      items,
      choices: [
        ...choices,
        {
          id: change.id,
          name: change.name,
          dayId: change.dayId,
          parentOptionId: parent?.id ?? null,
          selectedId: option.id,
          options: [option],
        },
      ],
    };
  }
  if (change.kind === "assign") return assign(snapshot, change);
  const choice =
    "choiceId" in change
      ? choices.find((c) => c.id === change.choiceId)
      : owner(choices, change.optionId);
  if (!choice) throw new RangeError("Unknown alternative");
  const replace = (next: TripChoice) => ({
    ...snapshot,
    choices: choices.map((c) => (c === choice ? next : c)),
  });
  switch (change.kind) {
    case "addOption": {
      checkFresh(choices, change.optionId);
      const source = choice.options.find((option) => option.id === change.copyFromId);
      if (change.copyFromId && !source) throw new RangeError("Unknown source option");
      const option = {
        id: change.optionId,
        name: change.name,
        note: change.note ?? "",
        placements: source ? selectedPlacements(choices, source) : [],
      };
      return replace({ ...choice, options: [...choice.options, option] });
    }
    case "editChoice":
      return replace({ ...choice, name: change.name });
    case "editOption":
      return {
        ...snapshot,
        choices: updateOption(choices, {
          ...optionById(choices, change.optionId),
          name: change.name,
          note: change.note,
        }),
      };
    case "select":
      return { ...snapshot, choices: selectRoute(choices, [change.optionId]).choices };
    case "remove": {
      const option = optionById(choices, change.optionId);
      const placements = option.placements.filter((p) => p.itemId !== change.itemId);
      if (placements.length === option.placements.length)
        throw new RangeError("Entry is not in this option");
      return { ...snapshot, choices: updateOption(choices, { ...option, placements }) };
    }
    case "removeOption": {
      const index = choice.options.findIndex((o) => o.id === change.optionId);
      const options = choice.options.filter((o) => o.id !== change.optionId);
      const branch = new Set(
        choices
          .filter((c) => c.parentOptionId === change.optionId)
          .flatMap((c) => choiceBranch(choices, c.id)),
      );
      if (!options.length) {
        branch.add(choice);
        const next: TripSnapshot = { ...snapshot, choices: choices.filter((c) => !branch.has(c)) };
        if (!next.choices?.length) delete next.choices;
        return next;
      }
      const selectedId =
        choice.selectedId === change.optionId
          ? required(options[index] ?? options.at(-1)).id
          : choice.selectedId;
      const next = { ...choice, options, selectedId };
      const result = { ...snapshot, choices: replace(next).choices.filter((c) => !branch.has(c)) };
      return options.length === 1 ? collapse(result, next, true) : result;
    }
    case "collapse":
      return collapse(snapshot, choice, false);
  }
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
