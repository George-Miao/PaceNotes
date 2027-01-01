import { lazy, type ReactNode, Suspense } from "react";
import type { CalendarEditing } from "~/components/calendar/Grid";
import { applyCalendarItemChange } from "~/features/collaboration/document";
import { activeChoices, choiceDays, type TripChoice } from "~/features/trip/alternatives";
import { useUiLanguage } from "~/features/trip/language";
import type { Lodging, TripItem } from "~/features/trip/model";
import type { PlannerCreation } from "./creation";
import { type EntryEditing, entryCommands } from "./entry-commands";
import { hasOfflineDetails, OfflineDetails } from "./OfflineDetails";
import type { PlanAlternatives } from "./usePlannerAlternatives";
import type { PlanContent, PlannerPlan } from "./usePlannerData";
import type { PlannerNavigation, PlannerSelection } from "./usePlannerView";

const Calendar = lazy(() =>
  import("~/components/calendar/Grid").then(({ Calendar }) => ({ default: Calendar })),
);

type Editing = EntryEditing & { additions: PlannerCreation };

function calendarEditing(
  editing: Editing,
  data: PlanContent,
  selectCalendarDay: PlannerNavigation["selectCalendarDay"],
): CalendarEditing {
  const { trip, editor, additions, timing } = editing;
  const { document, snapshot, displayed } = trip;
  const { creation, renderCreationSearch, addCalendarItem } = additions;
  const { schedule } = timing;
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

  return {
    ...entryCommands(editing, data, selectCalendarDay),
    editor: editor.panels.map(({ panel }) => panel),
    creationPanel: creation?.anchor === "day" ? renderCreationSearch() : null,
    onMoveNote: moveCalendarNote,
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
  const { orderedItems, routeLegs, placeViews } = data;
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
        editing={editing ? calendarEditing(editing, data, selectCalendarDay) : null}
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
