import { z } from "zod";
import {
  googleId,
  type Restaurant,
  type RestaurantDetail,
  restaurantId,
  restaurantSchema,
  verdictSchema,
} from "./model";
import { type GohanAccess, origin } from "./upstream.server";

// Only proxy a configured Gohan object's relative path, never an arbitrary image URL.
export const photoPath = z
  .string()
  .regex(/^\/photos\/-?\d{1,20}\/[a-z0-9_-]{1,128}\.(?:jpg|jpeg|png|webp|avif|gif|heic)$/i);
const storedLink = z
  .url({ protocol: /^https?$/, hostname: /^(?:[a-z0-9-]+\.)*tabelog\.com$/i })
  .nullable()
  .catch(null);
const { name, address, area, prefecture, genre, lat, lng, reviewCount } = restaurantSchema.shape;
const sourceCount = reviewCount.nullable().default(null);
export const summary = z.object({
  id: restaurantId,
  name,
  address,
  area,
  prefecture,
  genre,
  lat,
  lng,
  google_place_id: googleId.nullish(),
  google_rating: restaurantSchema.shape.googleRating,
  google_count: sourceCount,
  tabelog_rating: restaurantSchema.shape.tabelogRating,
  tabelog_count: sourceCount,
  tabelog_url: storedLink,
  created_by: z.int().nullable(),
  verdict: verdictSchema.nullable(),
  review_count: reviewCount,
  want_by: z.array(z.int()),
});
export const detail = summary.extend({
  reviews: z.array(
    z.object({
      id: restaurantId,
      verdict: verdictSchema.nullable(),
      body: z.string(),
      created_at: z.int(),
      user: z.object({ id: z.int(), name: z.string() }),
      photos: z.array(z.object({ url: photoPath })),
    }),
  ),
});

export function restaurant(
  place: z.infer<typeof summary>,
  site: string,
  userId: number | undefined,
): Restaurant {
  return {
    id: place.id,
    name: place.name,
    address: place.address,
    area: place.area,
    prefecture: place.prefecture,
    genre: place.genre,
    lat: place.lat,
    lng: place.lng,
    placeId: place.google_place_id ?? null,
    googleRating: place.google_rating,
    googleReviewCount: place.google_count,
    tabelogRating: place.tabelog_rating,
    tabelogReviewCount: place.tabelog_count,
    tabelogUrl: place.tabelog_url,
    verdict: place.verdict,
    reviewCount: place.review_count,
    wanted: userId !== undefined && place.want_by.includes(userId),
    url: `${site}/p/${place.id}`,
  };
}

export function details(
  place: z.infer<typeof detail>,
  access: GohanAccess | null,
  admin = false,
): RestaurantDetail {
  const id = access?.user.id;
  return {
    ...restaurant(place, origin(), id),
    canEdit: !!access && (admin || place.created_by === id),
    reviews: place.reviews.map((review) => ({
      id: review.id,
      author: review.user.name,
      mine: review.user.id === id,
      verdict: review.verdict,
      body: review.body,
      createdAt: review.created_at,
      photos: review.photos.map((photo) => `/gohan${photo.url}`),
    })),
  };
}
