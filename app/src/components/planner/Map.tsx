import { Icon } from "@iconify/react";
import downloadIcon from "@iconify-icons/lucide/download";
import searchIcon from "@iconify-icons/lucide/search";
import { lazy, Suspense, useMemo, useState } from "react";
import { addTripItemWithNextTravelMode, moveTripItem } from "~/features/collaboration/document";
import { useGohan } from "~/features/gohan/context";
import { type GooglePlaceView, resolveGooglePlace } from "~/features/google/google";
import { buildDayPlans } from "~/features/trip/day-plan";
import { itemForCreate } from "~/features/trip/model";
import { defaultTravelModeForPlacement, nearestPlaceDay } from "~/features/trip/place-placement";
import type { PlannerCreation } from "./creation";
import type { PlannerEditor } from "./editor";
import { placeReferences } from "./planner-routes";
import type { PlannerAlternatives } from "./usePlannerAlternatives";
import type { PlanData, PlannerPlan } from "./usePlannerData";
import type { PlannerSession, PlannerTrip } from "./usePlannerSession";
import type { PlannerSelection, PlannerView } from "./usePlannerView";

// The map is a deliberate lazy boundary so list planning does not load its renderer.
const TripMap = lazy(async () => {
  const module = await import("~/components/places/TripMap");
  return { default: module.TripMap };
});

const PlaceDrawer = lazy(() =>
  import("~/components/places/MapPlaceDetails").then(({ MapPlaceDetails }) => ({
    default: MapPlaceDetails,
  })),
);
const MapDownload = lazy(() => import("~/components/places/MapDownload"));

type MapEditing = {
  trip: PlannerTrip;
  session: Pick<PlannerSession, "settings">;
  editor: PlannerEditor;
  additions: Pick<PlannerCreation, "creation" | "searchPlaces" | "renderCreationSearch">;
  changeAlternative: PlannerAlternatives["changeAlternative"];
};

type MapProps = {
  visible?: boolean;
  trip: PlannerPlan;
  searchLabel: string;
  data: PlanData;
  map: PlannerView["map"];
  selection: PlannerSelection;
  editing: MapEditing | null;
};

function DownloadControl({
  trip,
  data,
  signedIn,
}: Pick<MapProps, "trip" | "data"> & { signedIn: boolean }) {
  const [open, setOpen] = useState(false);
  const { snapshot, text } = trip;
  const { orderedItems, placeViews } = data;
  const places = useMemo(() => {
    if (!open) return [];
    const ids = new Set(orderedItems.flatMap(placeReferences));
    if (!ids.size) ids.add(snapshot.destination.placeId);
    const resolved = [];
    for (const id of ids) {
      const place = placeViews.get(id);
      if (!place) return [];
      resolved.push(place);
    }
    return resolved;
  }, [open, orderedItems, placeViews, snapshot.destination.placeId]);
  return (
    <>
      <button
        type="button"
        className="secondary-button"
        aria-label={text("offlineMap")}
        title={text("offlineMap")}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Icon icon={downloadIcon} />
      </button>
      {open && (
        <Suspense fallback={null}>
          <MapDownload
            tripId={snapshot.id}
            signedIn={signedIn}
            places={places}
            onClose={() => setOpen(false)}
          />
        </Suspense>
      )}
    </>
  );
}

export function PlannerMap({
  visible = true,
  trip,
  data,
  map,
  selection,
  editing,
  searchLabel,
}: MapProps) {
  const gohan = useGohan();
  const { snapshot, displayed, choices, text } = trip;
  const {
    orderedItems,
    allItems,
    preview,
    placeViews,
    placeViewError,
    routeLegs,
    stops,
    routeData,
    transports,
  } = data;
  const { mapPlaceId, mapDayFocus, selectMapPlace } = map;
  const { selectedId, selected, stacked } = selection;
  const drawer = editing?.editor.drawer ?? null;
  const editingPlaceId = selected?.place?.placeId;
  const editingPlace = editingPlaceId ? placeViews.get(editingPlaceId) : undefined;
  const editable = editing !== null;
  const mapPlacement = useMemo(() => {
    if (!visible || !mapPlaceId || !editable) return null;
    const item = orderedItems.find(
      (candidate) =>
        candidate.type === "place" &&
        candidate.dayId !== null &&
        candidate.place?.placeId === mapPlaceId,
    );
    if (!item?.dayId) return null;
    const dayIndex = snapshot.days.findIndex((day) => day.id === item.dayId);
    return dayIndex < 0 ? null : { itemId: item.id, dayNumber: dayIndex + 1 };
  }, [visible, mapPlaceId, orderedItems, snapshot.days, editable]);
  if (!visible && !drawer && !gohan?.selected) return null;
  const actions = editing ? mapActions(editing, data, map, selection) : null;
  const editActions = actions && { placement: mapPlacement, ...actions };
  const destination = placeViews.get(snapshot.destination.placeId);
  const selectedPlaceId = drawer ? (editingPlaceId ?? null) : mapPlaceId;

  if (!visible) {
    return (
      <Suspense fallback={null}>
        <PlaceDrawer
          ref={null}
          stacked
          autoFocus
          editor={drawer}
          placeId={selectedPlaceId}
          countryHint={editingPlace?.countryCode ?? destination?.countryCode ?? null}
          editActions={editActions}
          onClose={selection.closeEditor}
        />
      </Suspense>
    );
  }

  const searchOpen = editing?.additions.creation?.anchor === "top";
  const tools = editing && (
    <>
      <DownloadControl
        key={snapshot.id}
        trip={trip}
        data={data}
        signedIn={editing.session.settings.signedIn}
      />
      <button
        type="button"
        className="secondary-button planner-search-button"
        data-place-trigger
        aria-label={searchLabel}
        title={searchLabel}
        aria-expanded={searchOpen}
        onClick={editing.additions.searchPlaces}
      >
        <Icon icon={searchIcon} />
      </button>
    </>
  );

  return (
    <section className="map-panel" aria-label={text("map")}>
      {placeViewError ? <p className="map-error">{text("somePlacesUnavailable")}</p> : null}
      <Suspense
        fallback={
          <div className="map-shell">
            <span className="spinner" />
          </div>
        }
      >
        <TripMap
          tripId={editing ? snapshot.id : null}
          tools={tools}
          search={searchOpen && editing.additions.renderCreationSearch()}
          alternatives={{
            anonymous: !editing,
            items: allItems,
            choices,
            displayed,
            days: snapshot.days,
            calendarStartHour: snapshot.calendarStartHour,
            timeZone: snapshot.timeZone,
            places: preview?.places ?? placeViews,
            previewed: preview?.options,
          }}
          destination={destination}
          transports={transports}
          stops={stops}
          routes={routeLegs}
          dayRouteStops={routeData.exportStops}
          dayFocus={mapDayFocus}
          selectedId={selectedId}
          editingPlace={editingPlace}
          stacked={stacked}
          editor={drawer}
          selectedPlaceId={selectedPlaceId}
          editActions={editActions}
          onSelectPlace={(placeId) => selectMapPlace(placeId, orderedItems)}
        />
      </Suspense>
    </section>
  );
}

function mapActions(
  { trip, changeAlternative }: MapEditing,
  { placeViews }: PlanData,
  { mapDestinationDay, selectNewPlace, setMapPlaceId }: PlannerView["map"],
  { selectedId, closeEditor }: PlannerSelection,
) {
  const { document, snapshot, displayed, owners, readDisplayed, tripLanguage } = trip;
  const addMapPlace = async (placeId: string) => {
    let targetPlace: GooglePlaceView | null = null;
    try {
      targetPlace = placeViews.get(placeId) ?? (await resolveGooglePlace(placeId, tripLanguage));
    } catch {
      // Adding the place still works when Google cannot resolve its coordinates.
    }
    if (trip.pausedRef.current) return;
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

  return { add: addMapPlace, remove: removeMapPlaceFromDay };
}
