import type { Restaurant } from "~/features/gohan/model";
import type { MapStop } from "~/features/routing/route-legs";
import type { ItineraryItem } from "~/features/trip/model";

export type RestaurantPins = {
  badges: ReadonlyMap<MapStop, Restaurant>;
  discoveries: ReadonlySet<Restaurant>;
};

export function restaurantPins(
  restaurants: readonly Restaurant[],
  stops: readonly MapStop[],
  items: readonly Pick<ItineraryItem, "place" | "gohanUrl">[],
): RestaurantPins {
  // Only merge with an actual map pin, not a stop still waiting for its Google position.
  const byPlace = new Map(stops.map((stop) => [stop.placeId, stop]));
  const byLink = new Map<string, MapStop>();
  for (const item of items) {
    if (!item.gohanUrl || !item.place) continue;
    const stop = byPlace.get(item.place.placeId);
    if (stop) byLink.set(item.gohanUrl, stop);
  }

  const badges = new Map<MapStop, Restaurant>();
  const discoveries = new Set<Restaurant>();
  for (const restaurant of restaurants) {
    // Compare whole URLs: separate Gohan instances can reuse a restaurant ID.
    const linked = byLink.get(restaurant.url);
    const stop = linked ?? (restaurant.placeId && byPlace.get(restaurant.placeId));
    if (!stop) discoveries.add(restaurant);
    else if (linked || !badges.has(stop)) badges.set(stop, restaurant);
  }
  return { badges, discoveries };
}
