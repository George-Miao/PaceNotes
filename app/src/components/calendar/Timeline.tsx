import { type ReactNode, useMemo } from "react";
import { mapEntry } from "~/components/places/map-hover";
import { itemTitle } from "~/features/google/item-title";
import {
  buildCalendarLayout,
  type CalendarDayLayout,
  type CalendarSegment,
  type CalendarStay,
  calendarLastSlot,
  calendarSnapMinutes,
} from "~/features/trip/calendar-layout";
import { createTripText, formatTravelDuration } from "~/features/trip/language";
import type { TripItem } from "~/features/trip/model";
import { type CalendarPreview, clamp, minutePercent } from "./calendar-coordinates";
import { lodgingWithLeaveTime } from "./calendar-lodging-gestures";
import type { CalendarControls, CalendarProps } from "./Grid";
import { CalendarHourLines, useCalendarTrackGeometry } from "./HourLines";
import hours from "./Hours.module.css";
import { NoteStack, noteDropTarget } from "./Notes";
import { CalendarTimeGutter, CalendarTrack } from "./Track";
import styles from "./Track.module.css";
import type { CalendarGestures } from "./useCalendarGestures";
import { useCalendarTimeGuide } from "./useCalendarViewport";

type TimelineData = Pick<
  CalendarProps,
  | "days"
  | "orderedItems"
  | "legsByDay"
  | "calendarStartHour"
  | "language"
  | "places"
  | "owners"
  | "onSelect"
  | "selected"
>;

function usePreviewSegments(
  { days, orderedItems, legsByDay, calendarStartHour }: TimelineData,
  gestures?: CalendarGestures,
) {
  const preview = gestures?.preview;
  const groupPreviews = gestures?.groupPreviews;
  return useMemo(() => {
    if (!groupPreviews?.length && !preview) return null;
    const previewById = new Map<string, CalendarPreview>();
    if (groupPreviews?.length) {
      for (const candidate of groupPreviews) previewById.set(candidate.itemId, candidate);
    } else if (preview) {
      previewById.set(preview.itemId, preview);
    }
    const items = orderedItems.map((item) => {
      const next = previewById.get(item.id);
      return next
        ? {
            ...item,
            dayId: next.dayId,
            startTime: next.startTime,
            durationMinutes: next.durationMinutes,
          }
        : item;
    });
    return new Map(
      buildCalendarLayout(days, items, legsByDay, calendarStartHour).map((column) => [
        column.day.id,
        column.segments.filter((segment) => previewById.has(segment.item.id)),
      ]),
    );
  }, [calendarStartHour, days, groupPreviews, legsByDay, orderedItems, preview]);
}

export function CalendarTimeline({
  calendar,
  layout,
  dayLabels,
  controls,
}: {
  calendar: TimelineData;
  layout: readonly CalendarDayLayout[];
  dayLabels: readonly string[];
  controls: CalendarControls | null;
}) {
  const { calendarStartHour, language, places, owners, onSelect } = calendar;
  const gestures = controls?.gestures;
  const menu = controls?.menu;
  const gesture = gestures?.gesture;
  const preview = gestures?.preview;
  const { timeGuide, updateTimeGuide, clearTimeGuide } = useCalendarTimeGuide(!!gesture);
  const text = createTripText(language);
  const { updateTrackGeometry, stayPosition } = useCalendarTrackGeometry();
  const previewSegmentsByDay = usePreviewSegments(calendar, gestures);
  const resize =
    gesture?.type === "item" && gesture.edge !== "move" && preview
      ? {
          itemId: preview.itemId,
          duration: formatTravelDuration(preview.durationMinutes, language),
        }
      : null;

  const itemControls = (
    segment: CalendarSegment,
    title: string,
    content: ReactNode,
    notes: readonly TripItem[] | undefined,
  ) => {
    const open = menu?.itemMenuHandler(segment);
    const selected = gestures
      ? gestures.selectedIds.has(segment.item.id)
      : calendar.selected?.id === segment.item.id;
    return {
      selected,
      dragging:
        gesture?.type === "item" &&
        gesture.active &&
        gesture.members.some((member) => member.item.id === segment.item.id),
      handlers: gestures
        ? {
            onContextMenu: open,
            onKeyDown: open,
            onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
              const control =
                event.target instanceof Element ? event.target.closest("button") : null;
              const primary = event.currentTarget.querySelector(`.${styles.blockSelect}`);
              if (control && control !== primary) return;
              gestures.beginItemInteraction(event, segment);
            },
          }
        : undefined,
      children: (
        <>
          {gestures && !segment.continuesBefore ? (
            <button
              type="button"
              className={styles.resizeStart}
              aria-label={text("changeStart", { title })}
              onPointerDown={(event) => {
                event.stopPropagation();
                gestures.beginItemGesture(event, segment, "start");
              }}
            />
          ) : null}
          <button
            type="button"
            className={styles.blockSelect}
            aria-pressed={selected}
            aria-label={title}
            onClick={(event) => {
              if (gestures) {
                if (gestures.consumeSuppressedClick()) return;
                if (menu?.state?.type === "item" && menu.state.segment.item.id === segment.item.id)
                  return;
                if (event.ctrlKey || event.metaKey) {
                  gestures.toggleItem(segment.item.id);
                  return;
                }
                gestures.selectItem(segment.item.id);
              }
              onSelect(segment.item, segment.dayId);
            }}
            {...noteDropTarget(segment.dayId, segment.item.id, controls?.onMoveNote)}
            onKeyDown={gestures ? (event) => gestures.handleItemKey(event, segment) : undefined}
          >
            {content}
          </button>
          {gestures && !segment.continuesAfter ? (
            <button
              type="button"
              className={styles.resizeEnd}
              aria-label={text("changeEnd", { title })}
              onPointerDown={(event) => {
                event.stopPropagation();
                gestures.beginItemGesture(event, segment, "end");
              }}
            />
          ) : null}
          {notes ? (
            <NoteStack notes={notes} onSelect={onSelect} owners={owners} draggable={!!controls} />
          ) : null}
        </>
      ),
    };
  };

  const renderStay = (stay: CalendarStay, leaveLabel: string, content: ReactNode) => {
    const menuHandlers = menu?.lodgingMenuHandlers(stay.item);
    return (
      <>
        <button
          type="button"
          className={styles.staySelect}
          {...menuHandlers}
          onClick={() => {
            gestures?.selectItem(stay.item.id);
            onSelect(stay.item, stay.dayId);
          }}
        >
          {content}
        </button>
        {controls && menuHandlers ? (
          <button
            type="button"
            className={styles.stayHandle}
            aria-label={leaveLabel}
            onContextMenu={menuHandlers.onContextMenu}
            onPointerDown={(event) => controls.gestures.startStay(event, stay)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowUp" && event.key !== "ArrowDown") {
                menuHandlers.onKeyDown(event);
                return;
              }
              event.preventDefault();
              const lodging = stay.item.lodging;
              if (!lodging) return;
              const delta = event.key === "ArrowUp" ? -calendarSnapMinutes : calendarSnapMinutes;
              const nextMinute = clamp(
                stay.endMinute + delta,
                0,
                Math.max(stay.endMinute, calendarLastSlot),
              );
              if (nextMinute === stay.endMinute) return;
              controls.onChangeLodging(
                stay.item,
                lodgingWithLeaveTime(lodging, stay.dayId, nextMinute, calendarStartHour),
              );
            }}
          />
        ) : null}
      </>
    );
  };

  return (
    <>
      <CalendarTimeGutter
        calendarStartHour={calendarStartHour}
        hoverMinute={gesture ? undefined : timeGuide?.minute}
      />
      <CalendarHourLines onGeometryChange={updateTrackGeometry} />
      {timeGuide && !gesture ? (
        <div className={hours.timeGuideLayer}>
          <div
            className={hours.timeGuide}
            data-calendar-time-guide
            style={{ top: minutePercent(timeGuide.minute) }}
            aria-hidden="true"
          />
        </div>
      ) : null}
      {layout.map((column, dayIndex) => (
        <CalendarTrack
          key={`track:${column.day.id}`}
          column={column}
          calendarStartHour={calendarStartHour}
          places={places}
          language={language}
          interactions={{
            editable: !!controls,
            fieldset: {
              "aria-label": dayLabels[dayIndex],
              style: { gridColumn: dayIndex + 2, gridRow: 3 },
              onPointerDown: gestures?.beginSelection,
              onPointerMove: (event) => updateTimeGuide(event, column.day.id),
              onPointerLeave: () => clearTimeGuide(column.day.id),
              onContextMenu: menu ? (event) => menu.openEmpty(event, column.day.id) : undefined,
            },
            addTrigger: menu?.addTrigger(
              "empty",
              column.day.id,
              dayLabels[dayIndex] ?? column.day.date,
            ),
            stayPreview: gestures?.stayPreview ?? null,
            stayPosition,
            renderStay,
            previews: previewSegmentsByDay?.get(column.day.id),
            resize,
            itemControls,
            overflow: column.overflow.length ? (
              <div className={styles.overflow}>
                {column.overflow.map((item) => {
                  const notes = column.noteGroups.find(
                    (group) => group.anchorItemId === item.id,
                  )?.notes;
                  return (
                    <div key={item.id} className={styles.overflowItem}>
                      <button
                        type="button"
                        {...mapEntry(item)}
                        onClick={() => {
                          gestures?.selectItem(item.id);
                          onSelect(item, column.day.id);
                        }}
                      >
                        {itemTitle(item, places, text)}
                      </button>
                      {notes ? (
                        <NoteStack
                          notes={notes}
                          onSelect={onSelect}
                          owners={owners}
                          draggable={!!controls}
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null,
          }}
        />
      ))}
    </>
  );
}
