import type { ComputedRoute, MapStop } from "~/features/routing/model";
import { languageTag } from "~/features/trip/language";
import type { TripLanguage } from "~/features/trip/model";
import { loadPlacesLibrary, loadRoutesLibrary } from "./google";

export type GoogleRouteAdapter = {
  compute: (
    from: MapStop,
    to: MapStop,
    departureTime: Date | undefined,
    intermediates: readonly MapStop[],
  ) => Promise<ComputedRoute[]>;
};

function routeData(route: google.maps.routes.Route | google.maps.routes.RouteLeg): ComputedRoute {
  const path = route.path?.map((point) => point.toJSON()) ?? [];
  return {
    durationMillis: route.durationMillis ?? 0,
    distanceMeters: route.distanceMeters ?? null,
    geometryQuality: path.length > 0 ? "detailed" : "approximate",
    path,
  };
}

export async function computeGoogleWalk(
  from: google.maps.LatLngLiteral,
  to: google.maps.LatLngLiteral,
  language: TripLanguage,
): Promise<ComputedRoute | null> {
  const { Route } = await loadRoutesLibrary(language);
  const response = await Route.computeRoutes({
    origin: { lat: from.lat, lng: from.lng },
    destination: { lat: to.lat, lng: to.lng },
    travelMode: "WALKING",
    language: languageTag(language),
    fields: ["path", "durationMillis", "distanceMeters"],
  });
  const walk = response.routes?.[0];
  if (!walk?.durationMillis || !walk.path || walk.path.length < 2) return null;
  return routeData(walk);
}

export async function createGoogleRouteAdapter(
  language: TripLanguage,
): Promise<GoogleRouteAdapter> {
  const [routesLibrary, placesLibrary] = await Promise.all([
    loadRoutesLibrary(language),
    loadPlacesLibrary(language),
  ]);

  return {
    compute: async (from, to, departureTime, intermediates) => {
      const response = await routesLibrary.Route.computeRoutes({
        origin: routeLocation(placesLibrary, from, language),
        destination: routeLocation(placesLibrary, to, language),
        ...(intermediates.length && {
          intermediates: intermediates.map((stop) => ({
            location: routeLocation(placesLibrary, stop, language),
          })),
        }),
        travelMode: to.travelMode,
        ...(departureTime ? { departureTime } : {}),
        ...(departureTime && to.travelMode === "DRIVING"
          ? { routingPreference: routesLibrary.RoutingPreference.TRAFFIC_AWARE }
          : {}),
        language: languageTag(language),
        fields: intermediates.length ? ["legs"] : ["path", "durationMillis", "distanceMeters"],
      });
      const route = response.routes?.[0];
      if (intermediates.length) {
        const legs = route?.legs;
        if (!legs || legs.some((leg) => leg.durationMillis === null)) return [];
        return legs.map(routeData);
      }
      if (route) return [routeData(route)];
      if (to.travelMode !== "TRANSIT") return [];

      const directions = await new routesLibrary.DirectionsService().route({
        origin: directionsLocation(from),
        destination: directionsLocation(to),
        travelMode: routesLibrary.TravelMode.TRANSIT,
        ...(departureTime ? { transitOptions: { departureTime } } : {}),
      });
      const fallbackRoute = directions.routes[0];
      const fallbackLeg = fallbackRoute?.legs[0];
      if (!fallbackRoute || !fallbackLeg) throw new Error("No transit route returned");
      const path = fallbackRoute.overview_path.map((point) => ({
        lat: point.lat(),
        lng: point.lng(),
        altitude: 0,
      }));
      return [
        {
          durationMillis: (fallbackLeg.duration?.value ?? 0) * 1_000,
          distanceMeters: fallbackLeg.distance?.value ?? null,
          geometryQuality: path.length > 0 ? "detailed" : "approximate",
          path,
        },
      ];
    },
  };
}

function routeLocation(
  library: google.maps.PlacesLibrary,
  stop: MapStop,
  language: TripLanguage,
): google.maps.routes.Waypoint["location"] {
  return stop.placeId
    ? new library.Place({ id: stop.placeId, requestedLanguage: languageTag(language) })
    : { lat: stop.latitude, lng: stop.longitude };
}

function directionsLocation(stop: MapStop): google.maps.Place | google.maps.LatLngLiteral {
  return stop.placeId ? { placeId: stop.placeId } : { lat: stop.latitude, lng: stop.longitude };
}
