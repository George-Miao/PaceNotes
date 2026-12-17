import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import type { PlannerCreation } from "~/components/planner/creation";
import type { PlannerTrip } from "~/components/planner/usePlannerSession";
import type { PlannerView } from "~/components/planner/usePlannerView";
import { updateTripItem } from "~/features/collaboration/document";
import type { TripItem } from "~/features/trip/model";
import { GohanContext, type GohanState } from "./context";
import { getCatalog } from "./gohan.functions";
import type { Catalog, GohanFailure, Restaurant, RestaurantDetail } from "./model";

const layerKey = "pacenotes-gohan-layer";

function savedLayer() {
  try {
    return z.literal("true").safeParse(localStorage.getItem(layerKey)).success;
  } catch {
    return false;
  }
}

type Snapshot = Pick<GohanState, "generation" | "loading" | "catalog" | "error">;
type Selection = {
  id: string;
  url: string;
  user: number | undefined;
  pick: GohanState["pick"];
  token: number | undefined;
};

function denied(error: GohanFailure) {
  return error === "connect" || error === "forbidden" || error === "disabled";
}

function summary(restaurant: Restaurant | RestaurantDetail): Restaurant {
  if (!("reviews" in restaurant)) return restaurant;
  const { reviews: _reviews, canEdit: _canEdit, ...place } = restaurant;
  return place;
}

function replace<T extends Restaurant>(places: T[], next: T) {
  for (const [index, old] of places.entries()) {
    if (old.id !== next.id) continue;
    for (const key in old) {
      if (old[key] !== next[key]) return places.toSpliced(index, 1, next);
    }
    return places;
  }
  return [next, ...places];
}

function indexes(catalog: Catalog | null) {
  const byId = new Map<string, Restaurant>();
  const byPlace = new Map<string, Restaurant>();
  if (catalog) {
    for (const place of catalog.places) {
      byId.set(place.id, place);
      if (place.placeId) byPlace.set(place.placeId, place);
    }
  }
  return { byId, byPlace };
}

export default function GohanProvider({
  children,
  planner,
  items,
  editing,
  connectable,
}: {
  children: ReactNode;
  planner: PlannerView;
  items: TripItem[];
  editing: { trip: PlannerTrip; additions: PlannerCreation } | null;
  connectable: boolean;
}) {
  const { map, display, navigation, selection } = planner;
  const { setMapPlaceId } = map;
  const paused = editing?.trip.paused ?? false;
  const token = editing?.additions.creation?.token;
  const serial = useRef(0);
  const [layerEnabled, setLayerEnabled] = useState(savedLayer);
  const [snapshot, setSnapshot] = useState<Snapshot>({
    generation: 0,
    loading: true,
    catalog: null,
    error: null,
  });
  const [panel, setPanel] = useState<Selection | null>(null);
  const { generation, catalog, loading } = snapshot;
  const { byId, byPlace } = useMemo(() => indexes(catalog), [catalog]);

  // Rotate synchronously: a late catalog, detail or write must not restore data after logout.
  const clear = useCallback((error: GohanFailure | null) => {
    const generation = ++serial.current;
    setPanel(null);
    setSnapshot({ generation, catalog: null, loading: false, error });
  }, []);
  const load = useCallback(
    async (reset: boolean) => {
      const generation = ++serial.current;
      if (reset) setPanel(null);
      setSnapshot((previous) => ({
        generation,
        catalog: reset ? null : previous.catalog,
        loading: true,
        error: null,
      }));
      const result = await getCatalog().catch(() => ({ ok: false, error: "unavailable" }) as const);
      if (generation !== serial.current) return;
      if (result.ok) {
        setSnapshot({ generation, catalog: result.value, loading: false, error: null });
      } else if (denied(result.error)) {
        clear(result.error);
      } else {
        setSnapshot((previous) => ({ ...previous, loading: false, error: result.error }));
      }
    },
    [clear],
  );

  useEffect(() => {
    if (paused) {
      clear(null);
      return;
    }
    let disposed = false;
    // A mount abandoned during React's effect replay must not start a second request.
    queueMicrotask(() => {
      if (!disposed) void load(true);
    });
    const changed = (event: StorageEvent) => {
      if (event.key === layerKey || event.key === null) setLayerEnabled(savedLayer());
      if (event.key === "pacenotes-gohan-changed" || event.key === null) void load(true);
    };
    const hide = () => clear(null);
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) void load(true);
    };
    window.addEventListener("storage", changed);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    return () => {
      disposed = true;
      serial.current++;
      window.removeEventListener("storage", changed);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
    };
  }, [paused, clear, load]);

  const refresh = useCallback(() => {
    if (!paused && generation === serial.current) void load(false);
  }, [paused, generation, load]);
  const fail = useCallback(
    (error: GohanFailure) => {
      if (generation === serial.current && denied(error)) clear(error);
    },
    [generation, clear],
  );
  const update = useCallback(
    (restaurant: Restaurant) => {
      if (generation !== serial.current) return;
      const next = summary(restaurant);
      setSnapshot((current) => {
        if (current.generation !== generation || !current.catalog) return current;
        const places = replace(current.catalog.places, next);
        return places === current.catalog.places
          ? current
          : {
              ...current,
              catalog: { ...current.catalog, places },
            };
      });
    },
    [generation],
  );
  const close = useCallback(() => {
    setPanel(null);
    setMapPlaceId(null);
  }, [setMapPlaceId]);

  const selected = panel ? (byId.get(panel.id) ?? null) : null;
  if (
    panel &&
    (map.mapPlaceId ||
      selected?.url !== panel.url ||
      panel.user !== catalog?.user?.id ||
      (panel.pick && panel.token !== token))
  ) {
    setPanel(null);
  }
  const showItem = (item: TripItem) => {
    if (!item.place || generation !== serial.current) return;
    setPanel(null);
    if (item.dayId && navigation.plannerContent === "expenses") {
      navigation.changePlannerContent("itinerary");
      navigation.jumpToDay(item.dayId, true);
      selection.selectItem(item.id, item.dayId);
    } else {
      map.selectNewPlace(item, item.dayId, item.place.placeId);
    }
  };
  const value: GohanState = {
    ...snapshot,
    byId,
    byPlace,
    connectable,
    layerEnabled,
    saveLayer(enabled) {
      setLayerEnabled(enabled);
      try {
        if (enabled) localStorage.setItem(layerKey, "true");
        else localStorage.removeItem(layerKey);
      } catch {
        // Keep the choice for this session if the browser blocks storage.
      }
    },
    refresh,
    fail,
    update,
    items,
    editable: editing !== null && !paused,
    selected,
    close,
    showItem,
    open(restaurant, pick) {
      if (generation !== serial.current) return;
      selection.closeEditor();
      display.setView((view) => (view === "list" ? "split" : view));
      setPanel({
        id: restaurant.id,
        url: restaurant.url,
        user: catalog?.user?.id,
        pick: pick ?? panel?.pick ?? null,
        token,
      });
    },
    pick: panel?.pick
      ? (place, url) => {
          if (generation !== serial.current || loading) return;
          close();
          panel.pick?.(place, url);
        }
      : null,
    subscribeDay: navigation.cursor.subscribe,
    activeDay() {
      if (navigation.cursor.getSnapshot().inboxActive) return null;
      const day = navigation.currentDay();
      if (editing && !editing.trip.snapshot.days.some(({ id }) => id === day)) return null;
      return day;
    },
    selectGoogle(id) {
      setPanel(null);
      map.selectMapPlace(id, items);
    },
    add(place, url, dayId) {
      if (!editing || editing.trip.pausedRef.current || generation !== serial.current) return;
      editing.additions.addRestaurant(place, url, dayId, showItem);
    },
    link(id, gohanUrl) {
      if (!editing || editing.trip.pausedRef.current || generation !== serial.current) return;
      updateTripItem(editing.trip.document, id, { gohanUrl }, editing.trip.displayed);
    },
  };
  return <GohanContext value={value}>{children}</GohanContext>;
}
