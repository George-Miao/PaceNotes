import { Icon } from "@iconify/react";
import triangleAlertIcon from "@iconify-icons/lucide/triangle-alert";
import xIcon from "@iconify-icons/lucide/x";
import { type ReactNode, type RefObject, useMemo } from "react";
import { DayLabel } from "~/components/planner/DayLabel";
import { DayWeather } from "~/components/planner/DayWeather";
import { MarkdownPreview } from "~/components/ui/MarkdownPreview";
import type { GooglePlaceView } from "~/features/google/google";
import { itemTitle } from "~/features/google/item-title";
import type { RouteLeg } from "~/features/routing/route-legs";
import { buildCalendarLayout, type CalendarDayLayout } from "~/features/trip/calendar-layout";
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
import { NoteStack, noteDropTarget } from "./Notes";
import { CalendarTimeline } from "./Timeline";
import { type CalendarGestures, useCalendarGestures } from "./useCalendarGestures";
import { type CalendarMenu, useCalendarMenu } from "./useCalendarMenu";
import { useCalendarViewport } from "./useCalendarViewport";

export type CalendarProps = {
  days: readonly TripDay[];
  orderedItems: readonly TripItem[];
  owners: ReadonlyMap<string, string>;
  daySelectors: ReadonlyMap<string, ReactNode>;
  legsByDay: ReadonlyMap<string, readonly RouteLeg[]>;
  places: ReadonlyMap<string, GooglePlaceView>;
  language: TripLanguage;
  calendarStartHour: CalendarStartHour;
  focusRequest: { dayId: string; serial: number } | null;
  selected: TripItem | null;
  details?: ReactNode;
  onSelect: (item: TripItem, dayId?: string) => void;
  onClearSelection: () => void;
  editing: CalendarEditing | null;
};

export type CalendarEditing = {
  editor: ReactNode;
  creationPanel: ReactNode;
  onChangeItem: (change: ItemChange) => { clamped: boolean };
  onMoveNote: (noteId: string, dayId: string, afterItemId: string | null) => void;
  onChangeLodging: (item: TripItem, lodging: Lodging) => { clamped: boolean };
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

type GridProps = {
  calendar: CalendarProps;
  layout: readonly CalendarDayLayout[];
  scroller: RefObject<HTMLDivElement | null>;
};

export type CalendarControls = Pick<CalendarEditing, "onMoveNote" | "onChangeLodging"> & {
  gestures: CalendarGestures;
  menu: CalendarMenu;
};

export function Calendar(props: CalendarProps) {
  const { days, orderedItems, legsByDay, calendarStartHour, focusRequest, editing } = props;
  const scroller = useCalendarViewport(focusRequest);
  const layout = useMemo(
    () => buildCalendarLayout(days, orderedItems, legsByDay, calendarStartHour),
    [calendarStartHour, days, legsByDay, orderedItems],
  );
  const grid = { calendar: props, layout, scroller };
  return editing ? (
    <EditableCalendar grid={grid} editing={editing} />
  ) : (
    <CalendarGrid {...grid} controls={null} />
  );
}

function CalendarGrid({
  calendar,
  layout,
  scroller,
  controls,
  children,
}: GridProps & { controls: CalendarControls | null; children?: ReactNode }) {
  const { days, owners, daySelectors, language, places, selected, onSelect, onClearSelection } =
    calendar;
  const text = createTripText(language);
  const dayLabels = useMemo(
    () => days.map((day) => formatDay(day.date, language)),
    [days, language],
  );
  const lodgingLayout = useCalendarLodgingLayout(calendar, controls?.gestures);

  return (
    <section
      className={styles.root}
      data-trip-calendar
      data-calendar-editable={controls ? true : undefined}
      aria-label={text("tripCalendar")}
    >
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
            const leading = noteGroups.find((group) => group.anchorItemId === null)?.notes;
            return (
              <header
                key={`header:${day.id}`}
                className={styles.dayHeader}
                data-calendar-day={day.id}
                data-calendar-day-header={day.id}
                {...noteDropTarget(day.id, null, controls?.onMoveNote)}
                style={{ gridColumn: dayIndex + 2, gridRow: 1 }}
              >
                <span className={styles.dayHeading}>
                  <DayLabel date={day.date} index={dayIndex}>
                    {dayLabels[dayIndex]}
                  </DayLabel>
                  <DayWeather date={day.date} />
                  {lodgingLayout.missingDayIds.has(day.id) ? (
                    <small className={styles.missingLodging}>
                      <Icon icon={triangleAlertIcon} aria-hidden="true" />
                      {text("noLodging")}
                    </small>
                  ) : null}
                </span>
                {leading ? (
                  <NoteStack
                    notes={leading}
                    onSelect={onSelect}
                    owners={owners}
                    draggable={!!controls}
                  />
                ) : null}
                {daySelectors.has(day.id) ? (
                  <div className={styles.choices}>{daySelectors.get(day.id)}</div>
                ) : null}
              </header>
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
              {controls?.menu.addTrigger("all-day", day.id, dayLabels[dayIndex] ?? day.date)}
            </div>
          ))}
          <CalendarLodging calendar={calendar} layout={lodgingLayout} controls={controls} />
          <div className={styles.endAllDay} aria-hidden="true" />
          <CalendarTimeline
            calendar={calendar}
            layout={layout}
            dayLabels={dayLabels}
            controls={controls}
          />
          <div className={styles.endTrack} aria-hidden="true" />
        </div>
      </div>
      {!controls && selected ? (
        <section className={styles.details} key={selected.id} data-calendar-details={selected.id}>
          <div className="section-heading">
            <h2>{itemTitle(selected, places, text)}</h2>
            <button
              type="button"
              className="icon-button"
              aria-label={text("closeDialog")}
              onClick={onClearSelection}
            >
              <Icon icon={xIcon} aria-hidden="true" />
            </button>
          </div>
          {calendar.details}
          {selected.details.trim() ? <MarkdownPreview source={selected.details} /> : null}
        </section>
      ) : null}
      {children}
    </section>
  );
}

function EditableCalendar({ grid, editing }: { grid: GridProps; editing: CalendarEditing }) {
  const { calendar, layout, scroller } = grid;
  const { days, orderedItems, calendarStartHour, language, places, onSelect, selected } = calendar;
  const text = createTripText(language);
  const {
    editor,
    creationPanel,
    onChangeItem,
    onMoveNote,
    onChangeLodging,
    onChangeItems,
    onDuplicateItem,
    canReorderItem,
    onReorderItem,
    onDeleteItem,
    onMakeFlexible,
    onAddItem,
  } = editing;
  const gestures = useCalendarGestures({
    scroller,
    days,
    orderedItems,
    layout,
    calendarStartHour,
    selectedId: selected?.id ?? null,
    onClearSelection: calendar.onClearSelection,
    onChangeItem,
    onChangeItems,
    onChangeLodging,
    onCloseMenu: () => menu.close(),
    onLongPressItem: (segment, x, y) => menu.openItem(segment, x, y),
  });
  const { selectionBox, limitMessage, adjustItem } = gestures;
  const menu = useCalendarMenu({
    calendarStartHour,
    creationPanel,
    onAddItem,
    dismissForMenu: gestures.dismissForMenu,
  });

  return (
    <CalendarGrid {...grid} controls={{ gestures, menu, onMoveNote, onChangeLodging }}>
      {editor}
      {selectionBox ? (
        <div
          className={styles.selectionBox}
          data-calendar-selection-box
          style={selectionBox}
          aria-hidden="true"
        />
      ) : null}
      <CalendarDragPreview calendar={calendar} gestures={gestures} />
      <CalendarMenus
        menu={menu.state}
        language={language}
        commands={{
          titleForItem: (item) => itemTitle(item, places, text),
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
    </CalendarGrid>
  );
}
