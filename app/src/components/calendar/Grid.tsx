import { Icon } from "@iconify/react";
import triangleAlertIcon from "@iconify-icons/lucide/triangle-alert";
import { Fragment, type ReactNode, useMemo } from "react";
import { DayLabel } from "~/components/planner/DayLabel";
import type { GooglePlaceView } from "~/features/google/google";
import { itemTitle } from "~/features/google/item-title";
import type { RouteLeg } from "~/features/routing/route-legs";
import { buildCalendarLayout } from "~/features/trip/calendar-layout";
import { createTripText } from "~/features/trip/language";
import type {
  CalendarStartHour,
  Lodging,
  TripDay,
  TripItem,
  TripLanguage,
} from "~/features/trip/model";
import { formatDay } from "./calendar-coordinates";
import type { ItemChange } from "./calendar-item-gestures";
import { CalendarDragPreview } from "./DragPreview";
import styles from "./Grid.module.css";
import { CalendarLodging, useCalendarLodgingLayout } from "./Lodging";
import {
  type CalendarAddType,
  CalendarMenus,
  type CalendarMenuPosition as MenuPosition,
} from "./Menus";
import { dropNote, NoteStack } from "./Notes";
import { CalendarTimeline } from "./Timeline";
import { useCalendarGestures } from "./useCalendarGestures";
import { useCalendarMenu } from "./useCalendarMenu";

export type CalendarProps = {
  days: readonly TripDay[];
  orderedItems: readonly TripItem[];
  owners: ReadonlyMap<string, string>;
  daySelectors: ReadonlyMap<string, ReactNode>;
  legsByDay: ReadonlyMap<string, readonly RouteLeg[]>;
  places: ReadonlyMap<string, GooglePlaceView>;
  language: TripLanguage;
  calendarStartHour: CalendarStartHour;
  editor: ReactNode;
  creationPanel: ReactNode;
  focusRequest: { dayId: string; serial: number } | null;
  selectedId: string | null;
  onSelect: (item: TripItem, dayId?: string) => void;
  onChangeItem: (change: ItemChange) => { clamped: boolean };
  onMoveNote: (noteId: string, dayId: string, afterItemId: string | null) => void;
  onChangeLodging: (item: TripItem, lodging: Lodging) => { clamped: boolean };
  onClearSelection: () => void;
  onChangeItems: (changes: readonly ItemChange[]) => { clamped: boolean };
  canReorderItem: (item: TripItem, delta: -1 | 1) => boolean;
  onReorderItem: (item: TripItem, delta: -1 | 1) => void;
  onDuplicateItem: (item: TripItem) => void;
  onDeleteItem: (item: TripItem) => void;
  onMakeFlexible: (item: TripItem) => void;
  onAddItem: (
    type: CalendarAddType,
    dayId: string,
    startTime: string | null,
    position: MenuPosition,
  ) => void;
};

export function Calendar(props: CalendarProps) {
  const {
    days,
    orderedItems,
    owners,
    daySelectors,
    legsByDay,
    places,
    language,
    selectedId,
    calendarStartHour,
    editor,
    creationPanel,
    focusRequest,
    onSelect,
    onChangeItem,
    onMoveNote,
    onClearSelection,
    onChangeLodging,
    onChangeItems,
    onDuplicateItem,
    canReorderItem,
    onReorderItem,
    onDeleteItem,
    onMakeFlexible,
    onAddItem,
  } = props;
  const text = createTripText(language);
  const dayLabels = useMemo(
    () => days.map((day) => formatDay(day.date, language)),
    [days, language],
  );
  const layout = useMemo(
    () => buildCalendarLayout(days, orderedItems, legsByDay, calendarStartHour),
    [calendarStartHour, days, legsByDay, orderedItems],
  );
  const gestures = useCalendarGestures({
    focusRequest,
    days,
    orderedItems,
    layout,
    calendarStartHour,
    selectedId,
    onClearSelection,
    onChangeItem,
    onChangeItems,
    onChangeLodging,
    onCloseMenu: () => menu.close(),
    onLongPressItem: (segment, x, y) => menu.openItem(segment, x, y),
  });
  const { scroller, selectionBox, limitMessage, adjustItem } = gestures;
  const menu = useCalendarMenu({
    calendarStartHour,
    creationPanel,
    onAddItem,
    dismissForMenu: gestures.dismissForMenu,
  });
  const lodgingLayout = useCalendarLodgingLayout(props, gestures);

  return (
    <section className={styles.root} data-trip-calendar aria-label={text("tripCalendar")}>
      <div className={styles.scroller} ref={scroller}>
        <div
          className={`${styles.calendar}${daySelectors.size ? ` ${styles.hasChoices}` : ""}`}
          style={
            {
              "--calendar-day-count": days.length,
              "--calendar-lodging-height": `${0.75 + lodgingLayout.laneCount * 2}em`,
            } as React.CSSProperties
          }
        >
          <div className={styles.corner} aria-hidden="true" />
          {layout.map(({ day, noteGroups }, dayIndex) => {
            const leading = noteGroups.find((group) => group.anchorItemId === null)?.notes ?? [];
            return (
              <Fragment key={`header:${day.id}`}>
                {/* biome-ignore lint/a11y/noStaticElementInteractions: This header accepts note drops but has no click action. */}
                <header
                  className={styles.dayHeader}
                  data-calendar-day={day.id}
                  data-calendar-day-header={day.id}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => dropNote(event, day.id, null, onMoveNote)}
                  style={{ gridColumn: dayIndex + 2, gridRow: 1 }}
                >
                  <span className={styles.dayHeading}>
                    <DayLabel date={day.date} index={dayIndex}>
                      {dayLabels[dayIndex]}
                    </DayLabel>
                    {lodgingLayout.missingDayIds.has(day.id) ? (
                      <small className={styles.missingLodging}>
                        <Icon icon={triangleAlertIcon} aria-hidden="true" />
                        {text("noLodging")}
                      </small>
                    ) : null}
                  </span>
                  <NoteStack notes={leading} onSelect={onSelect} owners={owners} />
                  {daySelectors.has(day.id) ? (
                    <div className={styles.choices}>{daySelectors.get(day.id)}</div>
                  ) : null}
                </header>
              </Fragment>
            );
          })}
          <div className={styles.endHeader} aria-hidden="true" />
          <div className={styles.allDayLabel}>{text("allDay")}</div>
          {days.map((day, dayIndex) => (
            <div
              className={styles.allDayCell}
              data-calendar-all-day={day.id}
              key={`all-day:${day.id}`}
              style={{ gridColumn: dayIndex + 2, gridRow: 2 }}
            >
              {menu.addTrigger("all-day", day.id, dayLabels[dayIndex] ?? day.date)}
            </div>
          ))}
          <CalendarLodging
            calendar={props}
            layout={lodgingLayout}
            gestures={gestures}
            menu={menu}
          />
          <div className={styles.endAllDay} aria-hidden="true" />
          <CalendarTimeline
            calendar={props}
            layout={layout}
            dayLabels={dayLabels}
            gestures={gestures}
            menu={menu}
          />
          <div className={styles.endTrack} aria-hidden="true" />
        </div>
      </div>
      {editor}
      {selectionBox ? (
        <div
          className={styles.selectionBox}
          data-calendar-selection-box
          style={selectionBox}
          aria-hidden="true"
        />
      ) : null}
      <CalendarDragPreview calendar={props} gestures={gestures} />
      <CalendarMenus
        menu={menu.state}
        language={language}
        commands={{
          titleForItem: (item) => itemTitle(item, places),
          canReorderItem,
          item: (segment, action) => {
            if (action === "duplicate") onDuplicateItem(segment.item);
            else if (action === "flexible") onMakeFlexible(segment.item);
            else if (action === "edit") onSelect(segment.item);
            else if (action === "delete") onDeleteItem(segment.item);
            else if (action === "move-up") onReorderItem(segment.item, -1);
            else if (action === "move-down") onReorderItem(segment.item, 1);
            else adjustItem(segment, action);
          },
          lodging: (item, action) => {
            if (action === "duplicate") onDuplicateItem(item);
            else if (action === "edit") onSelect(item);
            else onDeleteItem(item);
          },
          add: menu.addItem,
          close: menu.close,
        }}
      />
      {menu.creationPopover}
      {limitMessage ? (
        <p className={styles.message} role="status">
          {text(limitMessage)}
        </p>
      ) : null}
    </section>
  );
}
