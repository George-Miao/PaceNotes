import type { KeyboardEvent, MouseEvent } from "react";
import { clamp } from "./calendar-coordinates";
import type { CalendarMenuPosition } from "./Menus";

export type MenuInvocationEvent = MouseEvent | KeyboardEvent;
export type MenuPoint = { x: number; y: number; focusFirst: boolean };

export function menuInvocation(event: MenuInvocationEvent): MenuPoint | null {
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

export function menuPosition(x: number, y: number): CalendarMenuPosition {
  const width = Math.min(272, window.innerWidth - 8);
  return {
    left: clamp(x, 4, window.innerWidth - width - 4),
    top: clamp(y, 4, window.innerHeight - 360),
  };
}
