import { useEffect, useState } from "react";
import { createTripText } from "~/features/trip/language";
import type { TripLanguage } from "~/features/trip/model";
import { type GooglePlaceView, resolvePlannerPlaces } from "./google";
import { useGoogleTripId } from "./use-google-trip-id";

export function useTripTitle(
  title: string,
  destinationPlaceId: string,
  language: TripLanguage,
  recentId?: string,
): string {
  const tripId = useGoogleTripId(recentId);
  const [destination, setDestination] = useState<GooglePlaceView | null>(null);

  useEffect(() => {
    if (title || !destinationPlaceId) return;
    let disposed = false;
    const load = async () => {
      try {
        const place = await resolvePlannerPlaces([destinationPlaceId], language, tripId)[0];
        if (!disposed && place) setDestination(place);
      } catch {
        if (!disposed) setDestination(null);
      }
    };
    void load();
    return () => {
      disposed = true;
    };
  }, [title, destinationPlaceId, language, tripId]);

  if (title) return title;
  return destination?.placeId === destinationPlaceId && destination.displayName
    ? createTripText(language)("tripTo", { place: destination.displayName })
    : "PaceNotes";
}
