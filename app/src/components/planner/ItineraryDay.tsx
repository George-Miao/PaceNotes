import { type ReactNode, startTransition, useCallback, useMemo, useState } from "react";
import type { RouteLeg } from "~/features/routing/route-legs";
import type { DayPlan } from "~/features/trip/day-plan";
import { useUiLanguage } from "~/features/trip/language";
import type { CalendarStartHour } from "~/features/trip/model";
import { buildScheduleWarnings } from "./planner-schedule";

const preloadDistance = 640;

export function ItineraryDay({
  plan,
  legs,
  timeZone,
  calendarStartHour,
  label,
  virtual,
  pinned,
  heading,
  children,
}: {
  plan: DayPlan;
  legs: RouteLeg[];
  timeZone: string;
  calendarStartHour: CalendarStartHour;
  label: string;
  virtual: boolean;
  pinned: boolean;
  heading: ReactNode;
  children: (warnings: ReadonlyMap<string, string[]>) => ReactNode;
}) {
  const language = useUiLanguage();
  const { day, items, start, end } = plan;
  const count = items.length + start.length + end.length;
  const [near, setNear] = useState(false);
  const [size, setSize] = useState<{ count: number; height: number } | null>(null);
  const rendered = !virtual || pinned || near;
  const observe = useCallback(
    (section: HTMLElement | null) => {
      if (!section) return;
      const observer = new IntersectionObserver(
        (entries) => {
          const entry = entries.at(-1);
          if (!entry) return;
          startTransition(() => {
            if (!entry.isIntersecting && near && !pinned && entry.boundingClientRect.height) {
              setSize({ count, height: entry.boundingClientRect.height });
            }
            setNear(entry.isIntersecting || section.contains(document.activeElement));
          });
        },
        {
          root: section.closest(".planner-scroll"),
          // Keep a wider buffer for the return trip without loading more days on first paint.
          rootMargin: `${preloadDistance * (near ? 4 : 1)}px 0px`,
        },
      );
      observer.observe(section);
      const checkAfterBlur = () => {
        observer.unobserve(section);
        observer.observe(section);
      };
      section.addEventListener("focusout", checkAfterBlur);
      return () => {
        observer.disconnect();
        section.removeEventListener("focusout", checkAfterBlur);
      };
    },
    [count, near, pinned],
  );
  const warnings = useMemo(
    () =>
      rendered
        ? buildScheduleWarnings(items, legs, day.date, timeZone, language, calendarStartHour)
        : null,
    [rendered, items, legs, day.date, timeZone, language, calendarStartHour],
  );
  const height =
    size?.count === count
      ? size.height
      : `${2.5 + (count ? 2.75 * count + 1.75 * legs.length : 2)}rem`;
  return (
    <section
      ref={virtual ? observe : undefined}
      id={`day-${day.id}`}
      data-day-id={day.id}
      data-rendered={rendered}
      className="day-section"
      style={rendered ? undefined : { minHeight: height }}
      aria-label={label}
    >
      {heading}
      {warnings && children(warnings)}
    </section>
  );
}
