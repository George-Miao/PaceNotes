import { z } from "zod";

export const verdictSchema = z.enum(["must", "ok", "filler", "bad"]);
export type Verdict = z.infer<typeof verdictSchema>;
export const restaurantId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
export const googleId = z
  .string()
  .min(1)
  .max(255)
  .regex(/^[A-Za-z0-9_-]+$/);
const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);
const rating = z.number().min(0).max(5).nullable();
const reviewCount = z.int().nonnegative();
const tabelogUrl = z
  .url({ protocol: /^https$/, hostname: /^(?:[a-z0-9-]+\.)*tabelog\.com$/i })
  .max(2000);

export const restaurantSchema = z.object({
  id: restaurantId,
  name: z.string(),
  address: z.string().nullable(),
  area: z.string().nullable(),
  prefecture: z.string().nullable(),
  genre: z.string().nullable(),
  lat,
  lng,
  placeId: z.string().nullable(),
  googleRating: rating,
  googleReviewCount: reviewCount.nullable(),
  tabelogRating: rating,
  tabelogReviewCount: reviewCount.nullable(),
  tabelogUrl: z.string().nullable(),
  verdict: verdictSchema.nullable(),
  reviewCount,
  wanted: z.boolean(),
  url: z.string(),
});
export type Restaurant = z.infer<typeof restaurantSchema>;
export const detailSchema = restaurantSchema.extend({
  canEdit: z.boolean(),
  reviews: z.array(
    z.object({
      id: restaurantId,
      author: z.string(),
      mine: z.boolean(),
      verdict: verdictSchema.nullable(),
      body: z.string(),
      createdAt: z.int(),
      photos: z.array(z.string()),
    }),
  ),
});
export type RestaurantDetail = z.infer<typeof detailSchema>;
export const listingSchema = z.strictObject({
  placeId: googleId,
  name: z.string().trim().min(1).max(120),
  lat,
  lng,
  genre: z.string().trim().min(1).max(60).optional(),
  tabelogUrl: tabelogUrl.optional(),
});
export type Listing = z.infer<typeof listingSchema>;
export const filterSchema = z.strictObject({
  query: z.string().trim().max(300).optional(),
  genre: z.string().trim().max(120).optional(),
  verdict: verdictSchema.optional(),
  wanted: z.boolean().optional(),
});
export type RestaurantFilter = z.infer<typeof filterSchema>;
export type Catalog = {
  origin: string;
  user: { id: number; name: string } | null;
  places: Restaurant[];
};
export type GohanFailure =
  | "disabled"
  | "connect"
  | "forbidden"
  | "unavailable"
  | "quota"
  | "invalid"
  | "conflict"
  | "uncertain"
  | "missing";
export type GohanResult<T> = { ok: true; value: T } | { ok: false; error: GohanFailure };

function normalized(value: string) {
  return value.normalize("NFKC").trim().toLowerCase();
}

export function filterRestaurants(places: Restaurant[], filters: RestaurantFilter): Restaurant[] {
  const query = normalized(filters.query ?? "");
  const { genre, verdict, wanted } = filters;
  if (!query && !genre && !verdict && !wanted) return places;
  return places.filter(
    (place) =>
      (!wanted || place.wanted) &&
      (!genre || place.genre === genre) &&
      (!verdict || place.verdict === verdict) &&
      (!query ||
        [place.name, place.genre, place.address, place.area, place.prefecture].some(
          (value) => value && normalized(value).includes(query),
        )),
  );
}
