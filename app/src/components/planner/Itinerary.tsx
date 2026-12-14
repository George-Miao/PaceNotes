import { Icon } from "@iconify/react";
import calendarIcon from "@iconify-icons/lucide/calendar";
import calendarDeleteIcon from "@iconify-icons/lucide/calendar-x-2";
import eyeIcon from "@iconify-icons/lucide/eye";
import plusIcon from "@iconify-icons/lucide/plus";
import routeIcon from "@iconify-icons/lucide/route";
import triangleAlertIcon from "@iconify-icons/lucide/triangle-alert";
import { lazy, useMemo, useState } from "react";
import { selectorsForDay } from "~/components/alternatives/useAlternatives";
import { addTripDay, deleteTripDay, updateTripItem } from "~/features/collaboration/document";
import { buildDayRouteExport, type DayRouteExportReason } from "~/features/google/route-export";
import type { MapStop, RouteLeg } from "~/features/routing/route-legs";
import { rangeImpact } from "~/features/trip/alternatives";
import { createTripText, useUiLanguage } from "~/features/trip/language";
import type { TravelMode, TripItem, TripLanguage } from "~/features/trip/model";
import type { PlannerCreation } from "./creation";
import { DayAddControl } from "./DayAddControl";
import { DayLabel } from "./DayLabel";
import type { PlannerEditor } from "./editor";
import { ItineraryDay } from "./ItineraryDay";
import type { PlannerAlternatives } from "./usePlannerAlternatives";
import type { PlannerData } from "./usePlannerData";
import type { PlannerSchedule } from "./usePlannerSchedule";
import type { PlannerTrip } from "./usePlannerSession";
import type { PlannerNavigation } from "./usePlannerView";

const noWarnings = new Map<string, string[]>();
const emptyLegs: RouteLeg[] = [];
const emptyStops: MapStop[] = [];

// Calendar and expense links do not need the itinerary drag and drop runtime.
const ItineraryDragArea = lazy(() =>
  import("./ItineraryList").then(({ ItineraryDragArea }) => ({ default: ItineraryDragArea })),
);
const ItineraryList = lazy(() =>
  import("./ItineraryList").then(({ ItineraryList }) => ({ default: ItineraryList })),
);

export function PlannerItinerary({
  trip,
  data,
  navigation,
  editor,
  additions,
  alternatives,
  timing,
  focusDayRoute,
}: {
  trip: PlannerTrip;
  data: PlannerData;
  navigation: PlannerNavigation;
  editor: PlannerEditor;
  additions: PlannerCreation;
  alternatives: Pick<PlannerAlternatives, "renderSelectors" | "actions">;
  timing: Pick<PlannerSchedule, "applyDayDrop" | "moveVisible">;
  focusDayRoute: (dayId: string) => void;
}) {
  const uiLanguage = useUiLanguage();
  const { document, snapshot, canonicalSnapshot, choices, displayed, owners, text } = trip;
  const { allItems, dayPlans, inboxItems, routeData, routeLegs, placeViews } = data;
  const {
    navigationDay,
    setActiveDay,
    setNavigationDay,
    resetDayJump,
    inboxRef,
    inboxOpen,
    setInboxOpen,
  } = navigation;
  const {
    selected,
    selectedId,
    editorDay,
    selectItem,
    closeEditor,
    removeItem,
    renderEditorAfter,
  } = editor;
  const { creation, addMenuDay, setAddMenuDay, cancelCreation, addDayItem, renderCreationSearch } =
    additions;
  const { renderSelectors, actions } = alternatives;
  const { applyDayDrop, moveVisible } = timing;
  const [itineraryDragging, setItineraryDragging] = useState(false);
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
  const virtual = snapshot.order.length > 60;

  const removeDay = (dayId: string, count: number) => {
    const first = dayId === snapshot.startDate;
    if (!first && dayId !== snapshot.endDate) return;
    const neighbor = first ? snapshot.days[1] : snapshot.days.at(-2);
    if (!neighbor) return;
    const impact = rangeImpact(
      canonicalSnapshot,
      first ? neighbor.id : snapshot.startDate,
      first ? snapshot.endDate : neighbor.id,
    );
    const message = text("deleteDayConfirm", { count: choices.length ? impact.inboxCount : count });
    if (
      !confirm(
        impact.options.length
          ? `${message}\n${text("alternativeDayImpact", { options: impact.options.join(", ") })}`
          : message,
      )
    )
      return;
    resetDayJump();
    cancelCreation();
    setAddMenuDay(null);
    deleteTripDay(document, dayId);
    setNavigationDay(null);
    setActiveDay(snapshot.days.find((day) => day.id !== dayId)?.id ?? null);
    closeEditor();
  };
  const addDayAtEdge = (edge: "before" | "after") => {
    const date = addTripDay(document, edge);
    if (!date) return;
    cancelCreation();
    setAddMenuDay(null);
    setNavigationDay(null);
    setActiveDay(date);
    closeEditor();
  };

  const listProps = {
    places: placeViews,
    distanceUnit: snapshot.distanceUnit,
    selectedId,
    onDelete: removeItem,
    onTravelMode: (id: string, travelMode: TravelMode) =>
      updateTripItem(document, id, { travelMode }, displayed),
  };
  return (
    <ItineraryDragArea
      onDrop={(drop) => applyDayDrop(drop, data, removeItem)}
      onDragStateChange={setItineraryDragging}
    >
      <div className="planner-days">
        {dayPlans.map((plan, dayIndex) => {
          const dateLabel = dateFormat.format(new Date(`${plan.day.date}T00:00:00Z`));
          const editing = selected && selected.dayId !== null && editorDay === plan.day.id;
          const count = plan.items.length + plan.start.length + plan.end.length;
          const itemCount =
            plan.items.length + new Set([...plan.start, ...plan.end].map((item) => item.id)).size;
          const dayLegs = routeLegs.get(plan.day.id) ?? emptyLegs;
          const dayRoute = buildDayRouteExport(
            routeData.exportStops.get(plan.day.id) ?? emptyStops,
            dayLegs,
          );
          return (
            <ItineraryDay
              key={plan.day.id}
              plan={plan}
              legs={dayLegs}
              label={dateLabel}
              timeZone={snapshot.timeZone}
              calendarStartHour={snapshot.calendarStartHour}
              virtual={virtual}
              pinned={
                itineraryDragging ||
                Boolean(editing) ||
                plan.day.id === navigationDay ||
                creation?.dayId === plan.day.id
              }
              heading={
                <>
                  <header className="day-heading">
                    <h2>
                      <DayLabel date={plan.day.date} index={dayIndex}>
                        {dateLabel}
                      </DayLabel>
                      {dayIndex < dayPlans.length - 1 && plan.end.length === 0 ? (
                        <small className="missing-lodging">
                          <Icon
                            className="missing-lodging-icon"
                            icon={triangleAlertIcon}
                            aria-hidden="true"
                          />
                          {text("noLodging")}
                        </small>
                      ) : null}
                    </h2>
                    <div className="day-actions">
                      <b>{itemCount}</b>
                      <button
                        type="button"
                        className="icon-button day-map-focus"
                        aria-label={text("showDayRouteOnMap", { date: dateLabel })}
                        title={text("showDayRouteOnMap", { date: dateLabel })}
                        disabled={(routeData.exportStops.get(plan.day.id)?.length ?? 0) === 0}
                        onClick={() => focusDayRoute(plan.day.id)}
                      >
                        <Icon icon={eyeIcon} />
                      </button>
                      {dayRoute.url ? (
                        <a
                          className="icon-button day-route-export"
                          href={dayRoute.url}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={text("openDayGoogleMaps")}
                        >
                          <Icon icon={routeIcon} />
                        </a>
                      ) : (
                        <button
                          type="button"
                          className="icon-button day-route-export"
                          aria-disabled="true"
                          aria-label={dayRouteDisabledText(
                            uiLanguage,
                            dayRoute.reason ?? "routes-unavailable",
                          )}
                        >
                          <Icon icon={routeIcon} />
                        </button>
                      )}
                      {dayIndex === 0 ? (
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={text("addDayBefore", { date: dateLabel })}
                          disabled={snapshot.days.length >= 30}
                          onClick={() => addDayAtEdge("before")}
                        >
                          <Icon icon={plusIcon} />
                        </button>
                      ) : null}
                      {dayIndex === snapshot.days.length - 1 ? (
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={text("addDayAfter", { date: dateLabel })}
                          disabled={snapshot.days.length >= 30}
                          onClick={() => addDayAtEdge("after")}
                        >
                          <Icon icon={plusIcon} />
                        </button>
                      ) : null}
                      {dayIndex === 0 || dayIndex === snapshot.days.length - 1 ? (
                        <button
                          type="button"
                          className="icon-button danger-icon"
                          aria-label={text("deleteDay", { date: dateLabel })}
                          disabled={snapshot.days.length <= 1}
                          onClick={() => removeDay(plan.day.id, itemCount)}
                        >
                          <Icon icon={calendarDeleteIcon} />
                        </button>
                      ) : null}
                      <DayAddControl
                        dayLabel={dateLabel}
                        menuOpen={addMenuDay === plan.day.id}
                        onMenuOpenChange={(open) => {
                          setAddMenuDay(open ? plan.day.id : null);
                          if (open) cancelCreation();
                        }}
                        onPlace={() => addDayItem("place", plan.day.id)}
                        onAdd={(type) => addDayItem(type, plan.day.id)}
                        onAlternative={() => actions.open({ kind: "new", dayId: plan.day.id })}
                      />
                    </div>
                  </header>
                  {creation?.anchor === "day" && creation.dayId === plan.day.id
                    ? renderCreationSearch()
                    : null}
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
                const before = (item: TripItem) =>
                  renderSelectors(selectors?.get(item.id), plan.day.id);
                const dayOrder = [
                  ...plan.start.map((item) => `${item.id}:start`),
                  ...plan.items.map((item) => item.id),
                  ...plan.end.map((item) => `${item.id}:end`),
                ];
                const firstItem = plan.items[0];
                const firstEnd = plan.end[0];
                const firstVisibleRouteId =
                  firstItem?.id ?? (firstEnd ? `${firstEnd.id}:end` : null);
                const hasLeadingTransportLeg =
                  firstVisibleRouteId !== null &&
                  dayLegs.some(
                    (leg) => leg.toId === firstVisibleRouteId && !dayOrder.includes(leg.fromId),
                  );
                return (
                  <>
                    {!count && renderSelectors(selectors?.get(""), plan.day.id)}
                    <ItineraryList
                      {...listProps}
                      droppableId={`day:${plan.day.id}:start`}
                      owners={owners}
                      renderBefore={before}
                      boundary="start"
                      endpointMode={
                        routeData.predecessorDayIds.has(plan.day.id)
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
                      onSelect={(id) => selectItem(id, plan.day.id, "start")}
                      renderAfter={(item) => renderEditorAfter(item, plan.day.id, "start")}
                    />
                    <ItineraryList
                      {...listProps}
                      droppableId={`day:${plan.day.id}`}
                      owners={owners}
                      renderBefore={before}
                      items={plan.items}
                      order={dayOrder}
                      legs={dayLegs}
                      warnings={warnings}
                      onSelect={(id) => selectItem(id, plan.day.id)}
                      renderAfter={(item) => renderEditorAfter(item, plan.day.id)}
                      onMove={(id, delta) => moveVisible(id, delta, plan.items)}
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
                        ) : (
                          <div
                            className={`day-drop-target${plan.end.length > 0 ? " day-drop-target-compact" : ""}`}
                          />
                        )
                      }
                    />
                    <ItineraryList
                      {...listProps}
                      droppableId={`day:${plan.day.id}:end`}
                      owners={owners}
                      renderBefore={(item) => (plan.start.includes(item) ? null : before(item))}
                      boundary="end"
                      items={plan.end}
                      boundaryDate={plan.day.date}
                      order={dayOrder}
                      legs={dayLegs}
                      warnings={noWarnings}
                      onSelect={(id) => selectItem(id, plan.day.id, "end")}
                      renderAfter={(item) => renderEditorAfter(item, plan.day.id, "end")}
                    />
                    {count > 0 && renderSelectors(selectors?.get(""), plan.day.id)}
                  </>
                );
              }}
            </ItineraryDay>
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
          <span>{text("placesToVisit")}</span>
          <b>{inboxItems.length}</b>
        </button>
        {inboxOpen ? (
          <ItineraryList
            {...listProps}
            droppableId="inbox"
            items={inboxItems}
            legs={[]}
            warnings={noWarnings}
            onSelect={(id) => selectItem(id, null)}
            renderAfter={(item) => renderEditorAfter(item, null)}
            empty={<div className="day-drop-target" />}
            onMove={(id, delta) => moveVisible(id, delta, inboxItems)}
          />
        ) : null}
      </section>
    </ItineraryDragArea>
  );
}

function dayRouteDisabledText(language: TripLanguage, reason: DayRouteExportReason): string {
  const text = createTripText(language);
  if (reason === "not-enough-places") return text("dayRouteFewPlaces");
  if (reason === "open-gap") return text("dayRouteGap");
  if (reason === "mixed-modes") return text("dayRouteMixedModes");
  return text("dayRouteUnavailable");
}
