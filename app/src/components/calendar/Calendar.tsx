import { Icon } from "@iconify/react";
import plusIcon from "@iconify-icons/lucide/plus";
import triangleAlertIcon from "@iconify-icons/lucide/triangle-alert";
import {
  Fragment,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { mapEntry } from "~/components/places/map-hover";
import { DayLabel } from "~/components/planner/DayLabel";
import { iconForItem } from "~/components/planner/item-icon";
import type { GooglePlaceView } from "~/features/google/google";
import { itemTitle } from "~/features/google/item-title";
import type { RouteLeg } from "~/features/routing/route-legs";
import {
  buildCalendarLayout,
  buildCalendarLodgingLayout,
  type CalendarSegment,
  type CalendarStay,
  calendarDayMinutes,
  calendarLastSlot,
  calendarMinuteForTime,
  calendarSnapMinutes,
  rollingTimeForCalendarMinute,
  snapCalendarMinute,
  timeForCalendarMinute,
} from "~/features/trip/calendar-layout";
import { createTripText, formatTravelDuration, useTripText } from "~/features/trip/language";
import type {
  CalendarStartHour,
  Lodging,
  TripDay,
  TripItem,
  TripLanguage,
} from "~/features/trip/model";
import styles from "./Calendar.module.css";
import { CalendarHourLines } from "./CalendarHourLines";
import {
  type CalendarAddType,
  type CalendarMenuState,
  CalendarMenus,
  type CalendarMenuPosition as MenuPosition,
} from "./CalendarMenus";
import { dropNote, NoteStack } from "./CalendarNotes";
import { CalendarTimeGutter, CalendarTrack } from "./CalendarTrack";
import {
  clamp,
  clippedLodgingGuide,
  daysBetween,
  formatDay,
  minutePercent,
} from "./calendar-coordinates";
import type { ItemChange } from "./calendar-item-gestures";
import { useCalendarGestures } from "./useCalendarGestures";

type CalendarTrackGeometry = {
  height: number;
  origin: number;
  devicePixelRatio: number;
};

type MenuInvocationEvent = ReactMouseEvent | ReactKeyboardEvent;

type MenuPoint = { x: number; y: number; focusFirst: boolean };

function menuInvocation(event: MenuInvocationEvent): MenuPoint | null {
  if ("key" in event && event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) {
    return null;
  }
  event.preventDefault();
  event.stopPropagation();
  if ("clientX" in event && (event.button === 2 || event.clientX || event.clientY)) {
    return { x: event.clientX, y: event.clientY, focusFirst: event.button !== 2 };
  }
  const bounds = event.currentTarget.getBoundingClientRect();
  return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2, focusFirst: true };
}

function AddTrigger({
  allDay,
  date,
  calendarStartHour,
  expanded,
  onOpen,
}: {
  allDay: boolean;
  date: string;
  calendarStartHour: CalendarStartHour;
  expanded: boolean;
  onOpen: (minute: number, point: MenuPoint) => void;
}) {
  const text = useTripText();
  const [minute, setMinute] = useState(0);
  const open = (event: MenuInvocationEvent) => {
    const point = menuInvocation(event);
    if (point) onOpen(minute, point);
  };
  const handleKey = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (allDay) return open(event);
    let next = minute;
    switch (event.key) {
      case "ArrowUp":
        next -= calendarSnapMinutes;
        break;
      case "ArrowDown":
        next += calendarSnapMinutes;
        break;
      case "PageUp":
        next -= 60;
        break;
      case "PageDown":
        next += 60;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = calendarLastSlot;
        break;
      default:
        return open(event);
    }
    event.preventDefault();
    setMinute(clamp(next, 0, calendarLastSlot));
    const trigger = event.currentTarget;
    window.requestAnimationFrame(() => {
      if (trigger === document.activeElement) {
        trigger.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    });
  };
  const label = allDay
    ? text("calendarAddLodging", { date })
    : text("calendarAddTimed", {
        date,
        time: rollingTimeForCalendarMinute(minute, calendarStartHour),
      });

  return (
    <button
      type="button"
      className={styles.addTrigger}
      style={allDay ? undefined : { top: minutePercent(minute) }}
      aria-haspopup="menu"
      aria-expanded={expanded}
      aria-keyshortcuts={
        allDay ? "Shift+F10" : "Shift+F10 ArrowUp ArrowDown PageUp PageDown Home End"
      }
      onClick={open}
      onContextMenu={open}
      onKeyDown={handleKey}
    >
      <Icon icon={plusIcon} aria-hidden="true" />
      {label}
    </button>
  );
}

function deviceAlignedMinutePosition(
  minute: number,
  geometry: CalendarTrackGeometry | null,
): string {
  if (!geometry) return minutePercent(minute);
  const rawPosition = geometry.origin + (geometry.height * minute) / calendarDayMinutes;
  const alignedPosition =
    Math.round(rawPosition * geometry.devicePixelRatio) / geometry.devicePixelRatio -
    geometry.origin;
  return `${alignedPosition}px`;
}

export function Calendar({
  days,
  orderedItems,
  optionNames,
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
}: {
  days: readonly TripDay[];
  orderedItems: readonly TripItem[];
  optionNames: ReadonlyMap<string, string>;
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
}) {
  const text = createTripText(language);
  const [calendarMenu, setCalendarMenu] = useState<CalendarMenuState | null>(null);
  const closeCalendarMenu = useCallback(() => setCalendarMenu(null), []);
  const [creationPosition, setCreationPosition] = useState<MenuPosition | null>(null);
  const [trackGeometry, setTrackGeometry] = useState<CalendarTrackGeometry | null>(null);
  const updateTrackGeometry = useCallback(
    (height: number, origin: number, devicePixelRatio: number) => {
      setTrackGeometry((current) =>
        current?.height === height &&
        current.origin === origin &&
        current.devicePixelRatio === devicePixelRatio
          ? current
          : { height, origin, devicePixelRatio },
      );
    },
    [],
  );
  const dayLabels = useMemo(
    () => days.map((day) => formatDay(day.date, language)),
    [days, language],
  );
  const layout = useMemo(
    () => buildCalendarLayout(days, orderedItems, legsByDay, calendarStartHour),
    [calendarStartHour, days, legsByDay, orderedItems],
  );
  const {
    scroller,
    gesture,
    preview,
    groupPreviews,
    selectedIds,
    selectionBox,
    limitMessage,
    dragPointer,
    lodgingPreview,
    lodgingPointer,
    stayPreview,
    timeGuide,
    beginItemGesture,
    beginItemInteraction,
    beginSelection,
    startLodging,
    startStay,
    adjustItem,
    handleItemKey,
    updateTimeGuide,
    clearTimeGuide,
    dismissForMenu,
    consumeSuppressedClick,
    selectItem,
    toggleItem,
  } = useCalendarGestures({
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
    onCloseMenu: closeCalendarMenu,
    onLongPressItem: (segment, x, y) => openItemActions(segment, x, y),
  });
  const activePreviews = useMemo(
    () => (groupPreviews.length > 0 ? groupPreviews : preview ? [preview] : []),
    [groupPreviews, preview],
  );
  const previewById = useMemo(
    () => new Map(activePreviews.map((candidate) => [candidate.itemId, candidate])),
    [activePreviews],
  );
  const resize =
    gesture?.type === "item" && gesture.edge !== "move" && preview
      ? {
          itemId: preview.itemId,
          duration: formatTravelDuration(preview.durationMinutes, language),
        }
      : null;
  const effectiveItems = useMemo(
    () =>
      activePreviews.length > 0
        ? orderedItems.map((item) => {
            const itemPreview = previewById.get(item.id);
            return itemPreview
              ? {
                  ...item,
                  dayId: itemPreview.dayId,
                  startTime: itemPreview.startTime,
                  durationMinutes: itemPreview.durationMinutes,
                }
              : item;
          })
        : orderedItems,
    [activePreviews, orderedItems, previewById],
  );
  const previewSegmentsByDay = useMemo(() => {
    const previewIds = new Set(activePreviews.map((candidate) => candidate.itemId));
    return new Map(
      (activePreviews.length > 0
        ? buildCalendarLayout(days, effectiveItems, legsByDay, calendarStartHour)
        : []
      ).map((column) => [
        column.day.id,
        column.segments.filter((segment) => previewIds.has(segment.item.id)),
      ]),
    );
  }, [activePreviews, calendarStartHour, days, effectiveItems, legsByDay]);

  useEffect(() => {
    if (!creationPanel) setCreationPosition(null);
  }, [creationPanel]);

  const menuPosition = (x: number, y: number): MenuPosition => {
    const width = Math.min(272, window.innerWidth - 8);
    return {
      left: clamp(x, 4, window.innerWidth - width - 4),
      top: clamp(y, 4, window.innerHeight - 360),
    };
  };
  const creationPopoverPosition = ({ left, top }: MenuPosition): MenuPosition => {
    const width = Math.min(384, window.innerWidth - 8);
    const height = Math.min(480, window.innerHeight - 8);
    return {
      left: clamp(left, 4, window.innerWidth - width - 4),
      top: clamp(top, 4, window.innerHeight - height - 4),
    };
  };

  const openItemActions = (segment: CalendarSegment, x: number, y: number, focusFirst = false) => {
    dismissForMenu();
    setCreationPosition(null);
    setCalendarMenu({ type: "item", segment, position: menuPosition(x, y), focusFirst });
  };
  const itemControls = (
    segment: CalendarSegment,
    title: string,
    content: ReactNode,
    notes: readonly TripItem[] | undefined,
  ) => {
    const open = (event: MenuInvocationEvent) => {
      const point = menuInvocation(event);
      if (point) openItemActions(segment, point.x, point.y, point.focusFirst);
    };
    const selected = selectedIds.has(segment.item.id);
    return {
      selected,
      dragging:
        gesture?.type === "item" &&
        gesture.active &&
        gesture.members.some((member) => member.item.id === segment.item.id),
      handlers: {
        onContextMenu: open,
        onKeyDown: open,
        onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
          const control = event.target instanceof Element ? event.target.closest("button") : null;
          const primary = event.currentTarget.querySelector(`.${styles.blockSelect}`);
          if (control && control !== primary) return;
          beginItemInteraction(event, segment);
        },
      },
      children: (
        <>
          {!segment.continuesBefore ? (
            <button
              type="button"
              className={styles.resizeStart}
              aria-label={text("changeStart", { title })}
              onPointerDown={(event) => {
                event.stopPropagation();
                beginItemGesture(event, segment, "start");
              }}
            />
          ) : null}
          <button
            type="button"
            className={styles.blockSelect}
            aria-pressed={selected}
            aria-label={title}
            onClick={(event) => {
              if (consumeSuppressedClick()) return;
              if (calendarMenu?.type === "item" && calendarMenu.segment.item.id === segment.item.id)
                return;
              if (event.ctrlKey || event.metaKey) {
                toggleItem(segment.item.id);
                return;
              }
              selectItem(segment.item.id);
              onSelect(segment.item, segment.dayId);
            }}
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => dropNote(event, segment.dayId, segment.item.id, onMoveNote)}
            onKeyDown={(event) => handleItemKey(event, segment)}
          >
            {content}
          </button>
          {!segment.continuesAfter ? (
            <button
              type="button"
              className={styles.resizeEnd}
              aria-label={text("changeEnd", { title })}
              onPointerDown={(event) => {
                event.stopPropagation();
                beginItemGesture(event, segment, "end");
              }}
            />
          ) : null}
          {notes ? <NoteStack notes={notes} onSelect={onSelect} optionNames={optionNames} /> : null}
        </>
      ),
    };
  };
  const lodgingMenuHandlers = (item: TripItem) => {
    const open = (event: MenuInvocationEvent) => {
      const point = menuInvocation(event);
      if (!point) return;
      dismissForMenu();
      setCreationPosition(null);
      setCalendarMenu({
        type: "lodging",
        item,
        position: menuPosition(point.x, point.y),
        focusFirst: point.focusFirst,
      });
    };
    return { onContextMenu: open, onKeyDown: open };
  };
  const renderStay = (stay: CalendarStay, leaveLabel: string, content: ReactNode) => {
    const menuHandlers = lodgingMenuHandlers(stay.item);
    return (
      <>
        <button
          type="button"
          className={styles.staySelect}
          {...menuHandlers}
          onClick={() => {
            selectItem(stay.item.id);
            onSelect(stay.item, stay.dayId);
          }}
        >
          {content}
        </button>
        <button
          type="button"
          className={styles.stayHandle}
          aria-label={leaveLabel}
          onContextMenu={menuHandlers.onContextMenu}
          onPointerDown={(event) => startStay(event, stay)}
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
            onChangeLodging(stay.item, {
              ...lodging,
              leaveTimes: {
                ...lodging.leaveTimes,
                [stay.dayId]: timeForCalendarMinute(nextMinute, calendarStartHour),
              },
            });
          }}
        />
      </>
    );
  };
  const openAddActions = (
    type: "all-day" | "empty",
    dayId: string,
    minute: number,
    { x, y, focusFirst }: MenuPoint,
  ) => {
    setCreationPosition(null);
    const position = menuPosition(x, y);
    setCalendarMenu(
      type === "empty"
        ? {
            type,
            dayId,
            startTime: timeForCalendarMinute(minute, calendarStartHour),
            position,
            focusFirst,
          }
        : { type, dayId, position, focusFirst },
    );
  };

  const addItem = (
    type: CalendarAddType,
    dayId: string,
    startTime: string | null,
    position: MenuPosition,
  ) => {
    if (type === "transport") setCreationPosition(null);
    else setCreationPosition(creationPopoverPosition(position));
    onAddItem(type, dayId, startTime, position);
  };

  const lodgingGuide = lodgingPointer ? clippedLodgingGuide(lodgingPointer) : null;
  const activeLodgingPreview =
    gesture?.type === "lodging" && gesture.active ? lodgingPreview : null;
  const activeLodgingResize =
    gesture?.type === "lodging" && gesture.edge !== "move" ? activeLodgingPreview : null;
  const lodgingLayout = useMemo(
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
  const lodgingTarget =
    gesture?.type === "lodging" && gesture.active && gesture.edge === "move" && activeLodgingPreview
      ? (lodgingLayout.bars.find((bar) => bar.item.id === activeLodgingPreview.item.id) ?? null)
      : null;
  const itemDragStartTime =
    preview?.startTime ?? (gesture?.type === "item" ? gesture.item.startTime : null) ?? "08:00";
  const itemDragStartMinute = calendarMinuteForTime(itemDragStartTime, calendarStartHour);
  const lodgingTargetDayCount = lodgingTarget
    ? daysBetween(lodgingTarget.lodging.startDate, lodgingTarget.lodging.endDate) + 1
    : 0;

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
          {days.map((day, dayIndex) => {
            const leading =
              layout
                .find((column) => column.day.id === day.id)
                ?.noteGroups.find((group) => group.anchorItemId === null)?.notes ?? [];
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
                  <NoteStack notes={leading} onSelect={onSelect} optionNames={optionNames} />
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
              <AddTrigger
                allDay
                date={dayLabels[dayIndex] ?? day.date}
                calendarStartHour={calendarStartHour}
                expanded={calendarMenu?.type === "all-day" && calendarMenu.dayId === day.id}
                onOpen={(minute, point) => openAddActions("all-day", day.id, minute, point)}
              />
            </div>
          ))}
          {lodgingLayout.bars.map((bar) => {
            const lodging = bar.lodging;
            const firstDay = days[bar.startIndex];
            const lastDay = days[bar.endIndex];
            if (!firstDay || !lastDay) return null;
            const starts = lodging.startDate === firstDay.date;
            const ends = lodging.endDate === lastDay.date;
            const resizing = activeLodgingResize?.item.id === bar.item.id;
            const dayCount = daysBetween(lodging.startDate, lodging.endDate) + 1;
            return (
              <div
                className={`${styles.lodging}${starts ? ` ${styles.checkIn}` : ""}${ends ? ` ${styles.checkOut}` : ""}${resizing ? ` ${styles.lodgingResizing}` : ""}${gesture?.type === "lodging" && gesture.active && gesture.edge === "move" && gesture.item.id === bar.item.id ? ` ${styles.lodgingOrigin}` : ""}`}
                {...mapEntry(bar.item)}
                data-calendar-lodging-id={bar.item.id}
                data-calendar-lodging-preview={resizing ? "true" : undefined}
                data-calendar-lodging-lane={bar.lane}
                data-start-date={lodging.startDate}
                data-end-date={lodging.endDate}
                key={bar.key}
                onPointerDown={(event) => startLodging(event, bar.item, "move")}
                style={
                  {
                    "--calendar-lodging-offset": `${bar.lane * 2}em`,
                    gridColumn: `${bar.startIndex + 2} / ${bar.endIndex + 3}`,
                    gridRow: 2,
                  } as React.CSSProperties
                }
              >
                {starts ? (
                  <button
                    type="button"
                    className={`${styles.dateHandle} ${styles.dateHandleStart}`}
                    aria-label={text("changeCheckIn", {
                      title: itemTitle(bar.item, places),
                    })}
                    {...lodgingMenuHandlers(bar.item)}
                    onPointerDown={(event) => startLodging(event, bar.item, "start")}
                  />
                ) : null}
                <button
                  type="button"
                  {...lodgingMenuHandlers(bar.item)}
                  onClick={() => {
                    if (consumeSuppressedClick()) return;
                    selectItem(bar.item.id);
                    onSelect(bar.item);
                  }}
                >
                  <Icon icon={iconForItem(bar.item)} />
                  <span className={styles.lodgingTitle}>
                    {itemTitle(bar.item, places)}
                    {optionNames.has(bar.item.id) ? ` · ${optionNames.get(bar.item.id)}` : null}
                  </span>
                  {resizing ? (
                    <small className={styles.lodgingDuration}>
                      {dayCount} {text(dayCount === 1 ? "day" : "days")}
                    </small>
                  ) : null}
                </button>
                {ends ? (
                  <button
                    type="button"
                    className={`${styles.dateHandle} ${styles.dateHandleEnd}`}
                    aria-label={text("changeCheckOut", {
                      title: itemTitle(bar.item, places),
                    })}
                    {...lodgingMenuHandlers(bar.item)}
                    onPointerDown={(event) => startLodging(event, bar.item, "end")}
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
                <span>{itemTitle(lodgingTarget.item, places)}</span>
                <small>
                  {lodgingTargetDayCount} {text(lodgingTargetDayCount === 1 ? "day" : "days")}
                </small>
              </span>
            </div>
          ) : null}
          <div className={styles.endAllDay} aria-hidden="true" />
          <CalendarTimeGutter
            calendarStartHour={calendarStartHour}
            hoverMinute={gesture ? undefined : timeGuide?.minute}
          />
          <CalendarHourLines onGeometryChange={updateTrackGeometry} />
          {timeGuide && !gesture ? (
            <div className={styles.timeGuideLayer}>
              <div
                className={styles.timeGuide}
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
              optionNames={optionNames}
              editing={{
                fieldset: {
                  "aria-label": dayLabels[dayIndex],
                  style: { gridColumn: dayIndex + 2, gridRow: 3 },
                  onPointerDown: beginSelection,
                  onPointerMove: (event) => updateTimeGuide(event, column.day.id),
                  onPointerLeave: () => clearTimeGuide(column.day.id),
                  onContextMenu: (event) => {
                    if (
                      event.target instanceof Element &&
                      event.target.closest("[data-calendar-item-id]")
                    )
                      return;
                    event.preventDefault();
                    const bounds = event.currentTarget.getBoundingClientRect();
                    const minute = clamp(
                      snapCalendarMinute(
                        ((event.clientY - bounds.top) / bounds.height) * calendarDayMinutes,
                      ),
                      0,
                      calendarLastSlot,
                    );
                    openAddActions("empty", column.day.id, minute, {
                      x: event.clientX,
                      y: event.clientY,
                      focusFirst: event.button !== 2,
                    });
                  },
                },
                addTrigger: (
                  <AddTrigger
                    allDay={false}
                    date={dayLabels[dayIndex] ?? column.day.date}
                    calendarStartHour={calendarStartHour}
                    expanded={
                      calendarMenu?.type === "empty" && calendarMenu.dayId === column.day.id
                    }
                    onOpen={(minute, point) =>
                      openAddActions("empty", column.day.id, minute, point)
                    }
                  />
                ),
                stayPreview,
                stayPosition: (minute) => deviceAlignedMinutePosition(minute, trackGeometry),
                renderStay,
                previews: previewSegmentsByDay.get(column.day.id),
                resize,
                itemControls,
                overflow: column.overflow.length ? (
                  <div className={styles.overflow}>
                    {column.overflow.map((item) => (
                      <button
                        type="button"
                        key={item.id}
                        {...mapEntry(item)}
                        onClick={() => {
                          selectItem(item.id);
                          onSelect(item, column.day.id);
                        }}
                      >
                        {itemTitle(item, places)}
                        {optionNames.has(item.id) ? ` · ${optionNames.get(item.id)}` : null}
                      </button>
                    ))}
                  </div>
                ) : null,
              }}
            />
          ))}
          <div className={styles.endTrack} aria-hidden="true" />
        </div>
      </div>
      {editor ? <div className={styles.editor}>{editor}</div> : null}
      {selectionBox ? (
        <div
          className={styles.selectionBox}
          data-calendar-selection-box
          style={selectionBox}
          aria-hidden="true"
        />
      ) : null}
      {gesture?.type === "item" && gesture.active && gesture.edge === "move" && dragPointer ? (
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
            <span>{itemTitle(gesture.item, places)}</span>
          </strong>
          <time>
            {rollingTimeForCalendarMinute(itemDragStartMinute, calendarStartHour)} -{" "}
            {rollingTimeForCalendarMinute(
              itemDragStartMinute +
                ((preview?.durationMinutes ??
                  (gesture.type === "item" ? gesture.item.durationMinutes : 60)) ||
                  60),
              calendarStartHour,
            )}
          </time>
        </div>
      ) : null}
      {gesture?.type === "lodging" &&
      gesture.active &&
      gesture.edge === "move" &&
      lodgingPointer ? (
        <div
          className={styles.lodgingDragProxy}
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
          <span>{itemTitle(gesture.item, places)}</span>
        </div>
      ) : null}
      {gesture?.type === "lodging" && gesture.edge !== "move" && lodgingGuide ? (
        <div
          className={styles.lodgingResizeGuide}
          data-calendar-lodging-resize-guide
          style={lodgingGuide}
          aria-hidden="true"
        />
      ) : null}
      <CalendarMenus
        menu={calendarMenu}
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
          add: (type, dayId, startTime, position) => addItem(type, dayId, startTime, position),
          close: closeCalendarMenu,
        }}
      />
      {creationPanel
        ? createPortal(
            <div
              className={styles.creationPopover}
              style={
                creationPosition ??
                creationPopoverPosition({
                  left: window.innerWidth / 2 - 192,
                  top: window.innerHeight / 3,
                })
              }
            >
              {creationPanel}
            </div>,
            document.body,
          )
        : null}
      {limitMessage ? (
        <p className={styles.message} role="status">
          {text(limitMessage)}
        </p>
      ) : null}
    </section>
  );
}
