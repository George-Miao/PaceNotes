import { Icon } from "@iconify/react";
import plusIcon from "@iconify-icons/lucide/plus";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  type CalendarSegment,
  calendarDayMinutes,
  calendarLastSlot,
  calendarSnapMinutes,
  rollingTimeForCalendarMinute,
  snapCalendarMinute,
  timeForCalendarMinute,
} from "~/features/trip/calendar-layout";
import { useTripText } from "~/features/trip/language";
import type { CalendarStartHour, TripItem } from "~/features/trip/model";
import { clamp, minutePercent } from "./calendar-coordinates";
import type { CalendarEditing } from "./Grid";
import type {
  CalendarAddType,
  CalendarMenuState,
  CalendarMenuPosition as MenuPosition,
} from "./Menus";
import styles from "./Menus.module.css";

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

export type CalendarMenu = {
  state: CalendarMenuState | null;
  close: () => void;
  openItem: (segment: CalendarSegment, x: number, y: number, focusFirst?: boolean) => void;
  itemMenuHandler: (segment: CalendarSegment) => (event: MenuInvocationEvent) => void;
  lodgingMenuHandlers: (item: TripItem) => {
    onContextMenu: (event: MenuInvocationEvent) => void;
    onKeyDown: (event: MenuInvocationEvent) => void;
  };
  openEmpty: (event: ReactMouseEvent<HTMLFieldSetElement>, dayId: string) => void;
  addTrigger: (type: "all-day" | "empty", dayId: string, date: string) => ReactNode;
  addItem: CalendarEditing["onAddItem"];
  creationPopover: ReactNode;
};

export function useCalendarMenu({
  calendarStartHour,
  creationPanel,
  onAddItem,
  dismissForMenu,
}: Pick<CalendarEditing, "creationPanel" | "onAddItem"> & {
  calendarStartHour: CalendarStartHour;
  dismissForMenu: () => void;
}): CalendarMenu {
  const [calendarMenu, setCalendarMenu] = useState<CalendarMenuState | null>(null);
  const closeCalendarMenu = useCallback(() => setCalendarMenu(null), []);
  const [creationPosition, setCreationPosition] = useState<MenuPosition | null>(null);

  useEffect(() => {
    if (!creationPanel) setCreationPosition(null);
  }, [creationPanel]);

  const openItemActions = (segment: CalendarSegment, x: number, y: number, focusFirst = false) => {
    dismissForMenu();
    setCreationPosition(null);
    setCalendarMenu({ type: "item", segment, position: menuPosition(x, y), focusFirst });
  };

  const itemMenuHandler = (segment: CalendarSegment) => (event: MenuInvocationEvent) => {
    const point = menuInvocation(event);
    if (point) openItemActions(segment, point.x, point.y, point.focusFirst);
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

  const openEmpty = (event: ReactMouseEvent<HTMLFieldSetElement>, dayId: string) => {
    if (event.target instanceof Element && event.target.closest("[data-calendar-item-id]")) return;
    event.preventDefault();
    const bounds = event.currentTarget.getBoundingClientRect();
    const minute = clamp(
      snapCalendarMinute(((event.clientY - bounds.top) / bounds.height) * calendarDayMinutes),
      0,
      calendarLastSlot,
    );
    openAddActions("empty", dayId, minute, {
      x: event.clientX,
      y: event.clientY,
      focusFirst: event.button !== 2,
    });
  };

  const addTrigger = (type: "all-day" | "empty", dayId: string, date: string) => (
    <AddTrigger
      allDay={type === "all-day"}
      date={date}
      calendarStartHour={calendarStartHour}
      expanded={calendarMenu?.type === type && calendarMenu.dayId === dayId}
      onOpen={(minute, point) => openAddActions(type, dayId, minute, point)}
    />
  );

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

  const creationPopover = creationPanel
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
    : null;

  return {
    state: calendarMenu,
    close: closeCalendarMenu,
    openItem: openItemActions,
    itemMenuHandler,
    lodgingMenuHandlers,
    openEmpty,
    addTrigger,
    addItem,
    creationPopover,
  };
}
