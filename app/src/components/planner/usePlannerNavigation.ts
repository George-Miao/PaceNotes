import {
  type Dispatch,
  type SetStateAction,
  startTransition,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import type { TripSnapshot } from "~/features/trip/model";
import type { ViewMode } from "./PanelResizer";

type NavigationOptions = {
  snapshot: Pick<TripSnapshot, "days">;
  allowExpenses: boolean;
  view: ViewMode;
  setView: Dispatch<SetStateAction<ViewMode>>;
  closeEditor: () => void;
  finishDismissal: () => void;
  cancelCreation: (() => void) | undefined;
};

function scrollToInbox(panel: HTMLDivElement | null, inbox: HTMLElement | null) {
  if (!panel || !inbox) return;
  const top = Math.max(
    0,
    panel.scrollTop +
      inbox.getBoundingClientRect().top -
      panel.getBoundingClientRect().top -
      panel.clientTop -
      8,
  );
  panel.scrollTo({ top, behavior: "instant" });
}

function dayScrollTop(panel: HTMLDivElement | null, id: string) {
  const section = window.document.getElementById(`day-${id}`);
  if (!panel || !section || !panel.contains(section)) return null;
  const margin = Number.parseFloat(getComputedStyle(section).scrollMarginTop) || 0;
  return Math.max(
    0,
    Math.min(
      panel.scrollHeight - panel.clientHeight,
      panel.scrollTop +
        section.getBoundingClientRect().top -
        panel.getBoundingClientRect().top -
        panel.clientTop -
        margin,
    ),
  );
}

// Scrolling changes the active date tab, not the trip or the map.
function createDateCursor() {
  let position: { day: string | null; inboxActive: boolean } = { day: null, inboxActive: false };
  const listeners = new Set<() => void>();
  function update(day: string | null, inboxActive: boolean) {
    if (position.day === day && position.inboxActive === inboxActive) return;
    position = { day, inboxActive };
    for (const listener of listeners) listener();
  }
  return {
    getSnapshot: () => position,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setActiveDay: (day: string | null) => update(day, false),
    setInboxActive: (active: boolean) => update(position.day, active),
  };
}

export function usePlannerNavigation({
  snapshot,
  allowExpenses,
  view,
  setView,
  closeEditor,
  finishDismissal,
  cancelCreation,
}: NavigationOptions) {
  const [plannerContent, setPlannerContent] = useState<"itinerary" | "calendar" | "expenses">(
    "itinerary",
  );
  const [cursor] = useState(createDateCursor);
  const { setActiveDay, setInboxActive } = cursor;
  const [navigationDay, setNavigationDay] = useState<string | null>(null);
  const [calendarFocusRequest, setCalendarFocusRequest] = useState<{
    dayId: string;
    serial: number;
  } | null>(null);
  const currentDay = () => navigationDay ?? cursor.getSnapshot().day;
  const mapDestinationDay = useRef<string | null>(null);
  const itineraryRef = useRef<HTMLDivElement>(null);
  const inboxRef = useRef<HTMLElement>(null);
  const sections = useRef<HTMLElement[]>([]);
  const pendingInboxJump = useRef(false);
  const pendingJump = useRef<string | null>(null);
  const jumpAnimation = useRef<number | null>(null);
  const jumpTimeout = useRef<number | null>(null);
  const dayKey = snapshot.days.map((day) => day.id).join(",");
  const [inboxOpen, setInboxOpen] = useState(true);

  useEffect(
    () => () => {
      if (jumpAnimation.current !== null) window.cancelAnimationFrame(jumpAnimation.current);
      if (jumpTimeout.current !== null) window.clearTimeout(jumpTimeout.current);
    },
    [],
  );

  const finishNavigation = useEffectEvent(finishDismissal);
  useEffect(() => {
    const readView = () => {
      finishNavigation();
      const value = new URLSearchParams(window.location.search).get("view");
      setPlannerContent(
        value === "calendar" || (allowExpenses && value === "expenses") ? value : "itinerary",
      );
    };
    readView();
    window.addEventListener("popstate", readView);
    return () => window.removeEventListener("popstate", readView);
  }, [allowExpenses]);

  useEffect(() => {
    const firstDay = snapshot.days[0]?.id;
    if (!cursor.getSnapshot().day && firstDay) {
      const fragment =
        typeof window === "undefined" ? "" : decodeURIComponent(window.location.hash.slice(1));
      const initial = snapshot.days.some((day) => day.id === fragment) ? fragment : firstDay;
      mapDestinationDay.current = initial;
      setActiveDay(initial);
    }
  }, [cursor, setActiveDay, snapshot.days]);

  // A short last day may not reach the top. Keep the clicked tab selected while
  // the browser delivers the scroll events from either kind of jump.
  const settleDayJump = useCallback(
    (id: string) => {
      setActiveDay(id);
      mapDestinationDay.current = id;
      if (jumpTimeout.current !== null) window.clearTimeout(jumpTimeout.current);
      jumpTimeout.current = window.setTimeout(() => {
        if (pendingJump.current === id) {
          pendingJump.current = null;
          setActiveDay(id);
        }
        setNavigationDay((current) => (current === id ? null : current));
        jumpTimeout.current = null;
      }, 100);
    },
    [setActiveDay],
  );

  // Signed-in sync can supply all dates while the loading screen still has no list.
  // Cache section nodes on mount and whenever the set of dates changes.
  const attachItinerary = useCallback(
    (root: HTMLDivElement | null) => {
      itineraryRef.current = root;
      if (!root || plannerContent !== "itinerary" || !dayKey) return;
      sections.current = Array.from(root.querySelectorAll<HTMLElement>("[data-day-id]"));
      // Date tabs and expense links can request a jump before the lazy list mounts.
      if (pendingInboxJump.current) {
        scrollToInbox(root, inboxRef.current);
      } else if (pendingJump.current) {
        const id = pendingJump.current;
        const top = dayScrollTop(root, id);
        if (top !== null) {
          root.scrollTo({ top, behavior: "instant" });
          settleDayJump(id);
        } else {
          pendingJump.current = null;
          setNavigationDay(null);
        }
      }
      return () => {
        itineraryRef.current = null;
        sections.current = [];
      };
    },
    [dayKey, plannerContent, settleDayJump],
  );

  const changePlannerContent = (content: "itinerary" | "calendar" | "expenses") => {
    if (view !== "map" && content === plannerContent) {
      setView("map");
      return;
    }
    const selectedDay = pendingJump.current ?? currentDay();
    if (content !== plannerContent) {
      finishDismissal();
      clearJumpAnimation();
      clearJumpTimeout();
      if (pendingJump.current) setActiveDay(pendingJump.current);
      pendingJump.current = null;
      setNavigationDay(null);
    }
    const url = new URL(window.location.href);
    url.searchParams.set("view", content);
    window.history.replaceState(window.history.state, "", url);
    if (content === "calendar" && selectedDay) {
      setCalendarFocusRequest((request) => ({
        dayId: selectedDay,
        serial: (request?.serial ?? 0) + 1,
      }));
    }
    if (view === "map") setView("split");
    setPlannerContent(content);
    if (plannerContent !== "itinerary" && content === "itinerary" && selectedDay) {
      pendingJump.current = selectedDay;
      setNavigationDay(selectedDay);
    }
  };

  const selectCalendarDay = (id: string) => {
    setNavigationDay(null);
    setActiveDay(id);
    mapDestinationDay.current = id;
    const url = new URL(window.location.href);
    url.hash = id;
    window.history.replaceState(window.history.state, "", url);
  };

  const clearJumpTimeout = () => {
    if (jumpTimeout.current === null) return;
    window.clearTimeout(jumpTimeout.current);
    jumpTimeout.current = null;
  };
  const clearJumpAnimation = () => {
    if (jumpAnimation.current === null) return;
    window.cancelAnimationFrame(jumpAnimation.current);
    jumpAnimation.current = null;
  };
  const resetDayJump = () => {
    clearJumpAnimation();
    clearJumpTimeout();
    pendingJump.current = null;
  };
  const trackVisibleDay = () => {
    if (plannerContent !== "itinerary" || pendingJump.current) return;
    const panel = itineraryRef.current;
    if (!panel || panel.clientHeight === 0) return;
    const top = panel.getBoundingClientRect().top + 16;
    const inbox = inboxRef.current;
    if (inbox && inbox.getBoundingClientRect().top <= top) {
      pendingInboxJump.current = false;
      setInboxActive(true);
      mapDestinationDay.current = null;
      return;
    }
    if (pendingInboxJump.current) return;
    const days = sections.current;
    let first = 0;
    let end = days.length;
    while (first + 1 < end) {
      const middle = (first + end) >> 1;
      const section = days[middle];
      if (section && section.getBoundingClientRect().top <= top) first = middle;
      else end = middle;
    }
    const visible = days[first]?.dataset.dayId;
    if (visible) {
      mapDestinationDay.current = visible;
      setActiveDay(visible);
    }
  };
  const finishDayJump = (id: string) => {
    if (pendingJump.current !== id) return;
    clearJumpAnimation();
    clearJumpTimeout();
    const panel = itineraryRef.current;
    const top = dayScrollTop(panel, id);
    if (!panel || top === null) {
      pendingJump.current = null;
      setNavigationDay((current) => (current === id ? null : current));
      trackVisibleDay();
      return;
    }
    if (Math.abs(panel.scrollTop - top) > 1) {
      panel.scrollTo({ top, behavior: "instant" });
    }
    settleDayJump(id);
  };
  const cancelDayJump = () => {
    const id = pendingJump.current;
    if (!id) return;
    clearJumpAnimation();
    clearJumpTimeout();
    pendingJump.current = null;
    setActiveDay(id);
    mapDestinationDay.current = id;
    setNavigationDay(null);
    const panel = itineraryRef.current;
    panel?.scrollTo({ top: panel.scrollTop, behavior: "instant" });
  };
  const jumpToDay = (id: string, openItinerary = false) => {
    closeEditor();
    setInboxActive(false);
    pendingInboxJump.current = false;
    mapDestinationDay.current = id;
    cancelCreation?.();
    if (plannerContent === "expenses") {
      selectCalendarDay(id);
      if (!openItinerary) return;
    }
    if (plannerContent === "calendar") {
      selectCalendarDay(id);
      setCalendarFocusRequest((request) => ({
        dayId: id,
        serial: (request?.serial ?? 0) + 1,
      }));
      return;
    }
    if (view === "map") setView("split");
    clearJumpAnimation();
    clearJumpTimeout();
    pendingJump.current = id;
    if (plannerContent !== "itinerary" || !itineraryRef.current) {
      setNavigationDay(id);
      return;
    }
    startTransition(() => setNavigationDay(id));
    const startAnimation = (startedAt: number) => {
      if (pendingJump.current !== id) return;
      const panel = itineraryRef.current;
      const top = dayScrollTop(panel, id);
      if (!panel || top === null) {
        jumpAnimation.current = null;
        pendingJump.current = null;
        setNavigationDay((current) => (current === id ? null : current));
        trackVisibleDay();
        return;
      }
      if (
        Math.abs(panel.scrollTop - top) <= 1 ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        panel.scrollTo({ top, behavior: "instant" });
        jumpAnimation.current = null;
        finishDayJump(id);
        return;
      }
      const start = panel.scrollTop;
      const distance = top - start;
      const duration = 120;
      const animate = (now: number) => {
        if (pendingJump.current !== id) return;
        const progress = Math.min((now - startedAt) / duration, 1);
        const eased = 1 - (1 - progress) ** 3;
        panel.scrollTop = start + distance * eased;
        if (progress < 1) {
          jumpAnimation.current = window.requestAnimationFrame(animate);
          return;
        }
        jumpAnimation.current = null;
        finishDayJump(id);
      };
      animate(startedAt);
    };
    jumpAnimation.current = window.requestAnimationFrame(startAnimation);
  };
  const jumpToInbox = () => {
    closeEditor();
    cancelCreation?.();
    if (plannerContent !== "itinerary") changePlannerContent("itinerary");
    cancelDayJump();
    setNavigationDay(null);
    setInboxOpen(true);
    pendingInboxJump.current = true;
    setInboxActive(true);
    mapDestinationDay.current = null;
    if (view === "map") setView("split");
    if (plannerContent === "itinerary")
      window.requestAnimationFrame(() => scrollToInbox(itineraryRef.current, inboxRef.current));
  };

  return {
    plannerContent,
    cursor,
    setActiveDay,
    navigationDay,
    setNavigationDay,
    calendarFocusRequest,
    currentDay,
    mapDestinationDay,
    itineraryRef: attachItinerary,
    inboxRef,
    inboxOpen,
    setInboxOpen,
    changePlannerContent,
    selectCalendarDay,
    resetDayJump,
    trackVisibleDay,
    cancelDayJump,
    jumpToDay,
    jumpToInbox,
  };
}
