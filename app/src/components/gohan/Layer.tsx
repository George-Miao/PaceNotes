import { lazy, Suspense, useMemo, useState } from "react";
import type { MapRuntime } from "~/components/places/TripMap";
import { Skeleton } from "~/components/ui/Skeleton";
import { type GohanState, useGohan } from "~/features/gohan/context";
import { filterRestaurants, type RestaurantFilter } from "~/features/gohan/model";
import type { MapStop } from "~/features/routing/route-legs";
import { useTripText } from "~/features/trip/language";
import styles from "./Layer.module.css";
import { type RestaurantPins, restaurantPins } from "./restaurant-pins";

const LayerTools = lazy(() => import("./LayerTools"));

export type LayerState = {
  runtime: MapRuntime;
  details: HTMLElement | null;
  gohan: GohanState;
  pins: RestaurantPins | null;
  filters: RestaurantFilter;
  setFilters: (filters: RestaurantFilter) => void;
};

export function useGohanLayer(
  runtime: MapRuntime | null,
  stops: MapStop[],
  details: HTMLElement | null,
): LayerState | null {
  const gohan = useGohan();
  const [filters, setFilters] = useState<RestaurantFilter>({});
  const catalog = gohan?.layerEnabled && runtime ? gohan.catalog : null;
  const items = gohan?.items;
  const matches = useMemo(() => {
    if (!catalog) return null;
    // A wishlist filter no longer applies after switching to public browsing.
    return filterRestaurants(
      catalog.places,
      catalog.user ? filters : { ...filters, wanted: false },
    );
  }, [catalog, filters]);
  const pins = useMemo(
    () => (matches && items ? restaurantPins(matches, stops, items) : null),
    [matches, stops, items],
  );
  if (!runtime || !gohan) return null;

  return { runtime, details, gohan, pins, filters, setFilters };
}

export function GohanLayer(layer: LayerState) {
  const text = useTripText();
  if (!layer.gohan.layerEnabled) return null;
  return (
    <div className={styles.controls} data-beside-search={layer.gohan.editable}>
      <Suspense
        fallback={
          <span
            className={`secondary-button ${styles.filter}`}
            role="status"
            aria-label={text("gohanBrowseLoading")}
          >
            <Skeleton className={styles.placeholder} />
          </span>
        }
      >
        <LayerTools {...layer} />
      </Suspense>
    </div>
  );
}
