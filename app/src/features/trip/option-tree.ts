import type { OptionSelection, TripChoice, TripOption } from "./alternatives";

// Every reference must resolve before a mutation can reach the document.
export function required<T>(value: T | undefined): T {
  if (value === undefined) throw new RangeError("Incomplete route");
  return value;
}

export function owner(choices: TripChoice[], optionId: string) {
  return choices.find((choice) => choice.options.some((option) => option.id === optionId));
}

export function current(choice: TripChoice, displayed?: OptionSelection): TripOption {
  return (
    choice.options.find((option) => option.id === displayed?.[choice.id]) ??
    choice.options.find((option) => option.id === choice.selectedId) ??
    required(choice.options[0])
  );
}

export function byParent(choices: TripChoice[]) {
  const children = new Map<string | null, TripChoice[]>();
  for (const choice of choices) {
    const siblings = children.get(choice.parentOptionId);
    if (siblings) siblings.push(choice);
    else children.set(choice.parentOptionId, [choice]);
  }
  return children;
}

export function memberships(choices: TripChoice[]) {
  const ids = new Set<string>();
  for (const choice of choices)
    for (const option of choice.options) for (const p of option.placements) ids.add(p.itemId);
  return ids;
}
