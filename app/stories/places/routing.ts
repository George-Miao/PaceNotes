import type {
  ComputedRoute,
  MotisRouteBatch,
  MotisRouteBatchResult,
  RoutePoint,
} from "~/features/routing/model";
import type { TravelMode } from "~/features/trip/model";
import { places } from "./fixtures";
import { segment } from "./routes";

function route(
  from: Omit<RoutePoint, "placeId">,
  to: Omit<RoutePoint, "placeId">,
  mode: TravelMode,
): ComputedRoute {
  const { durationMinutes, distanceMeters, path } = segment(from, to, mode);
  return {
    durationMillis: (durationMinutes ?? 0) * 60_000,
    distanceMeters,
    geometryQuality: "approximate",
    path,
  };
}

export async function readPlannerRoutes({
  data,
}: {
  data: { legs: { from: string; to: string; mode: TravelMode }[] };
}) {
  return data.legs.map(({ from, to, mode }) => {
    const start = places.get(from);
    const end = places.get(to);
    return start && end ? route(start, end, mode) : null;
  });
}

export async function readMotisRoutes({
  data,
}: {
  data: MotisRouteBatch;
}): Promise<MotisRouteBatchResult> {
  return {
    routes: data.routes.map(({ id, from, to, departureTime }) => {
      const { durationMillis, ...ride } = route(from, to, "TRANSIT");
      const startMillis = departureTime ? Date.parse(departureTime) : Date.now();
      return {
        id,
        state: "ready",
        itineraries: [
          [{ ...ride, mode: "RAIL", startMillis, endMillis: startMillis + durationMillis }],
        ],
      };
    }),
  };
}
