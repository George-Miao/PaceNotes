import { z } from "zod";

import { ExternalError } from "../external/contract";
import { googleCache } from "./cache.server";
import { googleServerKey } from "./key.server";

const api = "https://places.googleapis.com/v1/places";

function serverKey() {
  const key = googleServerKey();
  if (!key)
    throw new ExternalError("PROVIDER_UNAVAILABLE", "Google Places server key is not configured");
  return key;
}

async function googleRequest(
  key: string,
  url: string,
  init: RequestInit,
  fieldMask: string,
): Promise<unknown> {
  try {
    const response = await fetch(url, {
      ...init,
      headers: {
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": fieldMask,
        ...(init.headers ?? {}),
      },
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error("Google Places request failed");
    return await response.json();
  } catch {
    // Do not send the provider URL, credential, or response body to clients.
    throw new ExternalError("PROVIDER_UNAVAILABLE", "Google Places is unavailable");
  }
}

const placeSearchResponse = z.strictObject({
  places: z
    .array(
      z
        .object({
          id: z.string().min(1),
          displayName: z.object({ text: z.string().min(1) }),
          formattedAddress: z.string().optional(),
        })
        .transform((place) => ({
          placeId: place.id,
          displayName: place.displayName.text,
          formattedAddress: place.formattedAddress ?? null,
        })),
    )
    .default([]),
});
const zoneResponse = z.object({ timeZone: z.object({ id: z.string().refine(validTimeZone) }) });
const dayMs = 86_400_000;
const searches = googleCache(
  "search",
  z.object({
    places: z.array(
      z.object({
        placeId: z.string(),
        displayName: z.string(),
        formattedAddress: z.string().nullable(),
      }),
    ),
  }),
  512,
  dayMs,
);
const zones = googleCache("zone", zoneResponse.shape.timeZone.shape.id, 2048, 7 * dayMs);

export async function searchPlaces(query: string, language?: string) {
  const key = serverKey();
  const body = JSON.stringify({
    textQuery: query,
    ...(language ? { languageCode: language } : {}),
  });
  return searches(key, body, async () => {
    const data = await googleRequest(
      key,
      `${api}:searchText`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body },
      "places.id,places.displayName,places.formattedAddress",
    );
    const parsed = placeSearchResponse.safeParse(data);
    if (!parsed.success)
      throw new ExternalError("PROVIDER_UNAVAILABLE", "Google Places returned invalid search data");
    return parsed.data;
  });
}

export async function destinationTimeZone(placeId: string): Promise<string> {
  const key = serverKey();
  const url = `${api}/${encodeURIComponent(placeId)}`;
  return zones(key, url, async () => {
    const data = await googleRequest(key, url, { method: "GET" }, "timeZone");
    const parsed = zoneResponse.safeParse(data);
    if (!parsed.success)
      throw new ExternalError("PROVIDER_UNAVAILABLE", "The destination time zone is unavailable");
    return parsed.data.timeZone.id;
  });
}

export function validTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
