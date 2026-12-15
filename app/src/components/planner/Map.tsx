import { Icon } from "@iconify/react";
import searchIcon from "@iconify-icons/lucide/search";
import { lazy, Suspense, useMemo } from "react";
import { addTripItemWithNextTravelMode, moveTripItem } from "~/features/collaboration/document";
import { type GooglePlaceView, resolveGooglePlace } from "~/features/google/google";
import { buildDayPlans } from "~/features/trip/day-plan";
import { itemForCreate } from "~/features/trip/model";
import { defaultTravelModeForPlacement, nearestPlaceDay } from "~/features/trip/place-placement";
import type { PlannerCreation } from "./creation";
import type { PlannerAlternatives } from "./usePlannerAlternatives";
import type { PlannerData } from "./usePlannerData";
import type { PlannerTrip } from "./usePlannerSession";
import type { PlannerSelection, PlannerView } from "./usePlannerView";

// The map is a deliberate lazy boundary so list planning does not load its renderer.
const TripMap = lazy(async () => {
  const module = await import("~/components/places/TripMap");
  return { default: module.TripMap };
});

export function PlannerMap({
  tripId,
  trip,
  data,
  map,
  selection,
  additions,
  changeAlternative,
}: {
  tripId: string;
  trip: PlannerTrip;
  data: PlannerData;
  map: PlannerView["map"];
  selection: Pick<PlannerSelection, "selected" | "selectedId" | "closeEditor">;
  additions: Pick<PlannerCreation, "creation" | "searchPlaces" | "renderCreationSearch">;
  changeAlternative: PlannerAlternatives["actions"]["change"];
}) {
  const { document, snapshot, displayed, choices, owners, readDisplayed, tripLanguage, text } =
    trip;
  const {
    orderedItems,
    allItems,
    placeViews,
    placeViewError,
    routeLegs,
    stops,
    routeData,
    transports,
  } = data;
  const {
    mapPlaceId,
    mapDayFocus,
    mapDestinationDay,
    selectMapPlace,
    selectNewPlace,
    setMapPlaceId,
  } = map;
  const { selectedId, selected, closeEditor } = selection;
  const { creation, searchPlaces, renderCreationSearch } = additions;
  const editingPlaceId = selected?.place?.placeId;
  const editingPlace = editingPlaceId ? placeViews.get(editingPlaceId) : undefined;
  const mapPlacement = useMemo(() => {
    if (!mapPlaceId) return null;
    const item = orderedItems.find(
      (candidate) =>
        candidate.type === "place" &&
        candidate.dayId !== null &&
        candidate.place?.placeId === mapPlaceId,
    );
    if (!item?.dayId) return null;
    const dayIndex = snapshot.days.findIndex((day) => day.id === item.dayId);
    return dayIndex < 0 ? null : { itemId: item.id, dayNumber: dayIndex + 1 };
  }, [mapPlaceId, orderedItems, snapshot.days]);

  const addMapPlace = async (placeId: string) => {
    let targetPlace: GooglePlaceView | null = null;
    try {
      targetPlace = placeViews.get(placeId) ?? (await resolveGooglePlace(placeId, tripLanguage));
    } catch {
      // Adding the place still works when Google cannot resolve its coordinates.
    }
    const latestSnapshot = readDisplayed();
    const fallbackDay = latestSnapshot.days.some((day) => day.id === mapDestinationDay.current)
      ? mapDestinationDay.current
      : null;
    const dayIds = new Set(latestSnapshot.days.map((day) => day.id));
    const candidates = targetPlace
      ? latestSnapshot.order.flatMap((id) => {
          const item = latestSnapshot.items[id];
          if (!item?.place || !item.dayId || !dayIds.has(item.dayId)) return [];
          const place = placeViews.get(item.place.placeId);
          return place
            ? [
                {
                  dayId: item.dayId,
                  latitude: place.latitude,
                  longitude: place.longitude,
                },
              ]
            : [];
        })
      : [];
    const destinationDay = targetPlace
      ? (nearestPlaceDay(targetPlace, candidates) ?? fallbackDay)
      : fallbackDay;
    const latestOrderedItems = latestSnapshot.order.flatMap((id) => {
      const orderedItem = latestSnapshot.items[id];
      return orderedItem ? [orderedItem] : [];
    });
    const destinationPlan = destinationDay
      ? buildDayPlans(
          latestOrderedItems,
          latestSnapshot.days,
          latestSnapshot.calendarStartHour,
        ).find((plan) => plan.day.id === destinationDay)
      : undefined;
    const previousItem =
      destinationPlan?.items.toReversed().find((candidate) => candidate.place) ??
      destinationPlan?.start.toReversed().find((candidate) => candidate.place);
    const previousPlace = previousItem?.place
      ? placeViews.get(previousItem.place.placeId)
      : undefined;
    const nextItem = destinationPlan?.end.find((candidate) => candidate.place);
    const nextPlace = nextItem?.place ? placeViews.get(nextItem.place.placeId) : undefined;
    const nextTravelMode =
      targetPlace && nextItem && nextPlace
        ? {
            id: nextItem.id,
            travelMode: defaultTravelModeForPlacement(
              targetPlace,
              nextPlace,
              latestSnapshot.defaultTravelMode,
            ),
          }
        : null;
    const item = itemForCreate("place", destinationDay, {
      place: { placeId },
      travelMode: targetPlace
        ? defaultTravelModeForPlacement(
            previousPlace,
            targetPlace,
            latestSnapshot.defaultTravelMode,
          )
        : latestSnapshot.defaultTravelMode,
    });
    addTripItemWithNextTravelMode(document, item, nextTravelMode, undefined, displayed);
    selectNewPlace(item, destinationDay, placeId);
  };
  const removeMapPlaceFromDay = (itemId: string) => {
    const optionId = owners.get(itemId);
    if (optionId) changeAlternative({ kind: "remove", itemId, optionId });
    else
      moveTripItem(document, itemId, null, null, snapshot.order, undefined, undefined, displayed);
    if (selectedId === itemId) closeEditor();
    else setMapPlaceId(null);
  };

  return (
    <section className="map-panel" aria-label={text("map")}>
      <div className="map-search-tools">
        <button
          type="button"
          className="secondary-button planner-search-button"
          data-place-trigger
          aria-label={text("searchGooglePlaces")}
          title={text("searchGooglePlaces")}
          aria-expanded={creation?.type === "place" && creation.anchor === "top"}
          onClick={searchPlaces}
        >
          <Icon icon={searchIcon} />
        </button>
        {creation?.anchor === "top" ? (
          <div className="map-global-search">{renderCreationSearch()}</div>
        ) : null}
      </div>
      {placeViewError ? <p className="map-error">{placeViewError}</p> : null}
      <Suspense
        fallback={
          <div className="map-shell">
            <span className="spinner" />
          </div>
        }
      >
        <TripMap
          tripId={tripId}
          alternatives={{
            items: allItems,
            choices,
            displayed,
            days: snapshot.days,
            calendarStartHour: snapshot.calendarStartHour,
            timeZone: snapshot.timeZone,
            places: placeViews,
          }}
          destination={placeViews.get(snapshot.destination.placeId)}
          transports={transports}
          stops={stops}
          routes={routeLegs}
          dayRouteStops={routeData.exportStops}
          dayFocus={mapDayFocus}
          selectedId={selectedId}
          editingPlace={editingPlace}
          selectedPlaceId={mapPlaceId}
          editActions={{
            placement: mapPlacement,
            add: addMapPlace,
            remove: removeMapPlaceFromDay,
          }}
          onSelectPlace={(placeId) => selectMapPlace(placeId, orderedItems)}
        />
      </Suspense>
    </section>
  );
}
