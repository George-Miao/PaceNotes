import type { TripChoice, TripOption } from "~/features/trip/alternatives";

/** Removing one option promotes a lone survivor. Collapsing keeps only the selected path. */
export function removalImpact(choices: TripChoice[], choice: TripChoice, remove?: TripOption) {
  const children = new Map<string, TripChoice[]>();
  for (const child of choices) {
    if (child.parentOptionId === null) continue;
    const siblings = children.get(child.parentOptionId);
    if (siblings) siblings.push(child);
    else children.set(child.parentOptionId, [child]);
  }

  const removedChoices: TripChoice[] = [];
  const kept: TripOption[] = [];
  const discarded = new Set<string>();
  const inbox = new Set<string>();
  function visit(option: TripOption, keep: boolean) {
    if (keep) kept.push(option);
    else {
      discarded.add(option.id);
      for (const placement of option.placements) inbox.add(placement.itemId);
    }
    for (const child of children.get(option.id) ?? []) {
      removedChoices.push(child);
      for (const nested of child.options) visit(nested, keep && child.selectedId === nested.id);
    }
  }

  let replacement: TripOption | undefined;
  let promoted: TripOption | undefined;
  if (remove) {
    if (choice.options.length === 1) removedChoices.push(choice);
    else if (choice.options.length === 2) promoted = choice.options.find((o) => o.id !== remove.id);
    else if (remove.id === choice.selectedId) {
      const index = choice.options.findIndex((o) => o.id === remove.id);
      replacement = choice.options[index + 1] ?? choice.options[index - 1];
    }
    visit(remove, false);
  } else {
    for (const option of choice.options) visit(option, choice.selectedId === option.id);
  }

  // A surviving placement anywhere in the trip keeps its item out of the inbox.
  for (const other of choices) {
    for (const option of other.options) {
      if (discarded.has(option.id)) continue;
      for (const placement of option.placements) inbox.delete(placement.itemId);
    }
  }
  return { removedChoices, kept, replacement, promoted, inbox: [...inbox] };
}
