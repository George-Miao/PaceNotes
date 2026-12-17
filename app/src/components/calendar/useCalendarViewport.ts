import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import { calendarDayMinutes } from "~/features/trip/calendar-layout";
import { clamp } from "./calendar-coordinates";

type TimeGuide = {
  dayId: string;
  minute: number;
};

export function useCalendarViewport(focusRequest: { dayId: string; serial: number } | null) {
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!focusRequest) return;
    const frame = window.requestAnimationFrame(() => {
      const container = scroller.current;
      const header = Array.from(
        container?.querySelectorAll<HTMLElement>("[data-calendar-day-header]") ?? [],
      ).find((element) => element.dataset.calendarDayHeader === focusRequest.dayId);
      if (!container || !header) return;
      const left = clamp(
        header.offsetLeft - (container.clientWidth - header.offsetWidth) / 2,
        0,
        container.scrollWidth - container.clientWidth,
      );
      container.scrollTo({ left, behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusRequest]);

  return scroller;
}

export function useCalendarTimeGuide(hasGesture: boolean) {
  const [timeGuide, setTimeGuide] = useState<TimeGuide | null>(null);

  const updateTimeGuide = (event: ReactPointerEvent<HTMLElement>, dayId: string) => {
    if (event.pointerType === "touch" || hasGesture) {
      setTimeGuide(null);
      return;
    }
    const bounds = event.currentTarget.getBoundingClientRect();
    const minute = clamp(
      Math.round(((event.clientY - bounds.top) / bounds.height) * calendarDayMinutes),
      0,
      calendarDayMinutes - 1,
    );
    setTimeGuide((current) =>
      current?.dayId === dayId && current.minute === minute ? current : { dayId, minute },
    );
  };
  const clearTimeGuide = (dayId: string) => {
    setTimeGuide((current) => (current?.dayId === dayId ? null : current));
  };

  return { timeGuide, updateTimeGuide, clearTimeGuide };
}
