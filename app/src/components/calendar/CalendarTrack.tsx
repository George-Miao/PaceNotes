import { Icon } from "@iconify/react";
import bedDoubleIcon from "@iconify-icons/lucide/bed-double";
import { type ComponentProps, Fragment, type ReactNode, useMemo } from "react";
import { mapEntry } from "~/components/places/map-hover";
import { iconForItem, iconForTravelMode } from "~/components/planner/item-icon";
import type { GooglePlaceView } from "~/features/google/google";
import { itemTitle } from "~/features/google/item-title";
import {
  type CalendarDayLayout,
  type CalendarSegment,
  type CalendarStay,
  calendarDayMinutes,
  calendarMinimumMinutes,
  rollingTimeForCalendarMinute,
  timeForCalendarMinute,
} from "~/features/trip/calendar-layout";
import { createTripText, formatTravelDuration, travelModeLabel } from "~/features/trip/language";
import type { CalendarStartHour, ItineraryItem, TripLanguage } from "~/features/trip/model";
import styles from "./Calendar.module.css";
import { minutePercent } from "./calendar-coordinates";

type CalendarRange = { startMinute: number; endMinute: number };
const fullDay: CalendarRange = { startMinute: 0, endMinute: calendarDayMinutes };

export function CalendarTimeGutter({
  calendarStartHour,
  range,
  hoverMinute,
}: {
  calendarStartHour: CalendarStartHour;
  range?: CalendarRange;
  hoverMinute?: number | undefined;
}) {
  const { startMinute, endMinute } = range ?? fullDay;
  const duration = endMinute - startMinute;
  const labels = useMemo(
    () =>
      Array.from({ length: duration / 60 + 1 }, (_, index) => {
        const minute = startMinute + index * 60;
        return (
          <time
            className={styles.hourLabel}
            key={minute}
            style={{ top: minutePercent(minute - startMinute, duration) }}
          >
            {rollingTimeForCalendarMinute(minute, calendarStartHour)}
          </time>
        );
      }),
    [calendarStartHour, duration, startMinute],
  );
  return (
    <div
      className={`${styles.timeGutter}${range ? ` ${styles.rangeGutter}` : ""}`}
      data-calendar-time-gutter
      aria-hidden="true"
    >
      {labels}
      {hoverMinute !== undefined ? (
        <time
          className={styles.hoverTime}
          data-calendar-hover-time
          style={{ top: minutePercent(hoverMinute - startMinute, duration) }}
        >
          {rollingTimeForCalendarMinute(hoverMinute, calendarStartHour)}
        </time>
      ) : null}
    </div>
  );
}

type TrackEditing<T extends ItineraryItem> = {
  fieldset: ComponentProps<"fieldset">;
  addTrigger: ReactNode;
  overflow: ReactNode;
  previews: readonly CalendarSegment<T>[] | undefined;
  resize: { itemId: string; duration: string } | null;
  stayPreview: { key: string; endMinute: number } | null;
  stayPosition: (minute: number) => string;
  renderStay: (stay: CalendarStay<T>, leaveLabel: string, content: ReactNode) => ReactNode;
  itemControls: (
    segment: CalendarSegment<T>,
    title: string,
    content: ReactNode,
    notes: readonly T[] | undefined,
  ) => {
    selected: boolean;
    dragging: boolean;
    handlers: Pick<ComponentProps<"article">, "onPointerDown" | "onContextMenu" | "onKeyDown">;
    children: ReactNode;
  };
};

type TrackProps<T extends ItineraryItem> = {
  column: CalendarDayLayout<T>;
  calendarStartHour: CalendarStartHour;
  places: ReadonlyMap<string, GooglePlaceView>;
  language: TripLanguage;
} & (
  | { range: CalendarRange; shared?: boolean; editing?: never; optionNames?: never }
  | {
      range?: never;
      shared?: never;
      editing: TrackEditing<T>;
      optionNames: ReadonlyMap<string, string>;
    }
);

function laneStyle(
  entry: CalendarSegment<ItineraryItem> | CalendarDayLayout<ItineraryItem>["routeGaps"][number],
  range: CalendarRange,
) {
  const span = range.endMinute - range.startMinute;
  const block = "endMinute" in entry;
  const duration = block ? entry.endMinute - entry.startMinute : entry.durationMinutes;
  const inset = block ? 0.25 : 0.6;
  return {
    top: minutePercent(entry.startMinute - range.startMinute, span),
    height: minutePercent(Math.max(calendarMinimumMinutes, duration), span),
    left: `calc(${(entry.lane / entry.laneCount) * 100}% + ${inset}em)`,
    width: `calc(${100 / entry.laneCount}% - ${2 * inset}em)`,
  };
}

export function CalendarTrack<T extends ItineraryItem>({
  column,
  calendarStartHour,
  places,
  language,
  optionNames,
  range = fullDay,
  shared,
  editing,
}: TrackProps<T>) {
  const text = createTripText(language);
  const duration = range.endMinute - range.startMinute;
  const content = (
    <>
      {editing?.addTrigger}
      {column.stays.map((stay) => {
        const endMinute =
          editing?.stayPreview?.key === stay.key ? editing.stayPreview.endMinute : stay.endMinute;
        const endPosition = editing
          ? editing.stayPosition(endMinute)
          : minutePercent(endMinute - range.startMinute, duration);
        const leaveLabel = `${text("leaveAt")} ${rollingTimeForCalendarMinute(endMinute, calendarStartHour)}`;
        const option = optionNames?.get(stay.item.id);
        const label = (
          <>
            <Icon icon={bedDoubleIcon} aria-hidden="true" />
            <span className={styles.stayCopy}>
              <span>
                {text("stayAt", { title: itemTitle(stay.item, places) })}
                {option !== undefined ? ` · ${option}` : null}
              </span>
            </span>
          </>
        );
        return (
          <Fragment key={stay.key}>
            <div
              className={`${styles.stayArea}${stay.conflict ? ` ${styles.stayConflict}` : ""}`}
              {...mapEntry(stay.item)}
              data-calendar-stay-id={stay.item.id}
              data-calendar-stay-date={stay.dayId}
              data-calendar-stay-conflict={stay.conflict ? "true" : undefined}
              data-leave-time={timeForCalendarMinute(endMinute, calendarStartHour)}
              style={{ height: endPosition }}
            >
              {editing ? (
                editing.renderStay(stay, leaveLabel, label)
              ) : (
                <div className={styles.staySelect}>
                  {label}
                  {shared ? <small>{leaveLabel}</small> : null}
                </div>
              )}
            </div>
            {!shared ? (
              <small
                className={`${styles.stayLeaveTime}${stay.conflict ? ` ${styles.stayLeaveConflict}` : ""}`}
                data-calendar-stay-leave-id={stay.item.id}
                data-calendar-stay-leave-date={stay.dayId}
                aria-hidden={editing ? true : undefined}
                style={{ top: endPosition }}
              >
                {leaveLabel}
              </small>
            ) : null}
          </Fragment>
        );
      })}
      {editing?.previews?.map((segment) => (
        <div
          className={styles.dropPreview}
          data-calendar-drop-preview
          key={`preview:${segment.key}`}
          style={laneStyle(segment, range)}
        >
          <strong className={styles.blockTitle}>
            <Icon icon={iconForItem(segment.item)} />
            <span>{itemTitle(segment.item, places)}</span>
          </strong>
          <time>
            {rollingTimeForCalendarMinute(segment.startMinute, calendarStartHour)} -{" "}
            {rollingTimeForCalendarMinute(segment.endMinute, calendarStartHour)}
            {editing.resize?.itemId === segment.item.id ? ` (${editing.resize.duration})` : null}
          </time>
        </div>
      ))}
      {column.routeGaps.map((gap) => {
        const travelDuration = formatTravelDuration(gap.totalDurationMinutes, language);
        const label = gap.conflict ? `${travelDuration} - ${text("conflict")}` : travelDuration;
        const mode = travelModeLabel(language, gap.mode);
        return (
          <div
            data-calendar-route-leg
            data-travel-mode={gap.mode}
            role="img"
            aria-label={`${mode} - ${label}`}
            className={`${styles.routeGap}${gap.conflict ? ` ${styles.routeConflict}` : ""}`}
            key={gap.key}
            style={laneStyle(gap, range)}
          >
            <i aria-hidden="true" />
            <span className={styles.routeInfo} data-calendar-route-info aria-hidden="true">
              <Icon
                className={styles.routeIcon}
                data-calendar-route-icon
                icon={iconForTravelMode(gap.mode)}
                aria-hidden="true"
              />
              <span className={styles.routeMode} data-calendar-route-mode>
                {mode}
              </span>
              <span className={styles.routeDuration} data-calendar-route-duration>
                {label}
              </span>
            </span>
          </div>
        );
      })}
      {column.segments.map((segment) => {
        const title = itemTitle(segment.item, places);
        const option = optionNames?.get(segment.item.id);
        const start = rollingTimeForCalendarMinute(segment.startMinute, calendarStartHour);
        const end = rollingTimeForCalendarMinute(segment.endMinute, calendarStartHour);
        const time = `${segment.provisional ? `${text("flexible")} · ` : ""}${start} - ${end}`;
        const minutes = segment.endMinute - segment.startMinute;
        const label = (
          <>
            <strong className={styles.blockTitle}>
              <Icon icon={iconForItem(segment.item)} />
              <span>{segment.continuesBefore ? text("continued") : title}</span>
              {option !== undefined ? <small className={styles.option}>{option}</small> : null}
            </strong>
            <time>{time}</time>
          </>
        );
        const controls = editing?.itemControls(
          segment,
          title,
          label,
          column.noteGroups.find((group) => group.anchorItemId === segment.item.id)?.notes,
        );
        return (
          <article
            className={`${styles.block}${segment.provisional ? ` ${styles.provisional}` : ""}${controls?.selected ? ` ${styles.selected}` : ""}${controls?.dragging ? ` ${styles.dragOrigin}` : ""}`}
            {...mapEntry(segment.item)}
            data-calendar-item-id={segment.item.id}
            data-compact={minutes < 30 ? "inline" : minutes < 45 ? "stacked" : undefined}
            data-option={option}
            data-calendar-selected={controls?.selected}
            key={segment.key}
            style={laneStyle(segment, range)}
            {...controls?.handlers}
          >
            {controls ? (
              controls.children
            ) : (
              <div className={styles.blockSelect} title={`${title} · ${time}`}>
                {label}
              </div>
            )}
          </article>
        );
      })}
      {editing?.overflow}
    </>
  );
  return editing ? (
    <fieldset
      className={styles.dayTrack}
      data-calendar-day={column.day.id}
      data-calendar-track={column.day.id}
      {...editing.fieldset}
    >
      {content}
    </fieldset>
  ) : (
    <div
      className={`${styles.dayTrack} ${styles.readOnly}${shared ? ` ${styles.shared}` : ""}`}
      data-calendar-track={column.day.id}
      style={{ backgroundSize: `100% ${minutePercent(60, duration)}` }}
    >
      {content}
    </div>
  );
}
