import type { TripText } from "../trip/language";
import type { TripItem } from "../trip/model";
import type { GooglePlaceView } from "./google";

export function itemTitle(
  item: Pick<TripItem, "type" | "title" | "place">,
  places: ReadonlyMap<string, GooglePlaceView>,
  text: TripText,
): string {
  return (
    item.title || (item.place && places.get(item.place.placeId)?.displayName) || text(item.type)
  );
}
