import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import { useState } from "react";
import type { MapEditActions } from "~/components/places/MapPlaceDetails";
import { TripMap } from "~/components/places/TripMap";
import { useGohan } from "~/features/gohan/context";
import { RouteCacheProvider } from "~/features/routing/context";
import type { MapStop, MapTransport, RouteLeg } from "~/features/routing/model";
import { dayColor } from "~/features/trip/day-colors";
import { bridge, garden, inn, kyoto, soba, station } from "./fixtures";
import { segment } from "./routes";

const day = dayColor(0);
const stops: MapStop[] = [garden, soba, bridge, inn].map((place, index) => ({
  id: `stop-${index}`,
  placeId: place.placeId,
  index: index + 1,
  label: place.displayName,
  color: day.background,
  textColor: day.text,
  travelMode: "WALKING",
  countryCode: place.countryCode,
  latitude: place.latitude,
  longitude: place.longitude,
}));
const grouped = stops.map((stop) =>
  stop.placeId === bridge.placeId
    ? { ...stop, latitude: soba.latitude + 0.00025, longitude: soba.longitude }
    : stop,
);
const legs: RouteLeg[] = [];
for (const [index, to] of stops.entries()) {
  const from = stops[index - 1];
  if (!from) continue;
  legs.push({
    from,
    to,
    fromId: from.id,
    toId: to.id,
    state: "ready",
    color: day.background,
    mode: to.travelMode,
    geometryQuality: "detailed",
    ...segment(from, to, to.travelMode),
  });
}
const routes = new Map([["2026-11-08", legs]]);
const dayStops = new Map([["2026-11-08", stops]]);
const transports: MapTransport[] = [
  { id: "arrival", label: "Train", color: dayColor(1).background, from: station, to: garden },
];
const noStops: MapStop[] = [];
const noTransport: MapTransport[] = [];
const noRoutes = new Map<string, RouteLeg[]>();

export function useEditActions(scenario: string): MapEditActions | null {
  const [placed, setPlaced] = useState(scenario === "On itinerary");
  return scenario === "Visitor"
    ? null
    : {
        placement: placed ? { itemId: "lunch", dayNumber: 1 } : null,
        async add() {
          setPlaced(true);
        },
        remove() {
          setPlaced(false);
        },
      };
}

export function MapPreview({ scenario }: { scenario: string }) {
  const stacked = useMediaQuery("(max-width: 48rem)", {});
  const [selected, setSelected] = useState<string | null>(
    scenario === "Details" ? soba.placeId : null,
  );
  const gohan = useGohan();
  const actions = useEditActions(scenario);
  const empty = scenario === "Empty";
  return (
    <RouteCacheProvider>
      <div
        style={{ height: "100%" }}
        data-map-unavailable={scenario === "Error" && !gohan ? "" : undefined}
      >
        <TripMap
          tripId={null}
          destination={kyoto}
          stops={empty ? noStops : scenario === "Grouped" ? grouped : stops}
          transports={scenario === "Arrival" ? transports : noTransport}
          routes={empty || scenario === "Grouped" ? noRoutes : routes}
          dayRouteStops={dayStops}
          dayFocus={null}
          selectedId={null}
          editingPlace={undefined}
          selectedPlaceId={gohan?.selected ? null : selected}
          stacked={stacked}
          editActions={gohan?.selected ? actions : null}
          onSelectPlace={(placeId) => {
            gohan?.close();
            setSelected(placeId);
          }}
        />
      </div>
    </RouteCacheProvider>
  );
}
