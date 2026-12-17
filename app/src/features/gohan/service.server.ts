import { z } from "zod";
import { type Catalog, type Listing, type RestaurantDetail, restaurantId } from "./model";
import { detail, details, restaurant, summary } from "./records.server";
import { api, type GohanAccess, GohanError, member, origin } from "./upstream.server";

export { type GohanAccess, GohanError } from "./upstream.server";

export async function verifyGohanToken(token: string) {
  return (await member(token)).user;
}

async function identity(access: GohanAccess | null) {
  if (!access) return null;
  const result = await member(access.token);
  if (result.user.id !== access.user.id) throw new GohanError("connect");
  return result;
}

const list = z.object({ places: z.array(summary).max(5000) });
export async function getGohanCatalog(access: GohanAccess | null): Promise<Catalog> {
  const site = origin();
  const user = (await identity(access))?.user ?? null;
  const { places } = await api(access?.token ?? null, "/api/places", list);
  return { origin: site, user, places: places.map((place) => restaurant(place, site, user?.id)) };
}

function path(id: string) {
  if (!restaurantId.safeParse(id).success) throw new GohanError("invalid");
  return `/api/places/${id}`;
}

export async function getGohanRestaurant(
  access: GohanAccess | null,
  id: string,
): Promise<RestaurantDetail> {
  const [place, actor] = await Promise.all([
    api(access?.token ?? null, path(id), detail),
    identity(access),
  ]);
  if (place.id !== id) throw new GohanError("unavailable");
  return details(place, access, actor?.admin);
}

export async function addGohanRestaurant(access: GohanAccess, input: Listing) {
  const { name, lat, lng, genre, placeId, tabelogUrl } = input;
  const { place, created } = await api(
    access.token,
    "/api/places",
    z.object({ place: detail, created: z.boolean() }),
    {
      method: "POST",
      body: { name, lat, lng, genre, google_place_id: placeId, tabelog_url: tabelogUrl },
    },
  );
  // Gohan can return an existing venue by name and distance. Never PATCH it here.
  return { restaurant: details(place, access), created };
}

export async function setGohanWanted(access: GohanAccess, id: string, wanted: boolean) {
  const place = await api(access.token, `${path(id)}/want`, detail, {
    method: wanted ? "PUT" : "DELETE",
  });
  if (place.id !== id) throw new GohanError("uncertain");
  return details(place, access);
}

export async function matchGohanRestaurant(access: GohanAccess, id: string, placeId: string) {
  // The upstream API has no conditional PATCH. Refuse a stale browser's correction
  // if another member has already supplied the ID, even if they chose the same one.
  const current = await getGohanRestaurant(access, id);
  if (!current.canEdit) throw new GohanError("forbidden");
  if (current.placeId) throw new GohanError("conflict");
  const place = await api(access.token, path(id), detail, {
    method: "PATCH",
    body: {
      google_place_id: placeId,
      google_url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(current.name)}&query_place_id=${encodeURIComponent(placeId)}`,
    },
  });
  if (place.id !== id || place.google_place_id !== placeId) throw new GohanError("conflict");
  return details(place, access, true);
}
