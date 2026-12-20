import type { GooglePlaceView } from "~/features/google/google";
import gardenImage from "../media/garden.svg?no-inline";
import sobaImage from "../media/soba.svg?no-inline";
import teaImage from "../media/tea.svg?no-inline";

export const landscape = {
  url: gardenImage,
  authorAttributions: [{ displayName: "Akira", uri: null }],
};
export const noodles = {
  url: sobaImage,
  authorAttributions: [{ displayName: "Jun", uri: null }],
};
export const matcha = {
  url: teaImage,
  authorAttributions: [{ displayName: "Mae", uri: null }],
};

// Synthetic listings and illustrations, not persisted provider content.
function place(
  placeId: string,
  displayName: string,
  latitude: number,
  longitude: number,
  primaryType: string,
  address: string,
  photos: (typeof landscape)[] = [],
) {
  return {
    placeId,
    displayName,
    latitude,
    longitude,
    countryCode: "JP",
    primaryType,
    types: [primaryType],
    photos,
    address,
  } satisfies GooglePlaceView & { address: string };
}

export const kyoto = place("kyoto", "Kyoto", 35.006, 135.767, "locality", "Kyoto, Japan", [
  landscape,
]);
export const garden = place(
  "garden",
  "Kyoto Lantern Garden",
  35.018,
  135.751,
  "garden",
  "Nijō, Kyoto",
  [landscape, matcha],
);
export const soba = place(
  "soba",
  "Kawa Soba",
  35.009,
  135.766,
  "soba_noodle_restaurant",
  "7 Yanagi Lane, Kyoto",
  [noodles, matcha, landscape],
);
export const inn = place("inn", "Hinoki Inn", 35.002, 135.78, "lodging", "Gion, Kyoto", [
  landscape,
  matcha,
]);
export const station = place(
  "station",
  "Kyoto Station",
  34.986,
  135.758,
  "train_station",
  "Shimogyō, Kyoto",
);
export const tea = place("tea", "Mori Tea Room", 35.013, 135.757, "tea_house", "Nijō, Kyoto", [
  matcha,
  landscape,
]);
export const bakery = place("bakery", "Komugi Bakery", 35.001, 135.767, "bakery", "Shijō, Kyoto");
export const bridge = place(
  "bridge",
  "Willow Bridge",
  35.004,
  135.772,
  "bridge",
  "Kamo River, Kyoto",
  [landscape],
);
export const places = new Map(
  [kyoto, garden, soba, inn, station, tea, bakery, bridge].map((view) => [view.placeId, view]),
);
