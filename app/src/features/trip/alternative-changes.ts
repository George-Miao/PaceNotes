import {
  type AlternativeChange,
  activeChoices,
  alternativeChangeSchema,
  canShareItem,
  choiceBranch,
  type OptionSelection,
  optionForItem,
  optionOwners,
  type Placement,
  placedItem,
  placement,
  selectRoute,
  type TripChoice,
  type TripOption,
} from "./alternatives";
import {
  lodgingForDates,
  type TripItem,
  type TripSnapshot,
  tripDates,
  validateItemTimes,
} from "./model";
import { byParent, current, memberships, owner, required } from "./option-tree";

function optionById(choices: TripChoice[], optionId: string): TripOption {
  const option = owner(choices, optionId)?.options.find((option) => option.id === optionId);
  if (!option) throw new RangeError("Unknown option");
  return option;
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
