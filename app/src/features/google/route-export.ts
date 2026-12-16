import type { MapStop, RoutePoint } from "~/features/routing/model";
import type { TravelMode } from "~/features/trip/model";

// Google Maps accepts nine waypoints between the origin and destination.
const maxLegsPerLink = 10;

export function googleMapsDayLinks(stops: readonly MapStop[]) {
  const links: { url: string; from: string; to: string }[] = [];
  let origin = stops[0];
  if (!origin) return links;

  // Merge adjacent visits to the same place, but keep later returns (e.g. to a hotel).
  const points = stops.filter((stop, index) => stop.placeId !== stops[index - 1]?.placeId);
  const mode = points[1]?.travelMode;
  const singleMode = points.every(
    (stop, index) => index === 0 || (!stop.breakBefore && stop.travelMode === mode),
  );
  let start = 0;
  while (start < points.length - 1) {
    const end = Math.min(start + maxLegsPerLink, points.length - 1);
    const destination = points[end];
    if (!destination) break;
    links.push({
      url: googleMapsRouteUrl(
        origin,
        destination,
        singleMode ? mode : undefined,
        points.slice(start + 1, end),
      ),
      from: origin.label,
      to: destination.label,
    });
    origin = destination;
    start = end;
  }
  return links;
}

export function googleMapsRouteUrl(
  origin: RoutePoint,
  destination: RoutePoint,
  mode?: TravelMode,
  waypoints?: readonly RoutePoint[],
): string {
  const parameters = new URLSearchParams({
    api: "1",
    origin: coordinates(origin),
    origin_place_id: origin.placeId,
    destination: coordinates(destination),
    destination_place_id: destination.placeId,
  });
  if (mode) parameters.set("travelmode", mode.toLowerCase());
  if (waypoints?.length) {
    parameters.set("waypoints", waypoints.map(coordinates).join("|"));
    parameters.set("waypoint_place_ids", waypoints.map((stop) => stop.placeId).join("|"));
  }
  const base = "https://www.google.com/maps/dir/?";
  const url = base + parameters.toString();
  if (url.length <= 2048) return url;

  // Long place IDs can exceed Maps' URL limit. Keep all waypoint coordinates.
  parameters.delete("waypoint_place_ids");
  return base + parameters.toString();
}

function coordinates(point: RoutePoint): string {
  return `${point.latitude},${point.longitude}`;
}
