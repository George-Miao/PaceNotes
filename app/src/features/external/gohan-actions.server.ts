import { withLiveTrip } from "../../sync/hocuspocus";
import { readTripDocument } from "../collaboration/document";
import { grantedGohan } from "../gohan/connection.server";
import { filterRestaurants, type Restaurant } from "../gohan/model";
import {
  addGohanRestaurant,
  GohanError,
  getGohanCatalog,
  getGohanRestaurant,
  setGohanWanted,
} from "../gohan/service.server";
import { googleServerKey } from "../google/key.server";
import { plannerPlaces } from "../google/planner-places.server";
import type { TripLanguage } from "../trip/model";
import { placeDistanceMeters } from "../trip/place-placement";
import { ExternalError } from "./contract";
import type { Input } from "./live-actions.server";
import type { ExternalContext, GohanRequest } from "./service.server";
import { currentItem, itinerary, pageOf, version } from "./state.server";

function search(places: Restaurant[], input: Input<"gohan.search">) {
  const { limit = 25, cursor, near, placeId, ...filters } = input;
  let matches = filterRestaurants(places, filters);
  if (placeId) matches = matches.filter((place) => place.placeId === placeId);
  const scope =
    cursor || matches.length > limit ? `gohan:${version({ filters, placeId, near })}` : "gohan";
  if (!near) {
    const { records, nextCursor } = pageOf(matches, scope, limit, cursor);
    return { places: records, nextCursor };
  }
  const center = { latitude: near.lat, longitude: near.lng };
  const nearby: { id: string; place: Restaurant; distance: number }[] = [];
  for (const place of matches) {
    const distance = placeDistanceMeters(center, { latitude: place.lat, longitude: place.lng });
    if (distance <= (near.radiusMeters ?? 1_000)) nearby.push({ id: place.id, place, distance });
  }
  nearby.sort((a, b) => a.distance - b.distance);
  const { records, nextCursor } = pageOf(nearby, scope, limit, cursor);
  return {
    places: records.map(({ place, distance }) => ({
      ...place,
      distanceMeters: Math.round(distance),
    })),
    nextCursor,
  };
}

type Stop = {
  link: string | null | undefined;
  placeId: string | undefined;
  language: TripLanguage | null;
};

function readStop(tripId: string, { itemId, displayed }: Input<"gohan.nearItem">): Promise<Stop> {
  return withLiveTrip(tripId, async ({ document }) => {
    if (!document) throw new ExternalError("NOT_FOUND", "Trip not found");
    const route = itinerary(readTripDocument(document), displayed);
    const { current } = currentItem(route, itemId);
    if (!current) throw new ExternalError("NOT_FOUND", "Item not found");
    const placeId = current.place?.placeId;
    const link = current.gohanUrl;
    if (!placeId && !link) {
      throw new ExternalError("INVALID_PARAMS", "Choose a stop with a Google place or Gohan link");
    }
    return { link, placeId, language: route.snapshot.tripLanguage };
  });
}

async function stopLocation(
  tripId: string,
  { link, placeId, language }: Stop,
  places: Restaurant[],
) {
  // Match only against the current catalog. Never fetch a URL supplied by a trip editor.
  const match =
    (link && places.find((place) => place.url === link)) ||
    (placeId && places.find((place) => place.placeId === placeId));
  if (match) return { lat: match.lat, lng: match.lng };
  if (!placeId)
    throw new ExternalError("NOT_FOUND", "The linked restaurant is not in this catalog");
  const key = googleServerKey();
  if (!key)
    throw new ExternalError("PROVIDER_UNAVAILABLE", "The stop needs Google Places server access");
  const [place] = await plannerPlaces(key, tripId, language ?? "en", [placeId]);
  if (!place) throw new ExternalError("PROVIDER_UNAVAILABLE", "The stop location is unavailable");
  return { lat: place.latitude, lng: place.longitude };
}

export async function executeGohan(
  { method, input }: GohanRequest,
  grantId: string,
  { tripId }: ExternalContext,
) {
  const access = await grantedGohan(grantId);
  switch (method) {
    case "gohan.search":
      return search((await getGohanCatalog(access)).places, input);
    case "gohan.nearItem": {
      if (!tripId) throw new ExternalError("FORBIDDEN", "A trip ID is required");
      const stop = await readStop(tripId, input);
      const { places } = await getGohanCatalog(access);
      const location = await stopLocation(tripId, stop, places);
      const { radiusMeters, itemId: _itemId, displayed: _displayed, ...filters } = input;
      return search(places, { ...filters, near: { ...location, radiusMeters } });
    }
    case "gohan.get":
      return getGohanRestaurant(access, input.id);
    case "gohan.add":
      return addGohanRestaurant(access, input);
    case "gohan.setWanted":
      return setGohanWanted(access, input.id, input.wanted);
  }
}

export function externalGohanError(error: unknown): ExternalError {
  if (error instanceof GohanError) {
    switch (error.code) {
      case "disabled":
      case "connect":
      case "forbidden":
        return new ExternalError("FORBIDDEN", "Check your account's Gohan connection");
      case "missing":
        return new ExternalError("NOT_FOUND", "Gohan record not found");
      case "invalid":
        return new ExternalError("INVALID_PARAMS", "Invalid Gohan request");
      case "conflict":
        return new ExternalError("CONFLICT", "Conflicting Gohan request", {
          current: null,
          version: null,
        });
      case "quota":
        return new ExternalError("RATE_LIMIT", "Gohan quota reached");
      case "uncertain":
        return new ExternalError(
          "PROVIDER_UNAVAILABLE",
          "Gohan could not confirm the change. Check the restaurant before trying again.",
          { status: "uncertain", retryable: false },
        );
    }
  }
  // Never forward provider errors, including details from invalid provider responses.
  return new ExternalError("PROVIDER_UNAVAILABLE", "Gohan is unavailable");
}
