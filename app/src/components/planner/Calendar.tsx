import { lazy, type ReactNode, Suspense } from "react";
import type { ItemChange } from "~/components/calendar/calendar-item-gestures";
import type { CalendarEditing } from "~/components/calendar/Grid";
import {
  addTripItem,
  applyCalendarItemChange,
  applyCalendarItemChanges,
  type CalendarItemChange,
} from "~/features/collaboration/document";
import { activeChoices, choiceDays, type TripChoice } from "~/features/trip/alternatives";
import { calendarOrder } from "~/features/trip/calendar-layout";
import { useUiLanguage } from "~/features/trip/language";
import type { Lodging, TripItem } from "~/features/trip/model";
import type { PlannerCreation } from "./creation";
import type { PlannerEditor } from "./editor";
import { hasOfflineDetails, OfflineDetails } from "./OfflineDetails";
import type { PlanAlternatives } from "./usePlannerAlternatives";
import type { PlanContent, PlannerPlan } from "./usePlannerData";
import type { PlannerSchedule } from "./usePlannerSchedule";
import type { PlannerTrip } from "./usePlannerSession";
import type { PlannerNavigation, PlannerSelection } from "./usePlannerView";

const Calendar = lazy(() =>
  import("~/components/calendar/Grid").then(({ Calendar }) => ({ default: Calendar })),
);

type Editing = {
  trip: PlannerTrip;
  editor: PlannerEditor;
  additions: PlannerCreation;
  timing: Pick<PlannerSchedule, "schedule" | "moveVisible">;
};

function calendarEditing(
  { trip, editor, additions, timing }: Editing,
  dayPlans: PlanContent["dayPlans"],
  selectCalendarDay: PlannerNavigation["selectCalendarDay"],
): CalendarEditing {
  const { document, snapshot, displayed, owners, readDisplayed } = trip;
  const { creation, renderCreationSearch, addCalendarItem } = additions;
  const { schedule, moveVisible } = timing;

  const changeCalendarItems = (changes: readonly ItemChange[]) => {
    let working = snapshot;
    const mutations: CalendarItemChange[] = [];
    // A group gesture writes once, only after every new local time is valid.
    const prepareNext = (): { clamped: boolean } => {
      const change = changes[mutations.length];
      if (!change) {
        const result = applyCalendarItemChanges(document, mutations, working.order, displayed);
        const first = changes[0];
        if (first) selectCalendarDay(first.dayId);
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
  const makeCalendarItemFlexible = (item: TripItem) => {
    applyCalendarItemChange(
      document,
      {
        id: item.id,
        patch: { startTime: null, durationMinutes: 0, timeChoice: null },
      },
      displayed,
    );
  };
  const duplicateCalendarItem = (item: TripItem) => {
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
  const moveCalendarNote = (noteId: string, dayId: string, afterItemId: string | null) => {
    const note = snapshot.items[noteId];
    if (note?.type !== "note") return;
    const next = snapshot.order.filter((id) => id !== noteId);
    const firstDayIndex = next.findIndex((id) => snapshot.items[id]?.dayId === dayId);
    const insertion = afterItemId
      ? next.indexOf(afterItemId) + 1
      : firstDayIndex >= 0
        ? firstDayIndex
        : next.length;
    next.splice(insertion, 0, noteId);
    applyCalendarItemChange(
      document,
      {
        id: noteId,
        patch: { dayId, startTime: null, durationMinutes: 0 },
        order: next,
      },
      displayed,
    );
    selectCalendarDay(dayId);
  };
  const changeCalendarLodging = (item: TripItem, lodging: Lodging) => {
    const dayId = lodging.startDate;
    return (
      schedule({ ...item, dayId, lodging, startTime: null, timeChoice: null }, (resolved) => {
        const result = applyCalendarItemChange(
          document,
          {
            id: item.id,
            patch: { dayId, startTime: null, lodging, timeChoice: resolved.timeChoice ?? null },
            extendThrough: lodging.endDate,
          },
          displayed,
        );
        selectCalendarDay(dayId);
        return result;
      }) ?? { clamped: false }
    );
  };
  const calendarItemsFor = (item: TripItem) =>
    dayPlans.find((plan) => plan.day.id === item.dayId)?.items ?? [];
  const canMoveCalendarItem = (item: TripItem, delta: -1 | 1) => {
    const items = calendarItemsFor(item);
    const source = items.findIndex((candidate) => candidate.id === item.id);
    const destination = source + delta;
    return source >= 0 && destination >= 0 && destination < items.length;
  };
  const moveCalendarItem = (item: TripItem, delta: -1 | 1) =>
    moveVisible(item.id, delta, calendarItemsFor(item));

  return {
    editor: editor.panels.map(({ panel }) => panel),
    creationPanel: creation?.anchor === "day" ? renderCreationSearch() : null,
    onChangeItems: changeCalendarItems,
    onChangeItem: (change) => changeCalendarItems([change]),
    onMoveNote: moveCalendarNote,
    canReorderItem: canMoveCalendarItem,
    onReorderItem: moveCalendarItem,
    onDuplicateItem: duplicateCalendarItem,
    onMakeFlexible: makeCalendarItemFlexible,
    onDeleteItem: editor.removeItem,
    onAddItem: addCalendarItem,
    onChangeLodging: changeCalendarLodging,
  };
}

export function PlannerCalendar({
  trip,
  data,
  navigation,
  editing,
  selection,
  renderSelectors,
}: {
  trip: PlannerPlan;
  data: PlanContent;
  navigation: Pick<PlannerNavigation, "calendarFocusRequest" | "selectCalendarDay">;
  editing: Editing | null;
  selection: Pick<PlannerSelection, "selectedId" | "selectItem" | "closeEditor">;
  renderSelectors: PlanAlternatives["renderSelectors"];
}) {
  const uiLanguage = useUiLanguage();
  const { snapshot, displayed, choices, owners } = trip;
  const { dayPlans, orderedItems, routeLegs, placeViews } = data;
  const { calendarFocusRequest, selectCalendarDay } = navigation;
  const { selectedId, selectItem, closeEditor } = selection;
  const selected = selectedId ? (snapshot.items[selectedId] ?? null) : null;
  const calendarSelectors = new Map<string, ReactNode>();
  if (choices.length) {
    const byDay = new Map<string, TripChoice[]>();
    for (const choice of activeChoices(choices, displayed)) {
      for (const day of choiceDays(choices, choice.id)) {
        const group = byDay.get(day);
        if (group) group.push(choice);
        else byDay.set(day, [choice]);
      }
    }
    for (const [day, group] of byDay) calendarSelectors.set(day, renderSelectors(group, day, true));
  }

  return (
    <Suspense fallback={<span className="spinner" />}>
      <Calendar
        days={snapshot.days}
        owners={owners}
        daySelectors={calendarSelectors}
        orderedItems={orderedItems}
        legsByDay={routeLegs}
        places={placeViews}
        language={uiLanguage}
        calendarStartHour={snapshot.calendarStartHour}
        editing={editing ? calendarEditing(editing, dayPlans, selectCalendarDay) : null}
        focusRequest={calendarFocusRequest}
        selected={selected}
        details={
          trip.offline && selected && hasOfflineDetails(selected) ? (
            <OfflineDetails item={selected} />
          ) : null
        }
        onSelect={(item, dayId) =>
          selectItem(
            item.id,
            dayId ?? item.dayId ?? undefined,
            item.type === "lodging" && dayId ? "start" : null,
          )
        }
        onClearSelection={editing ? editing.editor.dismissEditor : closeEditor}
      />
    </Suspense>
  );
}
