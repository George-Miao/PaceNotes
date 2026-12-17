import { Icon } from "@iconify/react";
import { iconForItem } from "~/components/planner/item-icon";
import { itemTitle } from "~/features/google/item-title";
import {
  calendarMinuteForTime,
  rollingTimeForCalendarMinute,
} from "~/features/trip/calendar-layout";
import { useTripText } from "~/features/trip/language";
import { clippedLodgingGuide } from "./calendar-coordinates";
import type { CalendarProps } from "./Grid";
import lodgingStyles from "./Lodging.module.css";
import styles from "./Track.module.css";
import type { CalendarGestures } from "./useCalendarGestures";

export function CalendarDragPreview({
  calendar: { calendarStartHour, places },
  gestures: { gesture, preview, dragPointer, lodgingPointer },
}: {
  calendar: Pick<CalendarProps, "calendarStartHour" | "places">;
  gestures: CalendarGestures;
}) {
  const text = useTripText();
  if (gesture?.type === "item" && gesture.active && gesture.edge === "move" && dragPointer) {
    const itemDragStartMinute = calendarMinuteForTime(
      preview?.startTime ?? gesture.item.startTime ?? "08:00",
      calendarStartHour,
    );
    const duration = (preview?.durationMinutes ?? gesture.item.durationMinutes) || 60;
    return (
      <div
        className={styles.dragProxy}
        data-calendar-drag-proxy
        style={{
          left: dragPointer.x - dragPointer.offsetX,
          top: dragPointer.y - dragPointer.offsetY,
          width: dragPointer.width,
          height: dragPointer.height,
        }}
      >
        <strong className={styles.blockTitle}>
          <Icon icon={iconForItem(gesture.item)} />
          <span>{itemTitle(gesture.item, places, text)}</span>
        </strong>
        <time>
          {rollingTimeForCalendarMinute(itemDragStartMinute, calendarStartHour)} -{" "}
          {rollingTimeForCalendarMinute(itemDragStartMinute + duration, calendarStartHour)}
        </time>
      </div>
    );
  }
  if (gesture?.type !== "lodging" || !lodgingPointer) return null;
  if (gesture.edge === "move") {
    if (!gesture.active) return null;
    return (
      <div
        className={lodgingStyles.lodgingDragProxy}
        data-calendar-lodging-drag-proxy
        style={{
          left: lodgingPointer.x - lodgingPointer.offsetX,
          top: lodgingPointer.y - lodgingPointer.offsetY,
          width: lodgingPointer.width,
          height: lodgingPointer.height,
        }}
        aria-hidden="true"
      >
        <Icon icon={iconForItem(gesture.item)} />
        <span>{itemTitle(gesture.item, places, text)}</span>
      </div>
    );
  }
  const lodgingGuide = clippedLodgingGuide(lodgingPointer);
  return lodgingGuide ? (
    <div
      className={lodgingStyles.lodgingResizeGuide}
      data-calendar-lodging-resize-guide
      style={lodgingGuide}
      aria-hidden="true"
    />
  ) : null;
}
