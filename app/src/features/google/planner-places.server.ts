import { z } from "zod";
import type { TripLanguage } from "../trip/model";
import { reserveGoogleRequest } from "./budget.server";
import { googleCache } from "./cache.server";
import { type PlannerPlace, photoName } from "./planner-model";
import { googleQueue } from "./queue";

const placeIdPattern = /^[A-Za-z0-9_-]{1,255}$/;
const fieldMask = [
  "id",
  "location",
  "displayName.text",
  "addressComponents.types",
  "addressComponents.shortText",
  "primaryType",
  "types",
  "photos.name",
  "photos.authorAttributions.displayName",
  "photos.authorAttributions.uri",
].join(",");

const text = z.string().min(1).max(512);
const type = z.string().min(1).max(128);
const types = z.array(type).max(64).default([]);
const author = z.object({
  displayName: text,
  uri: z
    .url({ protocol: /^https$/, normalize: true })
    .max(2048)
    .nullable()
    .catch(null),
});
const photo = z.object({
  name: photoName,
  authorAttributions: z.array(author).max(8).default([]),
});
const placeResponse = z.object({
  id: z.string().regex(placeIdPattern),
  location: z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
  }),
  displayName: z.object({ text }).optional(),
  addressComponents: z
    .array(z.object({ types, shortText: text.optional() }))
    .max(32)
    .optional(),
  primaryType: type.optional(),
  types,
  photos: z.array(photo).max(10).default([]),
});

const cachedPlace = z.object({
  placeId: placeResponse.shape.id,
  displayName: text.nullable(),
  ...placeResponse.shape.location.shape,
  countryCode: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .nullable(),
  primaryType: type.nullable(),
  types,
  photos: placeResponse.shape.photos,
});
const places = googleCache<PlannerPlace | null>("place", cachedPlace, 2_048, 86_400_000);
const queue = googleQueue();

async function loadPlace(
  key: string,
  tripId: string,
  language: TripLanguage,
  placeId: string,
  signal: AbortSignal,
): Promise<PlannerPlace | null> {
  try {
    if (!reserveGoogleRequest(tripId)) return null;
    const response = await fetch(
      `https://places.googleapis.com/v1/places/${placeId}?languageCode=${language}`,
      {
        headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": fieldMask },
        redirect: "error",
        signal,
      },
    );
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    const result = placeResponse.safeParse(await response.json());
    if (!result.success || result.data.id !== placeId) return null;
    const place = result.data;
    // Dropping individual photos would change saved photo indices.
    if (place.photos.some((item) => !item.name.startsWith(`places/${placeId}/photos/`)))
      return null;
    const countryCode = place.addressComponents
      ?.find((component) => component.types.includes("country"))
      ?.shortText?.toUpperCase();
    return {
      placeId,
      displayName: place.displayName?.text ?? null,
      ...place.location,
      countryCode: countryCode && /^[A-Z]{2}$/.test(countryCode) ? countryCode : null,
      primaryType: place.primaryType ?? null,
      types: place.types,
      photos: place.photos,
    };
  } catch {
    return null;
  }
}

export async function plannerPlaces(
  key: string,
  tripId: string,
  language: TripLanguage,
  placeIds: readonly string[],
): Promise<(PlannerPlace | null)[]> {
  const signal = AbortSignal.timeout(8_000);
  return Promise.all(
    placeIds.map((id) =>
      placeIdPattern.test(id)
        ? places(key, `${language}\u0000${id}`, () =>
            queue(signal, () => loadPlace(key, tripId, language, id, signal)),
          )
        : null,
    ),
  );
}
