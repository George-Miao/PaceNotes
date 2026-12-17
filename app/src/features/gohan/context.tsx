import { createContext, useContext } from "react";
import type { GooglePlaceSelection } from "~/features/google/google";
import type { TripItem } from "~/features/trip/model";
import type { Catalog, GohanFailure, Restaurant } from "./model";

type PickRestaurant = (selection: GooglePlaceSelection, link: string) => void;

export type GohanState = {
  catalog: Catalog | null;
  byPlace: ReadonlyMap<string, Restaurant>;
  byId: ReadonlyMap<string, Restaurant>;
  generation: number;
  error: GohanFailure | null;
  loading: boolean;
  connectable: boolean;
  layerEnabled: boolean;
  saveLayer: (enabled: boolean) => void;
  refresh: () => void;
  update: (restaurant: Restaurant) => void;
  fail: (error: GohanFailure) => void;
  open: (restaurant: Restaurant, pick?: PickRestaurant) => void;
  selected: Restaurant | null;
  close: () => void;
  pick: PickRestaurant | null;
  items: readonly TripItem[];
  editable: boolean;
  subscribeDay: (listener: () => void) => () => void;
  activeDay: () => string | null;
  add: (selection: GooglePlaceSelection, link: string, dayId: string | null) => void;
  link: (itemId: string, url: string | null) => void;
  showItem: (item: TripItem) => void;
  selectGoogle: (id: string | null) => void;
};

export const GohanContext = createContext<GohanState | null>(null);

export function useGohan() {
  return useContext(GohanContext);
}

export function restaurantForItem(
  gohan: Pick<GohanState, "byPlace" | "byId"> | null,
  item: Pick<TripItem, "place" | "gohanUrl">,
): Restaurant | undefined {
  if (!gohan) return;
  const url = item.gohanUrl;
  if (!url) return item.place ? gohan.byPlace.get(item.place.placeId) : undefined;
  // An explicit link belongs to its original instance, even after a deployment change.
  const restaurant = gohan.byId.get(url.slice(url.lastIndexOf("/") + 1));
  return restaurant?.url === url ? restaurant : undefined;
}

function matchRestaurant(gohan: GohanState, placeId: string | null) {
  if (!placeId) return gohan.selected;
  const exact = gohan.byPlace.get(placeId);
  if (exact) return exact;
  // A trip can have a confirmed branch even when nobody has edited the Gohan listing.
  for (const item of gohan.items) {
    if (!item.gohanUrl || item.place?.placeId !== placeId) continue;
    const linked = restaurantForItem(gohan, item);
    if (linked && !linked.placeId) return linked;
  }
  return null;
}

export function gohanDetails(gohan: GohanState, placeId: string | null, editable: boolean) {
  const { catalog, error } = gohan;
  const restaurant = catalog && matchRestaurant(gohan, placeId);
  const canList = !!(
    editable &&
    placeId &&
    (catalog?.user || gohan.connectable) &&
    (!error || error === "connect")
  );
  const saved =
    !restaurant && placeId
      ? gohan.items.filter((item) => item.gohanUrl && item.place?.placeId === placeId)
      : [];
  if (!restaurant && !error && !canList && !saved.length) return null;
  return { restaurant, canList, saved };
}
