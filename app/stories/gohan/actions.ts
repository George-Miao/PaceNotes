import type { Catalog, GohanResult, Listing, RestaurantDetail } from "~/features/gohan/model";
import { bakery, matcha, noodles, soba, tea } from "../places/fixtures";

const origin = "https://gohan.example";
export const member = { id: 21, name: "Mae" };

function restaurant(id: string, listing: Listing): RestaurantDetail {
  return {
    id,
    url: `${origin}/p/${id}`,
    name: listing.name,
    placeId: listing.placeId,
    lat: listing.lat,
    lng: listing.lng,
    address: null,
    area: null,
    prefecture: "Kyoto",
    genre: listing.genre ?? null,
    googleRating: null,
    googleReviewCount: null,
    tabelogRating: null,
    tabelogReviewCount: null,
    tabelogUrl: listing.tabelogUrl ?? null,
    verdict: null,
    reviewCount: 0,
    wanted: false,
    canEdit: true,
    reviews: [],
  };
}

function venue(place: typeof soba, genre: string) {
  return {
    ...restaurant(`kyoto-${place.placeId}`, {
      name: place.displayName,
      lat: place.latitude,
      lng: place.longitude,
      placeId: place.placeId,
      genre,
    }),
    address: place.address,
  };
}

export const lunch: RestaurantDetail = {
  ...venue(soba, "Soba"),
  area: "Nakagyō",
  googleRating: 4.6,
  googleReviewCount: 1528,
  tabelogRating: 3.7,
  tabelogReviewCount: 63,
  verdict: "must",
  reviewCount: 2,
  wanted: true,
  reviews: [
    {
      id: "autumn",
      author: "Mae",
      mine: true,
      verdict: "must",
      body: "Go early for a window seat. The cold noodles come with a pot of warm dipping broth.",
      createdAt: 1786359600,
      photos: [noodles.url, matcha.url],
    },
    {
      id: "spring",
      author: "青木",
      mine: false,
      verdict: "ok",
      body: "手打ちのそばと季節の天ぷらがおすすめです。\nLast orders at 14:30.",
      createdAt: 1774825200,
      photos: [],
    },
  ],
};
export const teaRoom = venue(tea, "Tea house");
export const unlinked: RestaurantDetail = { ...venue(bakery, "Bakery"), placeId: null };
export const catalog: Catalog = { origin, user: member, places: [lunch, teaRoom, unlinked] };

// Keep writes transient, including when another preview opens this same venue.
const defaults = [lunch, teaRoom, unlinked];
const changes = new Map<string, RestaurantDetail>();
export function clearRestaurants() {
  changes.clear();
}

export async function getCatalog(): Promise<GohanResult<Catalog>> {
  const places = new Map(defaults.map((record) => [record.id, record]));
  for (const [id, record] of changes) places.set(id, record);
  return { ok: true, value: { ...catalog, places: [...places.values()] } };
}

export async function getRestaurant({
  data: { id },
}: {
  data: { id: string };
}): Promise<GohanResult<RestaurantDetail>> {
  const value = changes.get(id) ?? defaults.find((entry) => entry.id === id);
  return value ? { ok: true, value } : { ok: false, error: "missing" };
}

async function save(id: string, update: Partial<RestaurantDetail>) {
  const result = await getRestaurant({ data: { id } });
  if (!result.ok) return result;
  const value = { ...result.value, ...update };
  changes.set(id, value);
  return { ok: true, value } as const;
}

export function setWanted({ data }: { data: { id: string; wanted: boolean } }) {
  return save(data.id, { wanted: data.wanted });
}

export function matchRestaurant({ data }: { data: { id: string; placeId: string } }) {
  return save(data.id, { placeId: data.placeId });
}

export async function addRestaurant({
  data,
}: {
  data: Listing;
}): Promise<GohanResult<{ restaurant: RestaurantDetail; created: boolean }>> {
  const id = `kyoto-${data.placeId}`;
  const found = await getRestaurant({ data: { id } });
  const value = found.ok ? found.value : restaurant(id, data);
  changes.set(id, value);
  return { ok: true, value: { restaurant: value, created: !found.ok } };
}
