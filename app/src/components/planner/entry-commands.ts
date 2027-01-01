import type { ItemChange } from "~/components/calendar/calendar-item-gestures";
import {
  addTripItem,
  applyCalendarItemChange,
  applyCalendarItemChanges,
  type CalendarItemChange,
} from "~/features/collaboration/document";
import { calendarOrder } from "~/features/trip/calendar-layout";
import type { TripItem } from "~/features/trip/model";
import type { PlannerEditor } from "./editor";
import type { PlanContent } from "./usePlannerData";
import type { PlannerSchedule } from "./usePlannerSchedule";
import type { PlannerTrip } from "./usePlannerSession";

export type EntryEditing = {
  trip: PlannerTrip;
  editor: PlannerEditor;
  timing: Pick<PlannerSchedule, "schedule" | "moveVisible">;
};

export function entryCommands(
  { trip, editor, timing }: EntryEditing,
  { dayPlans, inboxItems }: Pick<PlanContent, "dayPlans" | "inboxItems">,
  selectDay?: (dayId: string) => void,
) {
  const { document, snapshot, displayed, owners, readDisplayed } = trip;
  const { schedule, moveVisible } = timing;
  const changeItems = (changes: readonly ItemChange[]) => {
    let working = snapshot;
    const mutations: CalendarItemChange[] = [];
    // A group gesture writes once, only after every new local time is valid.
    const prepareNext = (): { clamped: boolean } => {
      const change = changes[mutations.length];
      if (!change) {
        const result = applyCalendarItemChanges(document, mutations, working.order, displayed);
        const first = changes[0];
        if (first) selectDay?.(first.dayId);
        return result;
      }
      const { dayId, startTime, durationMinutes, item } = change;
      const moved = dayId !== item.dayId || startTime !== item.startTime;
      const timeChoice = moved ? null : (item.timeChoice ?? null);
      return (
        schedule({ ...item, dayId, startTime, durationMinutes, timeChoice }, (resolved) => {
          if (moved) {
            if (working === snapshot) working = { ...snapshot, items: { ...snapshot.items } };
            working.items[item.id] = resolved;
            working.order = calendarOrder(working, resolved, change.orderBeforeId);
          }
          mutations.push({
            id: item.id,
            patch: { dayId, startTime, durationMinutes, timeChoice: resolved.timeChoice ?? null },
            ...(change.extendThrough ? { extendThrough: change.extendThrough } : {}),
          });
          return prepareNext();
        }) ?? { clamped: false }
      );
    };
    return prepareNext();
  };
  const makeFlexible = (item: TripItem) => {
    applyCalendarItemChange(
      document,
      {
        id: item.id,
        patch: { startTime: null, durationMinutes: 0, timeChoice: null },
      },
      displayed,
    );
  };
  const duplicate = (item: TripItem) => {
    const latest = readDisplayed();
    const source = latest.items[item.id];
    if (!source) return;
    const sourceIndex = latest.order.indexOf(source.id);
    schedule({ ...source, id: crypto.randomUUID() }, (resolved) => {
      addTripItem(
        document,
        resolved,
        sourceIndex < 0 ? undefined : sourceIndex + 1,
        displayed,
        owners.get(item.id),
      );
    });
  };
  const itemsFor = (item: TripItem) =>
    dayPlans.find((plan) => plan.day.id === item.dayId)?.items ?? inboxItems;
  const canReorderItem = (item: TripItem, delta: -1 | 1) => {
    const items = itemsFor(item);
    const source = items.findIndex((candidate) => candidate.id === item.id);
    const destination = source + delta;
    return source >= 0 && destination >= 0 && destination < items.length;
  };

  return {
    onChangeItem: (change: ItemChange) => changeItems([change]),
    onChangeItems: changeItems,
    canReorderItem,
    onReorderItem: (item: TripItem, delta: -1 | 1) => moveVisible(item.id, delta, itemsFor(item)),
    onDuplicateItem: duplicate,
    onMakeFlexible: makeFlexible,
    onDeleteItem: editor.removeItem,
  };
}
