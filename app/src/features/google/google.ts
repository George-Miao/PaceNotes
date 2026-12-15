import { importLibrary, setOptions } from "@googlemaps/js-api-loader";
import { readPublicConfig } from "../config/public-config";
import { languageTag } from "../trip/language";
import type { TripLanguage } from "../trip/model";
import { readPlannerPlaces } from "./planner.functions";

let configured = false;
let configuredLanguage: TripLanguage | undefined;
let placeLibraryPromise: Promise<google.maps.PlacesLibrary> | undefined;
let mapsLibraryPromise: Promise<google.maps.MapsLibrary> | undefined;
let markerLibraryPromise: Promise<google.maps.MarkerLibrary> | undefined;
let routesLibraryPromise: Promise<google.maps.RoutesLibrary> | undefined;

function configureGoogle(language: TripLanguage): void {
  if (configured) return;
  const key = readPublicConfig().googleMapsApiKey;
  if (!key) throw new Error("GOOGLE_MAPS_API_KEY is required");
  setOptions({ key, v: "weekly", language: languageTag(language) });
  configuredLanguage = language;
  configured = true;
}

export function loadPlacesLibrary(language: TripLanguage): Promise<google.maps.PlacesLibrary> {
  configureGoogle(language);
  placeLibraryPromise ??= importLibrary("places");
  return placeLibraryPromise;
}

export function loadMapsLibrary(language: TripLanguage): Promise<google.maps.MapsLibrary> {
  configureGoogle(language);
  mapsLibraryPromise ??= importLibrary("maps");
  return mapsLibraryPromise;
}

export function loadMarkerLibrary(language: TripLanguage): Promise<google.maps.MarkerLibrary> {
  configureGoogle(language);
  markerLibraryPromise ??= importLibrary("marker");
  return markerLibraryPromise;
}

export function loadRoutesLibrary(language: TripLanguage): Promise<google.maps.RoutesLibrary> {
  configureGoogle(language);
  routesLibraryPromise ??= importLibrary("routes");
  return routesLibraryPromise;
}

export function googleLibraryLanguage(): TripLanguage | undefined {
  return configuredLanguage;
}

export type GooglePlaceSelection = {
  reference: { placeId: string };
  location: { latitude: number; longitude: number };
};

export type PlacePhoto =
  | google.maps.places.Photo
  | {
      url: string;
      authorAttributions: { displayName: string; uri: string | null }[];
    };

export type GooglePlaceView = {
  placeId: string;
  displayName: string | null;
  latitude: number;
  longitude: number;
  countryCode: string | null;
  primaryType: string | null;
  types: readonly string[];
  photos?: readonly PlacePhoto[];
};

// Keep the original prediction's session when fetching details. The picker, trip
// title, editor and map all consume the same fields without a second lookup.
export async function readGooglePlaceSelection(
  place: google.maps.places.Place,
  language: TripLanguage,
): Promise<GooglePlaceSelection> {
  if (!place.id) throw new Error("Google did not return a place ID");
  const view = await resolveGooglePlace(place.id, language, place);
  return {
    reference: { placeId: view.placeId },
    location: { latitude: view.latitude, longitude: view.longitude },
  };
}

const places = new Map<string, Promise<GooglePlaceView>>();
const maximumPlaces = 1_024;

// A server photo handle belongs to a trip. Never reuse it for a different trip.
// A new, not-yet-synced autocomplete selection already has a browser result.
export function resolvePlannerPlaces(
  ids: string[],
  language: TripLanguage,
  tripId: string | undefined,
) {
  if (!tripId) return ids.map((id) => resolveGooglePlace(id, language));
  const prefix = `${tripId}:${language}\u0000`;
  let batch: string[] = [];
  let result: Promise<ReadonlyMap<string, GooglePlaceView> | null> | undefined;
  const requests = ids.map((id) => {
    const key = prefix + id;
    const cached = cachedPlace(key) ?? cachedPlace(`${language}\u0000${id}`);
    if (cached) return cached;
    if (!result || batch.length === 500) {
      batch = [];
      result = requestPlaces(tripId, language, batch);
    }
    batch.push(id);
    const request = result.then((views) => views?.get(id) ?? resolveGooglePlace(id, language));
    rememberPlace(key, request);
    return request;
  });
  return requests;
}

async function requestPlaces(tripId: string, language: TripLanguage, ids: string[]) {
  // Finish collecting the batch before the server function serializes the request.
  await Promise.resolve();
  const views = await readPlannerPlaces({ data: { tripId, language, ids } }).catch(() => null);
  return views ? new Map(views.map((view) => [view.placeId, view])) : null;
}

function cachedPlace(key: string) {
  const existing = places.get(key);
  if (existing) {
    places.delete(key);
    places.set(key, existing);
  }
  return existing;
}

function rememberPlace(key: string, request: Promise<GooglePlaceView>) {
  if (places.size >= maximumPlaces) {
    const oldest = places.keys().next().value;
    if (oldest !== undefined) places.delete(oldest);
  }
  places.set(key, request);
  void request.catch(() => {
    if (places.get(key) === request) places.delete(key);
  });
}

export function resolveGooglePlace(
  placeId: string,
  language: TripLanguage,
  prediction?: google.maps.places.Place,
): Promise<GooglePlaceView> {
  const key = `${language}\u0000${placeId}`;
  const existing = cachedPlace(key);
  if (existing) return existing;
  const request = fetchPlace(placeId, language, prediction);
  rememberPlace(key, request);
  return request;
}

async function fetchPlace(
  placeId: string,
  language: TripLanguage,
  prediction?: google.maps.places.Place,
): Promise<GooglePlaceView> {
  let place = prediction;
  if (!place) {
    const { Place } = await loadPlacesLibrary(language);
    place = new Place({ id: placeId, requestedLanguage: languageTag(language) });
  }
  await place.fetchFields({
    fields: [
      "id",
      "location",
      "displayName",
      "addressComponents",
      "primaryType",
      "types",
      "photos",
    ],
  });
  if (!place.location) throw new Error("Google did not return a place location");
  const photos = place.photos;
  const countryCode =
    place.addressComponents
      ?.find((component) => component.types.includes("country"))
      ?.shortText?.toUpperCase() ?? null;
  return {
    placeId,
    displayName: place.displayName ?? null,
    latitude: place.location.lat(),
    longitude: place.location.lng(),
    countryCode: countryCode?.match(/^[A-Z]{2}$/) ? countryCode : null,
    primaryType: place.primaryType ?? null,
    types: place.types ?? [],
    ...(photos ? { photos } : {}),
  };
}

export type PlaceSelectionEvent = Event & {
  placePrediction: {
    toPlace(): google.maps.places.Place;
  };
};
