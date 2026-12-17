import { Icon } from "@iconify/react";
import utensilsIcon from "@iconify-icons/lucide/utensils";
import { lazy, Suspense, useMemo, useState } from "react";
import { z } from "zod";
import type { MapRuntime } from "~/components/places/TripMap";
import { type GohanState, useGohan } from "~/features/gohan/context";
import { filterRestaurants, type RestaurantFilter } from "~/features/gohan/model";
import type { MapStop } from "~/features/routing/route-legs";
import { useTripText } from "~/features/trip/language";
import styles from "./Layer.module.css";
import { type RestaurantPins, restaurantPins } from "./restaurant-pins";

const LayerTools = lazy(() => import("./LayerTools"));
const preference = "pacenotes-gohan-layer";

function remembered() {
  try {
    return z.literal("true").safeParse(localStorage.getItem(preference)).success;
  } catch {
    return false;
  }
}

export type LayerState = {
  runtime: MapRuntime;
  gohan: GohanState;
  enabled: boolean;
  toggle: () => void;
  pins: RestaurantPins | null;
  filters: RestaurantFilter;
  setFilters: (filters: RestaurantFilter) => void;
};

export function useGohanLayer(runtime: MapRuntime | null, stops: MapStop[]): LayerState | null {
  const gohan = useGohan();
  const [enabled, setEnabled] = useState(() => !!gohan && remembered());
  const [filters, setFilters] = useState<RestaurantFilter>({});
  const catalog = enabled && runtime ? gohan?.catalog : null;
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

  function toggle() {
    setEnabled(!enabled);
    try {
      if (enabled) localStorage.removeItem(preference);
      else localStorage.setItem(preference, "true");
    } catch {
      // Still usable when this device blocks storage.
    }
  }

  return { runtime, gohan, enabled, toggle, pins, filters, setFilters };
}

export function GohanLayer(layer: LayerState) {
  const text = useTripText();
  const { enabled, toggle, gohan } = layer;
  return (
    <div className={styles.controls} data-beside-search={gohan.editable}>
      <button
        type="button"
        className={`${enabled ? "primary-button" : "secondary-button"} ${styles.toggle}`}
        aria-pressed={enabled}
        aria-label={text("gohanLayer")}
        title={text("gohanLayer")}
        onClick={toggle}
      >
        <Icon icon={utensilsIcon} />
      </button>
      {enabled ? (
        <Suspense
          fallback={
            <span className="spinner" role="status" aria-label={text("gohanBrowseLoading")} />
          }
        >
          <LayerTools {...layer} />
        </Suspense>
      ) : null}
    </div>
  );
}
