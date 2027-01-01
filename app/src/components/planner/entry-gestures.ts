import {
  type FluidDragActions,
  type SensorAPI,
  useKeyboardSensor,
  useMouseSensor,
} from "@hello-pangea/dnd";
import { type PointerEvent as ReactPointerEvent, useEffect } from "react";
import type { MenuPoint } from "~/components/calendar/menu-invocation";

const dragDelay = 120;
const menuDelay = 500;
const slop = 8;

// Don't lift the entry just because a finger is resting on it. Lifting mounts
// every drop target and takes over scrolling, even if the finger never moves.
function useEntryTouchSensor(api: SensorAPI) {
  useEffect(() => {
    let cancel: (() => void) | undefined;
    const start = (event: TouchEvent) => {
      cancel?.();
      const first = event.touches[0];
      if (event.defaultPrevented || !first || event.touches.length !== 1) return;
      const id = api.findClosestDraggableId(event);
      if (!id) return;
      const listeners = new AbortController();
      const options = { signal: listeners.signal, capture: true, passive: false };
      let drag: FluidDragActions | undefined;
      const clear = () => {
        listeners.abort();
        cancel = undefined;
      };
      cancel = () => {
        clear();
        drag?.cancel({ shouldBlockNextClick: true });
      };
      const move = (next: TouchEvent) => {
        const touch = next.touches[0];
        if (!touch || !next.cancelable) return cancel?.();
        const { clientX: x, clientY: y } = touch;
        if (!drag) {
          const elapsed = next.timeStamp - event.timeStamp;
          if (Math.hypot(x - first.clientX, y - first.clientY) <= slop) return;
          if (elapsed < dragDelay || elapsed >= menuDelay) return clear();
          const lock = api.tryGetLock(id, clear, { sourceEvent: event });
          if (!lock) return clear();
          drag = lock.fluidLift({ x: first.clientX, y: first.clientY }, true);
        }
        next.preventDefault();
        drag.move({ x, y });
      };
      const end = (next: TouchEvent) => {
        clear();
        if (!drag) return;
        next.preventDefault();
        drag.drop({ shouldBlockNextClick: true });
      };
      window.addEventListener("touchmove", move, options);
      window.addEventListener("touchend", end, options);
      window.addEventListener("touchcancel", cancel, options);
      window.addEventListener("keydown", cancel, options);
      window.addEventListener("resize", cancel, options);
      window.addEventListener("blur", cancel, { signal: listeners.signal });
      document.addEventListener("visibilitychange", cancel, options);
    };
    window.addEventListener("touchstart", start, { capture: true, passive: true });
    return () => {
      window.removeEventListener("touchstart", start, true);
      cancel?.();
    };
  }, [api]);
}

export const entrySensors = [useMouseSensor, useKeyboardSensor, useEntryTouchSensor];

export function holdEntry(event: ReactPointerEvent, open: (point: MenuPoint) => void) {
  if (event.pointerType === "mouse" || !event.isPrimary || event.button !== 0) return;
  const { clientX: x, clientY: y, currentTarget, pointerType } = event;
  const listeners = new AbortController();
  const options = { signal: listeners.signal, capture: true };
  let held = false;
  const timer = window.setTimeout(() => {
    if (!currentTarget.isConnected || currentTarget.closest(".is-dragging")) return clear();
    held = true;
    open({ x, y, focusFirst: false });
  }, menuDelay);
  const clear = () => {
    window.clearTimeout(timer);
    listeners.abort();
  };
  window.addEventListener(
    "pointermove",
    (next) => {
      if (!held && Math.hypot(next.clientX - x, next.clientY - y) > slop) clear();
    },
    options,
  );
  if (pointerType === "touch") {
    // Releasing over the popup must not synthesize a tap on an action or the row.
    window.addEventListener(
      "touchend",
      (end) => {
        if (held) end.preventDefault();
        clear();
      },
      { ...options, passive: false },
    );
  }
  window.addEventListener(
    "pointerup",
    () => {
      if (!held || pointerType !== "touch") clear();
    },
    options,
  );
  window.addEventListener("pointerdown", clear, options);
  window.addEventListener("pointercancel", clear, options);
  window.addEventListener(
    "contextmenu",
    () => {
      // Android can deliver the native menu gesture before our timer.
      window.clearTimeout(timer);
      held = true;
    },
    options,
  );
  // A focused date tab blurs when the menu takes focus. Only window blur cancels.
  window.addEventListener("blur", clear, { signal: listeners.signal });
  document.addEventListener("visibilitychange", clear, options);
}
