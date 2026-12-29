import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import OfflineMap from "~/components/places/OfflineMap";
import type { MapStop } from "~/features/routing/model";
import { dayColor } from "~/features/trip/day-colors";
import { bridge, garden, inn, kyoto, soba } from "./fixtures";
import { savedMap } from "./saved-map";

const places = [garden, soba, bridge, inn];
const stops: MapStop[] = places.map((place, index) => {
  const day = dayColor(Math.floor(index / 2));
  return {
    id: place.placeId,
    placeId: place.placeId,
    label: place.displayName,
    index: index + 1,
    latitude: place.latitude,
    longitude: place.longitude,
    countryCode: place.countryCode,
    color: day.background,
    textColor: day.text,
    travelMode: "WALKING",
  };
});

function Preview() {
  const [focus, setFocus] = useState<MapStop[] | null>(null);
  return (
    <div style={{ height: "100dvh" }}>
      <OfflineMap
        map={savedMap}
        stops={stops}
        destination={kyoto}
        focus={focus}
        selectedPlaceId={focus?.[0]?.placeId ?? null}
        onSelect={(stop) => setFocus([stop])}
      />
    </div>
  );
}

export default {
  title: "Views/Offline map",
  render: () => <Preview />,
} satisfies Meta;

export const Example = { name: "Offline map" };
