import { type ComponentProps, useState } from "react";
import { DayHeading, useDayActions } from "~/components/planner/DayControls";
import { ItineraryDragArea, ItineraryList } from "~/components/planner/ItineraryList";
import { PlannerMap } from "~/components/planner/Map";
import { buildScheduleWarnings } from "~/components/planner/planner-schedule";
import { useEntryMenu } from "~/components/planner/useEntryMenu";
import { updateTripItem } from "~/features/collaboration/document";
import type { TravelMode } from "~/features/trip/model";
import type { Sample } from "./TripComponents";

export function Entries({
  sample,
  scenario,
  heading = false,
  dayId,
}: {
  sample: Sample;
  scenario: string;
  heading?: boolean;
  dayId?: string;
}) {
  const { trip, navigation, selection, editing, data, alternatives, map, focusDayRoute } = sample;
  const { editor, additions, timing } = editing;
  const { snapshot, text } = trip;
  const [dragging, setDragging] = useState(false);
  const readOnly = scenario === "Read-only";
  const { openMenu, menu } = useEntryMenu(readOnly ? null : editing, data);
  const actions = useDayActions(editing, navigation, alternatives.actions.open, focusDayRoute);
  const plans = data.dayPlans;
  const plan =
    plans.find(({ day }) => day.id === (selection.editorDay ?? dayId)) ??
    (scenario === "Last day" ? plans.at(-1) : plans[0]);
  if (!plan) return null;
  const { day } = plan;
  const lodging = scenario === "Lodging" && plan.end.length > 0;
  const inbox = selection.selected ? selection.editorDay === null : scenario === "Inbox";
  const items = inbox ? data.inboxItems : lodging ? plan.end : plan.items;
  const legs = inbox ? [] : (data.routeLegs.get(day.id) ?? []);
  const entryActions = {
    openMenu,
    prepareEditor: editor.prepareEditor,
    onTravelMode: (id: string, travelMode: TravelMode) =>
      updateTripItem(trip.document, id, { travelMode }, trip.displayed),
  };
  const list = {
    dayId: inbox ? null : day.id,
    boundaryDate: day.date,
    places: data.placeViews,
    stopsByPlace: data.stopsByPlace,
    legs,
    distanceUnit: snapshot.distanceUnit,
    timeZone: snapshot.timeZone,
    warnings: buildScheduleWarnings(
      items,
      legs,
      day.date,
      snapshot.timeZone,
      "en",
      snapshot.calendarStartHour,
    ),
    selection,
    editing: readOnly ? null : entryActions,
    panels: editor.panels,
    onSelect: (_, item, id, boundary) => selection.selectItem(item.id, id, boundary),
  } satisfies Omit<ComponentProps<typeof ItineraryList>, "items">;
  const cards = (
    <>
      {heading && <ItineraryList {...list} items={plan.start} boundary="start" />}
      <ItineraryList
        {...list}
        items={items}
        boundary={lodging ? "end" : null}
        empty={<span className="day-empty">{text("noItems")}</span>}
      />
      {heading && <ItineraryList {...list} items={plan.end} boundary="end" />}
    </>
  );
  return (
    <div
      className="planner-days"
      data-map-scope
      style={{ maxWidth: "42rem", background: "var(--surface-raised)" }}
    >
      <section className="day-section" aria-busy={dragging}>
        {heading && (
          <DayHeading
            day={day}
            dayIndex={plans.indexOf(plan)}
            dayCount={plans.length}
            dayLabel={new Intl.DateTimeFormat("en", {
              weekday: "long",
              month: "long",
              day: "numeric",
              timeZone: "UTC",
            }).format(new Date(day.date))}
            missingLodging={!plan.end.length}
            itemCount={items.length + new Set([...plan.start, ...plan.end]).size}
            stops={data.routeData.exportStops.get(day.id)}
            actions={actions}
            editable={!readOnly}
            menuOpen={additions.addMenuDay === day.id}
          />
        )}
        {additions.creation && additions.renderCreationSearch()}
        {readOnly ? (
          cards
        ) : (
          <ItineraryDragArea
            onDrop={(drop) => timing.applyDayDrop(drop, data, editor.removeItem)}
            onDragStateChange={setDragging}
          >
            {cards}
          </ItineraryDragArea>
        )}
      </section>
      {menu}
      {map.mapDayFocus && (
        <div style={{ display: "grid", height: "22rem" }}>
          <PlannerMap
            trip={trip}
            data={data}
            map={map}
            selection={selection}
            editing={null}
            searchLabel={text("searchGooglePlaces")}
          />
        </div>
      )}
    </div>
  );
}
