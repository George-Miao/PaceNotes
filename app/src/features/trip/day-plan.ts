import { calendarMinuteForTime } from "./calendar-layout";
import type { CalendarStartHour, ItineraryItem, TripDay } from "./model";

export type DayPlan<T extends ItineraryItem = ItineraryItem> = {
  day: TripDay;
  items: T[];
  start: T[];
  end: T[];
};

export function buildDayPlans<T extends ItineraryItem>(
  items: T[],
  days: TripDay[],
  calendarStartHour: CalendarStartHour = 0,
): DayPlan<T>[] {
  const stays = items.filter(
    (item) =>
      item.type === "lodging" &&
      item.dayId !== null &&
      item.lodging &&
      item.lodging.endDate > item.lodging.startDate &&
      item.lodging.startDate <= (days.at(-1)?.date ?? "") &&
      item.lodging.endDate >= (days[0]?.date ?? ""),
  );
  const stayIds = new Set(stays.map((item) => item.id));
  const ordinary = new Map<string, T[]>();
  for (const item of items) {
    if (!item.dayId || stayIds.has(item.id)) continue;
    const group = ordinary.get(item.dayId);
    if (group) group.push(item);
    else ordinary.set(item.dayId, [item]);
  }
  return days.map((day) => ({
    day,
    items: orderDayItems(ordinary.get(day.id) ?? [], calendarStartHour),
    start: stays.filter(
      (item) =>
        item.lodging && item.lodging.startDate < day.date && day.date <= item.lodging.endDate,
    ),
    end: stays.filter(
      (item) =>
        item.lodging && item.lodging.startDate <= day.date && day.date < item.lodging.endDate,
    ),
  }));
}

function orderDayItems<T extends ItineraryItem>(
  items: T[],
  calendarStartHour: CalendarStartHour,
): T[] {
  if (items.length < 2) return items;
  // Sort wall times, not instants. A clock-gap entry must stay visible for correction.
  const timed: { item: T; minute: number }[] = [];
  for (const item of items) {
    if (item.startTime) {
      timed.push({ item, minute: calendarMinuteForTime(item.startTime, calendarStartHour) });
    }
  }
  timed.sort((left, right) => left.minute - right.minute);
  let cursor = 0;
  for (const [index, item] of items.entries()) {
    if (item.startTime) items[index] = timed[cursor++]?.item ?? item;
  }
  return items;
}

export function routePredecessor(
  previous: DayPlan | undefined,
  current: DayPlan,
): ItineraryItem | undefined {
  if (!previous || current.start.length || previous.end.length) return;
  if (!current.items.length && !current.end.length) return;
  for (let index = previous.items.length - 1; index >= 0; index--) {
    const item = previous.items[index];
    if (!item || item.type === "transport") return;
    if (item.place) return item;
  }
}

export function routeEntries(previous: DayPlan | undefined, plan: DayPlan) {
  const entries = [
    ...plan.start.map((item) => ({ item, key: `${item.id}:start` })),
    ...plan.items.map((item) => ({ item, key: item.id })),
    ...plan.end.map((item) => ({ item, key: `${item.id}:end` })),
  ];
  const predecessor = routePredecessor(previous, plan);
  if (predecessor) entries.unshift({ item: predecessor, key: predecessor.id });
  return { entries, predecessor };
}

export function routeContinuations(
  order: readonly string[],
  legs: readonly { fromId: string; toId: string }[],
): ReadonlySet<string> {
  const positions = new Map(order.map((id, index) => [id, index]));
  const continuations = new Set<string>();
  for (const leg of legs) {
    const from = positions.get(leg.fromId);
    const to = positions.get(leg.toId);
    if (from === undefined || to === undefined) continue;
    for (let index = from + 1; index < to; index += 1) {
      const id = order[index];
      if (id) continuations.add(id);
    }
  }
  return continuations;
}
