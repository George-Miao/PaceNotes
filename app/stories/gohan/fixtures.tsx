import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import { type ReactNode, useLayoutEffect, useState } from "react";
import { MapPlaceDetails } from "~/components/places/MapPlaceDetails";
import { GohanContext, type GohanState } from "~/features/gohan/context";
import type { GohanFailure, Restaurant } from "~/features/gohan/model";
import { itemForCreate, type TripItem } from "~/features/trip/model";
import { places, soba } from "../places/fixtures";
import { useEditActions } from "../places/MapPreview";
import { catalog, clearRestaurants, lunch } from "./actions";

const date = "2026-11-08";
export const visit = itemForCreate("reservation", date, {
  id: "lunch",
  title: "Lunch by the river",
  place: { placeId: soba.placeId },
  gohanUrl: lunch.url,
  startTime: "12:30",
});

type Selection = { id: string; pick: GohanState["pick"] };

export function GohanStory({
  scenario,
  children,
  picker = false,
}: {
  scenario: string;
  children: (gohan: GohanState) => ReactNode;
  picker?: boolean;
}) {
  const stacked = useMediaQuery("(max-width: 48rem)", {});
  const actions = useEditActions(scenario);
  const [restaurants, setRestaurants] = useState<Restaurant[]>(
    scenario === "Empty" ? [] : catalog.places,
  );
  const [loading, setLoading] = useState(scenario === "Loading");
  const [error, setError] = useState<GohanFailure | null>(
    scenario === "Error" ? "unavailable" : null,
  );
  const [selection, setSelection] = useState<Selection | null>(null);
  const [generation, setGeneration] = useState(0);
  const [layerEnabled, setLayer] = useState(scenario !== "Off");
  const [items, setItems] = useState<TripItem[]>(scenario === "With visits" ? [visit] : []);
  const [current, setCurrent] = useState<TripItem | null>(null);
  const [google, setGoogle] = useState<string | null>(null);
  const [cursor] = useState(() => new EventTarget());
  useLayoutEffect(() => clearRestaurants, []);
  const byId = new Map(restaurants.map((record) => [record.id, record]));
  const byPlace = new Map<string, Restaurant>();
  for (const restaurant of restaurants) {
    if (restaurant.placeId) byPlace.set(restaurant.placeId, restaurant);
  }
  const editable = scenario !== "Visitor";
  const close = () => {
    setSelection(null);
    setGoogle(null);
  };
  const gohan: GohanState = {
    catalog:
      loading || error
        ? null
        : { ...catalog, places: restaurants, user: editable ? catalog.user : null },
    byId,
    byPlace,
    generation,
    error,
    loading,
    connectable: false,
    layerEnabled,
    saveLayer: setLayer,
    refresh() {
      setGeneration((previous) => previous + 1);
      setLoading(false);
      setError(null);
      if (!restaurants.length) setRestaurants(catalog.places);
    },
    update(restaurant) {
      setRestaurants((list) => {
        const index = list.findIndex(({ id }) => id === restaurant.id);
        return index < 0 ? [restaurant, ...list] : list.toSpliced(index, 1, restaurant);
      });
    },
    fail: setError,
    open(restaurant, pick) {
      setSelection({ id: restaurant.id, pick: pick ?? null });
      setGoogle(null);
    },
    selected: selection ? (byId.get(selection.id) ?? null) : null,
    close,
    pick: selection?.pick
      ? (place, link) => {
          selection.pick?.(place, link);
          close();
        }
      : null,
    items,
    editable,
    subscribeDay(listener) {
      cursor.addEventListener("change", listener);
      return () => cursor.removeEventListener("change", listener);
    },
    activeDay: () => (current ? current.dayId : date),
    add(place, link, dayId) {
      const entry = itemForCreate("place", dayId, {
        title: places.get(place.reference.placeId)?.displayName ?? "",
        place: place.reference,
        gohanUrl: link,
      });
      setItems((list) => [...list, entry]);
    },
    link(id, gohanUrl) {
      setItems((list) => list.map((entry) => (id === entry.id ? { ...entry, gohanUrl } : entry)));
    },
    showItem(entry) {
      setCurrent(entry);
      cursor.dispatchEvent(new Event("change"));
    },
    selectGoogle: setGoogle,
  };
  return (
    <GohanContext value={gohan}>
      {children(gohan)}
      {current && (
        <output>
          {[current.dayId, current.startTime, current.title].filter(Boolean).join(" · ")}
        </output>
      )}
      {(picker || google) && (
        <MapPlaceDetails
          ref={null}
          stacked={stacked}
          editor={null}
          placeId={google}
          countryHint="JP"
          editActions={actions}
          autoFocus
          onClose={close}
        />
      )}
    </GohanContext>
  );
}
