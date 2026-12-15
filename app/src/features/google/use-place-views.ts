import { useEffect, useRef, useState } from "react";
import { createTripText } from "~/features/trip/language";
import type { TripLanguage } from "~/features/trip/model";
import { type GooglePlaceView, resolveGooglePlace } from "./google";

const emptyPlaces = new Map<string, GooglePlaceView>();
type PlaceViews = {
  language: TripLanguage;
  places: ReadonlyMap<string, GooglePlaceView>;
  error: string | null;
};

export function useGooglePlaceViews(
  placeIds: string[],
  language: TripLanguage,
): {
  places: ReadonlyMap<string, GooglePlaceView>;
  error: string | null;
} {
  const [views, setViews] = useState<PlaceViews>();
  const requests = useRef(new Map<string, Promise<GooglePlaceView>>());
  const placeIdKey = [...new Set(placeIds.filter(Boolean))].sort().join("\u0000");

  useEffect(() => {
    let disposed = false;
    if (!placeIdKey) {
      setViews(undefined);
      return;
    }
    const uniqueIds = placeIdKey.split("\u0000");
    const load = async () => {
      const settled = await Promise.allSettled(
        uniqueIds.map((id) => {
          const key = `${language}\u0000${id}`;
          let request = requests.current.get(key);
          if (!request) {
            request = resolveGooglePlace(id, language).catch((cause) => {
              requests.current.delete(key);
              throw cause;
            });
            requests.current.set(key, request);
          }
          return request;
        }),
      );
      if (disposed) return;
      // Keep resolved stops usable while new ones load. Reordering entries does not
      // change the set of place details shared by the itinerary and map.
      const places = new Map<string, GooglePlaceView>();
      for (const result of settled) {
        if (result.status === "fulfilled") places.set(result.value.placeId, result.value);
      }
      const error = settled.some((result) => result.status === "rejected")
        ? createTripText(language)("somePlacesUnavailable")
        : null;
      setViews({ language, places, error });
    };
    void load();
    return () => {
      disposed = true;
    };
  }, [placeIdKey, language]);

  return placeIdKey && views?.language === language ? views : { places: emptyPlaces, error: null };
}
