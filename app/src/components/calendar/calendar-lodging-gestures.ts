import type { PointerEvent as ReactPointerEvent } from "react";
import {
  calendarDayMinutes,
  calendarLastSlot,
  snapCalendarMinute,
  timeForCalendarMinute,
} from "~/features/trip/calendar-layout";
import {
  type CalendarStartHour,
  type Lodging,
  lodgingForDates,
  type TripDay,
  type TripItem,
} from "~/features/trip/model";
import {
  clamp,
  isCalendarDropPoint,
  itemVersion,
  lodgingRangeForPointer,
} from "./calendar-coordinates";
import type { DragPointer } from "./calendar-item-gestures";

type PointerPosition = Pick<PointerEvent, "clientX" | "clientY">;

export type LodgingGesture = {
  type: "lodging";
  item: TripItem;
  edge: "move" | "start" | "end";
  active: boolean;
  pointer: LodgingPointer;
  pointerId: number;
  startX: number;
  startY: number;
  version: string;
  startScrollLeft: number;
};

export type StayGesture = {
  type: "stay";
  item: TripItem;
  dayId: string;
  pointerId: number;
  startY: number;
  startMinute: number;
  version: string;
};

export type LodgingPreview = {
  item: TripItem;
  startDate: string;
  endDate: string;
};
export type StayPreview = { key: string; endMinute: number };
export type LodgingPointer = DragPointer & {
  anchorX: number;
  guideY: number;
  clipLeft: number;
  clipRight: number;
};

export function beginLodgingGesture(
  event: ReactPointerEvent,
  item: TripItem,
  edge: LodgingGesture["edge"],
  scroller: HTMLDivElement | null,
  onCloseMenu: () => void,
): LodgingGesture | null {
  if (event.button !== 0 || !item.lodging) return null;
  event.preventDefault();
  event.stopPropagation();
  const block = event.currentTarget
    .closest<HTMLElement>("[data-calendar-lodging-id]")
    ?.getBoundingClientRect();
  if (!block) return null;
  const root = event.currentTarget.closest<HTMLElement>("[data-trip-calendar]");
  const calendarBounds = root?.getBoundingClientRect();
  const segments = Array.from(
    root?.querySelectorAll<HTMLElement>("[data-calendar-lodging-id]") ?? [],
  ).filter((segment) => segment.dataset.calendarLodgingId === item.id);
  onCloseMenu();
  const anchorX =
    edge === "start"
      ? Math.max(...segments.map((segment) => segment.getBoundingClientRect().right))
      : Math.min(...segments.map((segment) => segment.getBoundingClientRect().left));
  const pointer = {
    x: event.clientX,
    y: event.clientY,
    offsetX: event.clientX - block.left,
    offsetY: event.clientY - block.top,
    width: block.width,
    height: block.height,
    anchorX,
    guideY: block.bottom,
    clipLeft: calendarBounds?.left ?? 0,
    clipRight: calendarBounds?.right ?? window.innerWidth,
  };
  const active = edge !== "move";
  return {
    type: "lodging",
    item,
    edge,
    startScrollLeft: scroller?.scrollLeft ?? 0,
    pointerId: event.pointerId,
    active,
    pointer,
    startX: event.clientX,
    startY: event.clientY,
    version: itemVersion(item),
  };
}

export function initialLodgingPreview({ item }: LodgingGesture): LodgingPreview {
  return {
    item,
    startDate: item.lodging?.startDate ?? "",
    endDate: item.lodging?.endDate ?? "",
  };
}

export function lodgingPointerForGesture(
  gesture: LodgingGesture,
  event: PointerPosition,
): LodgingPointer {
  return {
    ...gesture.pointer,
    x:
      gesture.edge === "move"
        ? event.clientX
        : clamp(event.clientX, gesture.pointer.clipLeft, gesture.pointer.clipRight),
    y: gesture.edge === "move" ? event.clientY : gesture.pointer.y,
  };
}

export function lodgingForDrop(
  gesture: LodgingGesture,
  event: PointerPosition,
  scroller: HTMLDivElement | null,
  days: readonly TripDay[],
): Lodging | null {
  if (gesture.edge === "move" && !isCalendarDropPoint(scroller, event, true)) return null;
  const next = lodgingRangeForPointer(gesture, event.clientX, scroller, days);
  if (!next) return null;
  const sourceLodging = gesture.item.lodging;
  if (
    sourceLodging &&
    next.startDate === sourceLodging.startDate &&
    next.endDate === sourceLodging.endDate
  )
    return null;
  return lodgingForDates(next.startDate, next.endDate, sourceLodging?.leaveTimes);
}

export function stayPreviewForPointer(
  gesture: StayGesture,
  event: PointerPosition,
  scroller: HTMLDivElement | null,
): StayPreview | null {
  const track = scroller?.querySelector<HTMLElement>("[data-calendar-track]");
  if (!track) return null;
  const pixelsPerHour = track.getBoundingClientRect().height / (calendarDayMinutes / 60);
  const minuteDelta = ((event.clientY - gesture.startY) / pixelsPerHour) * 60;
  return {
    key: `${gesture.item.id}:${gesture.dayId}`,
    endMinute: clamp(
      snapCalendarMinute(gesture.startMinute + minuteDelta),
      0,
      Math.max(gesture.startMinute, calendarLastSlot),
    ),
  };
}

export function lodgingWithLeaveTime(
  lodging: Lodging,
  dayId: string,
  minute: number,
  calendarStartHour: CalendarStartHour,
): Lodging {
  return {
    ...lodging,
    leaveTimes: {
      ...lodging.leaveTimes,
      [dayId]: timeForCalendarMinute(minute, calendarStartHour),
    },
  };
}
