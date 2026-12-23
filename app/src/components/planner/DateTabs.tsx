import { Icon } from "@iconify/react";
import chevronLeftIcon from "@iconify-icons/lucide/chevron-left";
import chevronRightIcon from "@iconify-icons/lucide/chevron-right";
import mapPinIcon from "@iconify-icons/lucide/map-pin";
import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useUiLanguage } from "~/features/trip/language";
import type { PlannerPlan } from "./usePlannerData";
import type { PlannerNavigation } from "./usePlannerView";

function revealDate(button: HTMLButtonElement | null) {
  button?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function enableWheelScroll(dates: HTMLElement, strip: HTMLElement) {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let destination: number | undefined;

  const reset = () => {
    destination = undefined;
  };
  const wheel = (event: WheelEvent) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.deltaX || !event.deltaY) {
      reset();
      return;
    }
    const limit = dates.scrollWidth - dates.clientWidth;
    if (!limit) return;
    let delta = event.deltaY;
    if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) delta *= dates.clientHeight;
    if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) delta *= dates.clientWidth;

    // Accumulate ticks that arrive mid-animation, but reverse from the visible position.
    const left = dates.scrollLeft;
    const start =
      destination !== undefined && (destination - left) * delta > 0 ? destination : left;
    const next = Math.max(0, Math.min(limit, start + delta));
    if (next === left && start === left) {
      if (destination !== undefined && destination !== left) {
        dates.scrollTo({ left, behavior: "instant" });
        reset();
      }
      return;
    }
    event.preventDefault();
    if (next === destination) return;
    destination = next;
    dates.scrollTo({ left: next, behavior: reducedMotion.matches ? "instant" : "smooth" });
  };

  strip.addEventListener("wheel", wheel, { passive: false });
  strip.addEventListener("pointerdown", reset);
  strip.addEventListener("keydown", reset);
  dates.addEventListener("scrollend", reset);
  return () => {
    strip.removeEventListener("wheel", wheel);
    strip.removeEventListener("pointerdown", reset);
    strip.removeEventListener("keydown", reset);
    dates.removeEventListener("scrollend", reset);
  };
}

function useDateScroll(count: number) {
  const scroller = useRef<HTMLElement>(null);
  const [earlier, setEarlier] = useState(false);
  const [later, setLater] = useState(false);

  useLayoutEffect(() => {
    const dates = scroller.current;
    const strip = dates?.parentElement;
    if (!dates || !strip) return;

    const update = () => {
      const before = dates.scrollLeft > 1;
      const after = dates.scrollLeft + dates.clientWidth < dates.scrollWidth - 1;
      const focused = document.activeElement;
      if (focused && !before && focused === dates.previousElementSibling) {
        dates
          .querySelector<HTMLButtonElement>("button:first-child")
          ?.focus({ preventScroll: true });
      } else if (focused && !after && focused === dates.nextElementSibling) {
        dates.querySelector<HTMLButtonElement>("button:last-child")?.focus({ preventScroll: true });
      }
      setEarlier(before);
      setLater(after);
    };

    // Header actions can finish loading after the active tab has mounted.
    const observer = new ResizeObserver(() => {
      revealDate(dates.querySelector("button[aria-current]"));
      update();
    });
    observer.observe(dates);
    const inbox = dates.children.item(count);
    if (inbox) observer.observe(inbox);
    dates.addEventListener("scroll", update);
    const disableWheelScroll = enableWheelScroll(dates, strip);
    update();
    return () => {
      disableWheelScroll();
      observer.disconnect();
      dates.removeEventListener("scroll", update);
    };
  }, [count]);

  function scroll(direction: number, arrow: HTMLButtonElement) {
    const dates = scroller.current;
    if (!dates) return;
    const page = dates.clientWidth - 2 * arrow.getBoundingClientRect().width;
    dates.scrollBy({ left: direction * page });
  }
  return { scroller, earlier, later, scroll };
}

export function DateTabs({
  navigation,
  trip,
}: {
  navigation: PlannerNavigation;
  trip: Pick<PlannerPlan, "snapshot" | "text">;
}) {
  const { cursor, navigationDay, jumpToDay, jumpToInbox } = navigation;
  const { day: activeDay, inboxActive } = useSyncExternalStore(
    cursor.subscribe,
    cursor.getSnapshot,
    cursor.getSnapshot,
  );
  const currentDay = navigationDay ?? activeDay;
  const { snapshot, text } = trip;
  const uiLanguage = useUiLanguage();
  const { scroller, earlier, later, scroll } = useDateScroll(snapshot.days.length);
  const weekdays = useMemo(() => {
    const format = new Intl.DateTimeFormat(uiLanguage, { weekday: "short", timeZone: "UTC" });
    return snapshot.days.map(({ date }) => format.format(new Date(`${date}T00:00:00Z`)));
  }, [snapshot.days, uiLanguage]);
  return (
    <div className="date-strip">
      <button
        className="icon-button date-scroll"
        type="button"
        inert={!earlier}
        aria-label={text("showEarlierDates")}
        onClick={(event) => scroll(-1, event.currentTarget)}
      >
        <Icon icon={chevronLeftIcon} />
      </button>
      <nav className="date-tabs" aria-label={text("tripDates")} ref={scroller}>
        {snapshot.days.map((day, index) => (
          <button
            key={day.id}
            ref={!inboxActive && day.id === currentDay ? revealDate : undefined}
            type="button"
            data-day-tab
            className={!inboxActive && day.id === currentDay ? "active" : ""}
            aria-current={!inboxActive && day.id === currentDay ? "date" : undefined}
            onClick={() => jumpToDay(day.id)}
          >
            <span>{weekdays[index]}</span>
            <strong>{day.date.slice(-2)}</strong>
          </button>
        ))}
        <button
          type="button"
          ref={inboxActive ? revealDate : undefined}
          className={`places-tab${inboxActive ? " active" : ""}`}
          aria-label={text("placesToVisit")}
          aria-controls="places-to-visit"
          title={text("placesToVisit")}
          aria-current={inboxActive ? "true" : undefined}
          onClick={jumpToInbox}
        >
          <Icon icon={mapPinIcon} />
        </button>
      </nav>
      <button
        className="icon-button date-scroll"
        type="button"
        inert={!later}
        aria-label={text("showLaterDates")}
        onClick={(event) => scroll(1, event.currentTarget)}
      >
        <Icon icon={chevronRightIcon} />
      </button>
    </div>
  );
}
