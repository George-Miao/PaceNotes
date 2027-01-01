import { Icon } from "@iconify/react";
import calendarIcon from "@iconify-icons/lucide/calendar";
import { memo, type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import { selectorsForDay } from "~/components/alternatives/useAlternatives";
import { updateTripItem } from "~/features/collaboration/document";
import type { RouteLeg } from "~/features/routing/route-legs";
import { useTripText, useUiLanguage } from "~/features/trip/language";
import type { TravelMode, TripItem } from "~/features/trip/model";
import type { PlannerCreation } from "./creation";
import { DayHeading, useDayActions } from "./DayControls";
import { InboxLabel } from "./DayLabel";
import type { PlannerEditor } from "./editor";
import { ItineraryDay } from "./ItineraryDay";
import {
  ItineraryDragArea,
  ItineraryList,
  type ItinerarySelection,
  type SelectEntry,
} from "./ItineraryList";
import { type EntryTarget, useEntryMenu } from "./useEntryMenu";
import { usePlannerAction } from "./usePlannerAction";
import type { PlanAlternatives } from "./usePlannerAlternatives";
import type { PlanContent, PlannerPlan } from "./usePlannerData";
import type { PlannerSchedule } from "./usePlannerSchedule";
import type { PlannerTrip } from "./usePlannerSession";
import type { PlannerNavigation, PlannerSelection } from "./usePlannerView";

const noWarnings = new Map<string, string[]>();
const emptyLegs: RouteLeg[] = [];

type Props = {
  trip: PlannerPlan;
  data: PlanContent;
  navigation: PlannerNavigation;
  selection: PlannerSelection;
  editing: {
    trip: PlannerTrip;
    editor: PlannerEditor;
    additions: PlannerCreation;
    timing: Pick<PlannerSchedule, "applyDayDrop" | "moveVisible" | "schedule">;
  } | null;
  alternatives: PlanAlternatives;
  focusDayRoute: (dayId: string) => void;
};

function useItinerary(
  { trip, data, navigation, selection, editing: session, alternatives, focusDayRoute }: Props,
  editing: Props["editing"],
  openMenu: (target: EntryTarget) => void,
) {
  const uiLanguage = useUiLanguage();
  const { snapshot, choices, displayed, offline = false } = trip;
  const { allItems, routeData, placeViews, stopsByPlace } = data;
  const { renderSelectors, actions } = alternatives;
  const anchor = useRef<{ entry: HTMLElement; offset: number } | null>(null);
  const onSelect: SelectEntry = usePlannerAction((button, item, dayId, boundary) => {
    const { selectedId, editorDay, editorBoundary } = selection;
    if (
      selectedId &&
      (selectedId !== item.id || editorDay !== dayId || editorBoundary !== boundary)
    ) {
      const entry = button.closest<HTMLElement>(".itinerary-entry");
      const panel = entry?.closest(".planner-scroll");
      if (entry && panel) {
        anchor.current = {
          entry,
          offset: Math.round(entry.getBoundingClientRect().top + panel.scrollTop),
        };
      }
    }
    selection.selectItem(item.id, dayId, boundary);
  });

  // Compensate for rows collapsing above the click, not for user scrolling
  // or the editor moving its close button into view.
  useLayoutEffect(() => {
    const target = anchor.current;
    if (!target) return;
    const panel = target.entry.closest(".planner-scroll");
    if (!selection.exiting.length) anchor.current = null;
    if (!panel) return;
    const adjust = () => {
      const offset = Math.round(target.entry.getBoundingClientRect().top + panel.scrollTop);
      panel.scrollTop += offset - target.offset;
      target.offset = offset;
    };
    adjust();
    if (!selection.exiting.length) return;
    const observer = new ResizeObserver(adjust);
    for (const outgoing of panel.querySelectorAll(".item-editor[inert]")) {
      if (outgoing.compareDocumentPosition(target.entry) & Node.DOCUMENT_POSITION_FOLLOWING) {
        observer.observe(outgoing);
      }
    }
    return () => observer.disconnect();
  });
  const dateFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(uiLanguage, {
        weekday: "long",
        month: "long",
        day: "numeric",
        timeZone: "UTC",
      }),
    [uiLanguage],
  );
  // Keep ordinary trips mounted. Limit the drag controls and photos on long trips.
  const virtual = session !== null && snapshot.order.length > 60;
  const dayActions = useDayActions(editing, navigation, actions.open, focusDayRoute);
  const onTravelMode = usePlannerAction((id: string, travelMode: TravelMode) => {
    if (editing) updateTripItem(editing.trip.document, id, { travelMode }, displayed);
  });
  const prepareEditor = editing?.editor.prepareEditor;
  const entryActions = useMemo(
    () => (prepareEditor ? { openMenu, onTravelMode, prepareEditor } : null),
    [openMenu, onTravelMode, prepareEditor],
  );
  return useMemo(
    () => ({
      snapshot,
      choices,
      displayed,
      routeData,
      allItems,
      renderSelectors,
      virtual,
      dateFormat,
      dayActions,
      listProps: {
        offline,
        places: placeViews,
        stopsByPlace,
        distanceUnit: snapshot.distanceUnit,
        timeZone: snapshot.timeZone,
        editing: entryActions,
        onSelect,
      },
    }),
    [
      snapshot,
      choices,
      displayed,
      routeData,
      allItems,
      renderSelectors,
      virtual,
      dateFormat,
      dayActions,
      offline,
      placeViews,
      stopsByPlace,
      entryActions,
      onSelect,
    ],
  );
}

const DaySection = memo(function DaySection({
  itinerary,
  plan,
  dayIndex,
  dayLegs,
  pinned,
  menuOpen,
  search,
  selection,
  panels,
}: {
  itinerary: ReturnType<typeof useItinerary>;
  plan: PlanContent["dayPlans"][number];
  dayIndex: number;
  dayLegs: RouteLeg[];
  pinned: boolean;
  menuOpen: boolean;
  search: ReactNode;
  selection: ItinerarySelection | null;
  panels: PlannerEditor["panels"] | undefined;
}) {
  const {
    snapshot,
    choices,
    displayed,
    routeData,
    allItems,
    renderSelectors,
    virtual,
    dateFormat,
    dayActions,
  } = itinerary;
  const listProps = { ...itinerary.listProps, selection, panels };
  const editing = listProps.editing;
  const text = useTripText();
  const dateLabel = dateFormat.format(new Date(`${plan.day.date}T00:00:00Z`));
  const count = plan.items.length + plan.start.length + plan.end.length;
  const itemCount =
    plan.items.length + new Set([...plan.start, ...plan.end].map((item) => item.id)).size;
  const dayStops = routeData ? routeData.exportStops.get(plan.day.id) : null;
  return (
    <ItineraryDay
      plan={plan}
      legs={dayLegs}
      label={dateLabel}
      timeZone={snapshot.timeZone}
      calendarStartHour={snapshot.calendarStartHour}
      virtual={virtual}
      pinned={pinned}
      heading={
        <>
          <DayHeading
            day={plan.day}
            dayIndex={dayIndex}
            dayCount={snapshot.days.length}
            dayLabel={dateLabel}
            missingLodging={plan.end.length === 0}
            itemCount={itemCount}
            stops={dayStops}
            actions={dayActions}
            editable={!!editing}
            offline={listProps.offline}
            menuOpen={menuOpen}
          />
          {search}
        </>
      }
    >
      {(warnings) => {
        const selectors = choices.length
          ? selectorsForDay(
              [...plan.start, ...plan.items, ...plan.end],
              plan.day.id,
              choices,
              displayed,
              allItems,
            )
          : undefined;
        const before = (item: TripItem) => renderSelectors(selectors?.get(item.id), plan.day.id);
        const dayOrder = [
          ...plan.start.map((item) => `${item.id}:start`),
          ...plan.items.map((item) => item.id),
          ...plan.end.map((item) => `${item.id}:end`),
        ];
        const firstItem = plan.items[0];
        const firstEnd = plan.end[0];
        const firstVisibleRouteId = firstItem?.id ?? (firstEnd ? `${firstEnd.id}:end` : null);
        const hasLeadingTransportLeg =
          firstVisibleRouteId !== null &&
          dayLegs.some((leg) => leg.toId === firstVisibleRouteId && !dayOrder.includes(leg.fromId));
        return (
          <>
            {!count && renderSelectors(selectors?.get(""), plan.day.id)}
            <ItineraryList
              {...listProps}
              dayId={plan.day.id}
              renderBefore={before}
              boundary="start"
              endpointMode={
                routeData?.predecessorDayIds.has(plan.day.id)
                  ? hasLeadingTransportLeg
                    ? "transport"
                    : "loose"
                  : null
              }
              boundaryDate={plan.day.date}
              items={plan.start}
              order={dayOrder}
              legs={dayLegs}
              warnings={noWarnings}
            />
            <ItineraryList
              {...listProps}
              dayId={plan.day.id}
              renderBefore={before}
              items={plan.items}
              order={dayOrder}
              legs={dayLegs}
              warnings={warnings}
              empty={
                count === 0 ? (
                  <div
                    className="day-empty"
                    role="img"
                    aria-label={text("noItems")}
                    title={text("noItems")}
                  >
                    <Icon icon={calendarIcon} aria-hidden="true" />
                  </div>
                ) : editing ? (
                  <div
                    className={`day-drop-target${plan.end.length > 0 ? " day-drop-target-compact" : ""}`}
                  />
                ) : null
              }
            />
            <ItineraryList
              {...listProps}
              dayId={plan.day.id}
              renderBefore={(item) => (plan.start.includes(item) ? null : before(item))}
              boundary="end"
              items={plan.end}
              boundaryDate={plan.day.date}
              order={dayOrder}
              legs={dayLegs}
              warnings={noWarnings}
            />
            {count > 0 && renderSelectors(selectors?.get(""), plan.day.id)}
          </>
        );
      }}
    </ItineraryDay>
  );
});

export default function PlannerItinerary(props: Props) {
  const { data, navigation, selection, editing: session } = props;
  const editing = session?.trip.paused ? null : session;
  const { dayPlans, inboxItems, routeLegs } = data;
  const { navigationDay, inboxRef, inboxOpen, setInboxOpen } = navigation;
  const creation = editing?.additions.creation;
  const [itineraryDragging, setItineraryDragging] = useState(false);
  const { openMenu, menu } = useEntryMenu(editing, data);
  const itinerary = useItinerary(props, editing, openMenu);
  const dragAnchor = useRef<{ section: HTMLElement; top: number } | null>(null);
  const changeDragging = (dragging: boolean) => {
    // Mounting every drop target replaces estimated heights above the viewport.
    // Anchor again on release, not at the original scroll position: a drag can scroll.
    if (itinerary.virtual) {
      const { day, inboxActive } = navigation.cursor.getSnapshot();
      const section = inboxActive ? inboxRef.current : document.getElementById(`day-${day}`);
      if (section) dragAnchor.current = { section, top: section.getBoundingClientRect().top };
    }
    setItineraryDragging(dragging);
  };
  useLayoutEffect(() => {
    const anchor = dragAnchor.current;
    if (!anchor) return;
    dragAnchor.current = null;
    const panel = anchor.section.closest(".planner-scroll");
    const delta = anchor.section.getBoundingClientRect().top - anchor.top;
    if (panel && Math.abs(delta) >= 1) panel.scrollTop += delta;
  });
  const panels = editing?.editor.panels;
  const { editorDay, selected } = selection;

  const content = (
    <>
      <div className="planner-days">
        {dayPlans.map((plan, dayIndex) => {
          const id = plan.day.id;
          const active = editorDay === id;
          const hasPanel = panels?.some((panel) => panel.dayId === id);
          const creating = creation?.dayId === id;
          // The same stay can be shown on both boundaries of several days.
          const highlighted =
            selected &&
            (selected.dayId === id ||
              (selected.lodging && (plan.start.includes(selected) || plan.end.includes(selected))));
          return (
            <DaySection
              key={id}
              itinerary={itinerary}
              plan={plan}
              dayIndex={dayIndex}
              dayLegs={routeLegs.get(id) ?? emptyLegs}
              pinned={
                itinerary.virtual &&
                (itineraryDragging || active || !!hasPanel || id === navigationDay || creating)
              }
              menuOpen={editing?.additions.addMenuDay === id}
              search={
                creating && creation.anchor === "day"
                  ? editing?.additions.renderCreationSearch()
                  : null
              }
              selection={active || highlighted ? selection : null}
              panels={hasPanel ? panels : undefined}
            />
          );
        })}
      </div>
      <section id="places-to-visit" ref={inboxRef} className="inbox-section">
        <button
          type="button"
          className="inbox-heading"
          onClick={() => setInboxOpen((value) => !value)}
          aria-expanded={inboxOpen}
        >
          <InboxLabel />
          <b>{inboxItems.length}</b>
        </button>
        {inboxOpen ? (
          <ItineraryList
            {...itinerary.listProps}
            selection={selection}
            panels={panels}
            dayId={null}
            items={inboxItems}
            legs={emptyLegs}
            warnings={noWarnings}
            empty={editing && <div className="day-drop-target" />}
          />
        ) : null}
      </section>
    </>
  );
  // Keep the day sections and their measured heights mounted across reconnects.
  return session ? (
    <ItineraryDragArea
      onDrop={(drop) => {
        if (!session.trip.pausedRef.current)
          session.timing.applyDayDrop(drop, data, session.editor.removeItem);
      }}
      onDragStateChange={changeDragging}
    >
      {content}
      {menu}
    </ItineraryDragArea>
  ) : (
    content
  );
}
