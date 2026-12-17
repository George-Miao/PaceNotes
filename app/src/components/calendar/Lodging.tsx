import { Icon } from "@iconify/react";
import { useMemo } from "react";
import { mapEntry } from "~/components/places/map-hover";
import { iconForItem } from "~/components/planner/item-icon";
import { itemTitle } from "~/features/google/item-title";
import {
  buildCalendarLodgingLayout,
  type CalendarLodgingLayout,
} from "~/features/trip/calendar-layout";
import { createTripText } from "~/features/trip/language";
import { daysBetween } from "./calendar-coordinates";
import type { CalendarControls, CalendarProps } from "./Grid";
import styles from "./Lodging.module.css";
import type { CalendarGestures } from "./useCalendarGestures";

export function useCalendarLodgingLayout(
  { days, orderedItems }: Pick<CalendarProps, "days" | "orderedItems">,
  gestures?: CalendarGestures,
) {
  const activeLodgingPreview =
    gestures?.gesture?.type === "lodging" && gestures.gesture.active
      ? gestures.lodgingPreview
      : null;
  return useMemo(
    () =>
      buildCalendarLodgingLayout(
        days,
        orderedItems,
        activeLodgingPreview
          ? {
              itemId: activeLodgingPreview.item.id,
              lodging: activeLodgingPreview,
            }
          : undefined,
      ),
    [activeLodgingPreview, days, orderedItems],
  );
}

export function CalendarLodging({
  calendar: { days, language, places, onSelect },
  layout: lodgingLayout,
  controls,
}: {
  calendar: Pick<CalendarProps, "days" | "language" | "places" | "onSelect">;
  layout: CalendarLodgingLayout;
  controls: CalendarControls | null;
}) {
  const text = createTripText(language);
  const gestures = controls?.gestures;
  const gesture = gestures?.gesture;
  const lodgingPreview = gestures?.lodgingPreview;
  const active = gesture?.type === "lodging" && gesture.active ? gesture : null;
  const movingId = active?.edge === "move" ? active.item.id : undefined;
  const resizingId = active && active.edge !== "move" ? lodgingPreview?.item.id : undefined;
  const lodgingTarget =
    active?.edge === "move" && lodgingPreview
      ? (lodgingLayout.bars.find((bar) => bar.item.id === lodgingPreview.item.id) ?? null)
      : null;
  const lodgingTargetDayCount = lodgingTarget
    ? daysBetween(lodgingTarget.lodging.startDate, lodgingTarget.lodging.endDate) + 1
    : 0;

  return (
    <>
      {lodgingLayout.bars.map((bar) => {
        const lodging = bar.lodging;
        const firstDay = days[bar.startIndex];
        const lastDay = days[bar.endIndex];
        if (!firstDay || !lastDay) return null;
        const starts = lodging.startDate === firstDay.date;
        const ends = lodging.endDate === lastDay.date;
        const resizing = resizingId === bar.item.id;
        const moving = movingId === bar.item.id;
        const dayCount = resizing ? daysBetween(lodging.startDate, lodging.endDate) + 1 : 0;
        const menuHandlers = controls?.menu.lodgingMenuHandlers(bar.item);
        return (
          <div
            className={`${styles.lodging}${starts ? ` ${styles.checkIn}` : ""}${ends ? ` ${styles.checkOut}` : ""}${resizing ? ` ${styles.lodgingResizing}` : ""}${moving ? ` ${styles.lodgingOrigin}` : ""}`}
            {...mapEntry(bar.item)}
            data-calendar-lodging-id={bar.item.id}
            data-calendar-lodging-preview={resizing ? "true" : undefined}
            data-calendar-lodging-lane={bar.lane}
            data-start-date={lodging.startDate}
            data-end-date={lodging.endDate}
            key={bar.key}
            onPointerDown={
              gestures ? (event) => gestures.startLodging(event, bar.item, "move") : undefined
            }
            style={
              {
                "--calendar-lodging-offset": `${bar.lane * 2}em`,
                gridColumn: `${bar.startIndex + 2} / ${bar.endIndex + 3}`,
                gridRow: 2,
              } as React.CSSProperties
            }
          >
            {gestures && starts ? (
              <button
                type="button"
                className={`${styles.dateHandle} ${styles.dateHandleStart}`}
                aria-label={text("changeCheckIn", {
                  title: itemTitle(bar.item, places, text),
                })}
                {...menuHandlers}
                onPointerDown={(event) => gestures.startLodging(event, bar.item, "start")}
              />
            ) : null}
            <button
              type="button"
              {...menuHandlers}
              onClick={() => {
                if (gestures?.consumeSuppressedClick()) return;
                gestures?.selectItem(bar.item.id);
                onSelect(bar.item);
              }}
            >
              <Icon icon={iconForItem(bar.item)} />
              <span className={styles.lodgingTitle}>{itemTitle(bar.item, places, text)}</span>
              {resizing ? (
                <small className={styles.lodgingDuration}>
                  {dayCount} {text(dayCount === 1 ? "day" : "days")}
                </small>
              ) : null}
            </button>
            {gestures && ends ? (
              <button
                type="button"
                className={`${styles.dateHandle} ${styles.dateHandleEnd}`}
                aria-label={text("changeCheckOut", {
                  title: itemTitle(bar.item, places, text),
                })}
                {...menuHandlers}
                onPointerDown={(event) => gestures.startLodging(event, bar.item, "end")}
              />
            ) : null}
          </div>
        );
      })}
      {lodgingTarget ? (
        <div
          className={styles.lodgingTarget}
          data-calendar-lodging-preview
          data-calendar-lodging-lane={lodgingTarget.lane}
          data-start-date={lodgingTarget.lodging.startDate}
          data-end-date={lodgingTarget.lodging.endDate}
          style={
            {
              "--calendar-lodging-offset": `${lodgingTarget.lane * 2}em`,
              gridColumn: `${lodgingTarget.startIndex + 2} / ${lodgingTarget.endIndex + 3}`,
              gridRow: 2,
            } as React.CSSProperties
          }
          aria-hidden="true"
        >
          <span className={styles.lodgingTargetContent}>
            <Icon icon={iconForItem(lodgingTarget.item)} />
            <span>{itemTitle(lodgingTarget.item, places, text)}</span>
            <small>
              {lodgingTargetDayCount} {text(lodgingTargetDayCount === 1 ? "day" : "days")}
            </small>
          </span>
        </div>
      ) : null}
    </>
  );
}
