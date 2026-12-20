import type { RouteLeg, RoutePoint } from "~/features/routing/model";
import type { TravelMode } from "~/features/trip/model";
import { places } from "./fixtures";

type Location = { id: string } | google.maps.LatLngLiteral;

function point(location: Location) {
  if ("lat" in location) return { latitude: location.lat, longitude: location.lng };
  const view = places.get(location.id);
  if (!view) throw new RangeError("No route to this location");
  return view;
}

// Illustrate the street grid with one turn, using local distances rather than traffic data.
export function segment(
  from: Pick<RoutePoint, "latitude" | "longitude">,
  to: Pick<RoutePoint, "latitude" | "longitude">,
  mode: TravelMode,
): Pick<RouteLeg, "path" | "distanceMeters" | "durationMinutes"> {
  const distanceMeters = Math.round(
    111_000 * Math.abs(to.latitude - from.latitude) +
      91_000 * Math.abs(to.longitude - from.longitude),
  );
  return {
    distanceMeters,
    durationMinutes: Math.ceil(distanceMeters / (mode === "WALKING" ? 80 : 420)),
    path: [
      { lat: from.latitude, lng: from.longitude, altitude: 0 },
      { lat: to.latitude, lng: from.longitude, altitude: 0 },
      { lat: to.latitude, lng: to.longitude, altitude: 0 },
    ],
  };
}

async function computeRoutes({
  origin,
  destination,
  intermediates = [],
  travelMode,
}: {
  origin: Location;
  destination: Location;
  intermediates?: { location: Location }[];
  travelMode: TravelMode;
}) {
  let from = point(origin);
  const legs = [...intermediates.map((stop) => stop.location), destination].map((location) => {
    const to = point(location);
    const leg = segment(from, to, travelMode);
    from = to;
    return {
      distanceMeters: leg.distanceMeters,
      durationMillis: (leg.durationMinutes ?? 0) * 60_000,
      path: leg.path.map((position) => ({ toJSON: () => position })),
    };
  });
  return { routes: [{ ...legs[0], legs }] };
}

export async function loadRoutesLibrary() {
  return { Route: { computeRoutes }, RoutingPreference: { TRAFFIC_AWARE: "TRAFFIC_AWARE" } };
}
