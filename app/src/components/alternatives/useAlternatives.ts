import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  activeChoices,
  choiceBranch,
  choiceDays,
  type OptionSelection,
  resolveOptions,
  type TripChoice,
} from "~/features/trip/alternatives";
import type { ItineraryItem } from "~/features/trip/model";

export const noChoices: TripChoice[] = [];

// The shared default is the starting point, not a live navigation command.
export function useAlternatives(choices: TripChoice[], paused = false) {
  const [view, setView] = useState<OptionSelection>(() => resolveOptions(choices));
  const [changed, setChanged] = useState(false);
  const last = useRef(view);
  const displayed = useMemo(() => resolveOptions(choices, view), [choices, view]);
  useEffect(() => {
    if (paused) return;
    const shared = resolveOptions(choices);
    if (choices.some(({ id }) => last.current[id] && last.current[id] !== shared[id]))
      setChanged(true);
    last.current = shared;
    // Remember new choices before a later remote selection, including inactive children.
    setView((old) =>
      Object.keys(old).length === choices.length &&
      choices.every(({ id }) => old[id] === displayed[id])
        ? old
        : displayed,
    );
  }, [choices, displayed, paused]);
  const show = useCallback(
    (next: OptionSelection) => {
      setView(next);
      if (choices.every((choice) => next[choice.id] === choice.selectedId)) setChanged(false);
    },
    [choices],
  );
  const local = useCallback((next: TripChoice[]) => {
    const shared = resolveOptions(next);
    if (next.some(({ id }) => last.current[id] && last.current[id] !== shared[id]))
      setChanged(false);
    last.current = shared;
  }, []);
  return {
    displayed,
    show,
    changed,
    local,
    showSelected: () => show(resolveOptions(choices)),
    selected: (selection: OptionSelection) => {
      last.current = { ...last.current, ...selection };
      setView({ ...displayed, ...selection });
      setChanged(false);
    },
  };
}

// When a route skips this day, keep the switch at the missing stop's position.
export function selectorsForDay(
  items: ItineraryItem[],
  dayId: string,
  choices: TripChoice[],
  displayed: OptionSelection,
  canonical?: ItineraryItem[],
): Map<string, TripChoice[]> {
  const result = new Map<string, TripChoice[]>();
  if (!choices.length) return result;
  const active = activeChoices(choices, displayed);
  for (const choice of active) {
    if (!choiceDays(choices, choice.id).includes(dayId)) continue;
    const branch = choiceBranch(choices, choice.id);
    const owned = new Set<string>();
    let position = Infinity;
    for (const child of branch)
      for (const option of child.options)
        for (const p of option.placements) {
          if (
            p.dayId !== dayId &&
            !(p.lodging && p.lodging.startDate <= dayId && p.lodging.endDate >= dayId)
          )
            continue;
          if (active.includes(child) && displayed[child.id] === option.id) owned.add(p.itemId);
          position = Math.min(position, p.position);
        }
    const first = items.find((item) => owned.has(item.id));
    const next =
      first ??
      items.find(
        (item, index) =>
          !(item.lodging && item.lodging.startDate < dayId) &&
          (canonical ? canonical.findIndex((entry) => entry.id === item.id) : index) >= position,
      );
    const key = next?.id ?? "";
    const at = result.get(key);
    if (at) at.push(choice);
    else result.set(key, [choice]);
  }
  return result;
}
