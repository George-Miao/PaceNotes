import { routePredecessor } from "~/components/planner/planner-routes";
import {
  activeChoices,
  alternativePaths,
  choiceBranch,
  type OptionSelection,
  type Placement,
  type TripChoice,
  type TripOption,
} from "~/features/trip/alternatives";
import type { DayPlan } from "~/features/trip/day-plan";

// Load more columns as the user scrolls through a large choice.
export const routeBatchSize = 16;

function overnightSource(path: DayPlan[], index: number) {
  const plan = path[index];
  if (!plan) return;
  const source = routePredecessor(path[index - 1], plan);
  if (!source?.place) return;
  const first =
    plan.items.find((item) => item.type === "transport" || item.place) ??
    plan.end.find((item) => item.place);
  const destination = first?.type === "transport" ? first.transport?.from : first?.place;
  if (destination && destination.placeId !== source.place.placeId) return source;
}

// A shared first stop may receive a different overnight leg, even if its own schedule is fixed.
export function comparisonDayIds(paths: DayPlan[][], affected: string[]) {
  const baseline = paths[0];
  if (!baseline) return [];
  const assigned = new Set(affected);
  const ids: string[] = [];
  for (const [index, plan] of baseline.entries()) {
    if (!assigned.has(plan.day.id)) {
      const previous = baseline[index - 1];
      if (!previous || !assigned.has(previous.day.id)) continue;
      const source = overnightSource(baseline, index);
      const changed = paths.some((path) => {
        if (path === baseline) return false;
        const other = overnightSource(path, index);
        return (
          source?.place?.placeId !== other?.place?.placeId ||
          source?.startTime !== other?.startTime ||
          source?.durationMinutes !== other?.durationMinutes ||
          (source?.timeChoice ?? null) !== (other?.timeChoice ?? null)
        );
      });
      if (!changed) continue;
    }
    ids.push(plan.day.id);
  }
  return ids;
}

// Include offscreen columns, but not the unselected options of nested choices.
export function branchStops(choices: TripChoice[], choiceId: string) {
  const required = new Map<string | null, Set<string>>();
  const placements = new Map<string, Placement>();
  const varying = new Set<string>();
  const optional = new Set<string>();
  const branch = choiceBranch(choices, choiceId);
  const root = branch[0];
  const reachable = new Set(root?.options.map((option) => option.id));
  for (const choice of branch) {
    if (choice.parentOptionId && reachable.has(choice.parentOptionId))
      reachable.add(choice.selectedId);
  }
  for (const choice of branch.reverse()) {
    let common: Set<string> | undefined;
    for (const option of choice.options) {
      if (!reachable.has(option.id)) continue;
      const ids = required.get(option.id) ?? new Set<string>();
      for (const p of option.placements) {
        ids.add(p.itemId);
        const first = placements.get(p.itemId);
        if (!first) {
          placements.set(p.itemId, p);
          continue;
        }
        if (
          first.dayId !== p.dayId ||
          first.lodging?.startDate !== p.lodging?.startDate ||
          first.lodging?.endDate !== p.lodging?.endDate
        )
          optional.add(p.itemId);
        else if (
          first.startTime !== p.startTime ||
          first.timeChoice !== p.timeChoice ||
          first.durationMinutes !== p.durationMinutes ||
          (first.lodging &&
            Object.keys(first.lodging.leaveTimes).some(
              (day) => first.lodging?.leaveTimes[day] !== p.lodging?.leaveTimes[day],
            ))
        )
          varying.add(p.itemId);
      }
      if (!common) common = ids;
      else for (const id of common) if (!ids.has(id)) common.delete(id);
    }
    if (!common) continue;
    const siblings = required.get(choice.parentOptionId);
    if (!siblings) required.set(choice.parentOptionId, common);
    else for (const id of common) siblings.add(id);
  }
  const guaranteed = required.get(root?.parentOptionId ?? null);
  for (const id of placements.keys()) if (!guaranteed?.has(id)) optional.add(id);
  return { optional, varying };
}

export function comparisonPaths(
  choices: TripChoice[],
  displayed: OptionSelection,
  focus: TripChoice,
  limit = routeBatchSize,
) {
  const activeForTrip = activeChoices(choices).some((choice) => choice.id === focus.id);
  function describe(selection: OptionSelection, number: number) {
    const steps: { choice: TripChoice; option: TripOption }[] = [];
    const parents = new Set<string>();
    for (const choice of activeChoices(choices, selection)) {
      if (choice.id !== focus.id && !(choice.parentOptionId && parents.has(choice.parentOptionId)))
        continue;
      const option = choice.options.find((option) => option.id === selection[choice.id]);
      if (!option) continue;
      steps.push({ choice, option });
      parents.add(option.id);
    }
    const selected =
      activeForTrip && steps.every(({ choice, option }) => choice.selectedId === option.id);
    return { number, selection, steps, selected };
  }

  const paths = [];
  for (const selection of alternativePaths(choices, displayed, focus.id)) {
    if (paths.length === limit) return { paths, more: true };
    paths.push(describe(selection, paths.length + 1));
  }
  return { paths, more: false };
}
