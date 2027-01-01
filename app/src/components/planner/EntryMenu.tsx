import { adjustmentForItem } from "~/components/calendar/calendar-item-gestures";
import { EntryMenu } from "~/components/calendar/Menus";
import { menuPosition } from "~/components/calendar/menu-invocation";
import { itemTitle } from "~/features/google/item-title";
import { buildCalendarLayout, calendarMinuteForTime } from "~/features/trip/calendar-layout";
import { useTripText, useUiLanguage } from "~/features/trip/language";
import type { TripItem } from "~/features/trip/model";
import { type EntryEditing, entryCommands } from "./entry-commands";
import type { EntryTarget } from "./useEntryMenu";
import type { PlanContent } from "./usePlannerData";

function adjustmentTarget(item: TripItem, { snapshot }: EntryEditing["trip"], data: PlanContent) {
  if (item.type === "note" || item.type === "lodging" || !item.dayId) return null;
  const { days, calendarStartHour } = snapshot;
  const day = days.findIndex((day) => day.id === item.dayId);
  if (day < 0) return null;
  if (item.startTime) {
    return { item, startMinute: calendarMinuteForTime(item.startTime, calendarStartHour) };
  }
  // Only flexible stops need the calendar to resolve incoming travel, stays and overflow.
  const layout = buildCalendarLayout(days, data.orderedItems, data.routeLegs, calendarStartHour);
  return layout[day]?.segments.find((segment) => segment.item.id === item.id);
}

export default function ItineraryEntryMenu({
  target,
  editing,
  data,
  close,
}: {
  target: EntryTarget;
  editing: EntryEditing;
  data: PlanContent;
  close: () => void;
}) {
  const language = useUiLanguage();
  const text = useTripText();
  const { trip, editor } = editing;
  const { snapshot, owners } = trip;
  const { id, dayId, boundary, point } = target;
  const item = snapshot.items[id];
  if (!item || !target.button.isConnected) return null;
  const commands = entryCommands(editing, data);
  const { days, calendarStartHour } = snapshot;
  const segment = adjustmentTarget(item, trip, data);
  return (
    <EntryMenu
      item={item}
      title={itemTitle(item, data.placeViews, text)}
      language={language}
      position={menuPosition(point.x, point.y)}
      focusFirst={point.focusFirst}
      owned={owners.has(id)}
      commands={commands}
      onEdit={() => editor.selectItem(id, dayId, boundary)}
      onAdjust={
        segment
          ? (action) => {
              const index = new Map(days.map((day, i) => [day.id, i]));
              const change = adjustmentForItem(segment, action, index, days, calendarStartHour);
              if (change) commands.onChangeItem(change);
            }
          : null
      }
      onClose={close}
    />
  );
}
