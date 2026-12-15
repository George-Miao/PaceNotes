import { afterEach, expect, it, vi } from "vitest";
import { destinationTimeZone, searchPlaces } from "./places.server";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("coalesces and reuses IANA zones by destination and credential", async () => {
  vi.stubEnv("GOOGLE_MAPS_SERVER_API_KEY", "test-server-key");
  const request = vi.fn(async (_url: unknown, init: RequestInit) => {
    expect((init.headers as Record<string, string>)["X-Goog-FieldMask"]).toBe("timeZone");
    return new Response(JSON.stringify({ timeZone: { id: "Asia/Tokyo", version: "2027a" } }));
  });
  vi.stubGlobal("fetch", request);
  const zone = () => destinationTimeZone("test-place-id");
  expect(await Promise.all([zone(), zone()])).toEqual(["Asia/Tokyo", "Asia/Tokyo"]);
  expect(await zone()).toBe("Asia/Tokyo");
  expect(request).toHaveBeenCalledTimes(1);
  await destinationTimeZone("another-place");
  vi.stubEnv("GOOGLE_MAPS_SERVER_API_KEY", "new-key");
  await zone();
  expect(request).toHaveBeenCalledTimes(3);
});

it("shares repeated searches without mixing queries, languages or credentials", async () => {
  vi.stubEnv("GOOGLE_MAPS_SERVER_API_KEY", "search-key");
  const request = vi.fn(async (_url: string, init: RequestInit) => {
    const { textQuery, languageCode } = JSON.parse(String(init.body));
    return Response.json({
      places: [{ id: textQuery, displayName: { text: languageCode ?? "default" } }],
    });
  });
  vi.stubGlobal("fetch", request);
  const search = () => searchPlaces("station", "en");
  const result = { places: [{ placeId: "station", displayName: "en", formattedAddress: null }] };
  expect(await Promise.all([search(), search()])).toEqual([result, result]);
  expect(await search()).toEqual(result);
  expect(request).toHaveBeenCalledTimes(1);
  expect((await searchPlaces("station", "ja")).places[0]?.displayName).toBe("ja");
  expect((await searchPlaces("station")).places[0]?.displayName).toBe("default");
  expect((await searchPlaces("museum", "en")).places[0]?.placeId).toBe("museum");
  vi.stubEnv("GOOGLE_MAPS_SERVER_API_KEY", "rotated-key");
  await search();
  vi.stubEnv("GOOGLE_MAPS_SERVER_API_KEY", "");
  await expect(search()).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
  expect(request).toHaveBeenCalledTimes(5);
});

it("expires even a frequently reused empty result", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubEnv("GOOGLE_MAPS_SERVER_API_KEY", "empty-key");
  const request = vi.fn(async () => Response.json({}));
  vi.stubGlobal("fetch", request);
  await searchPlaces("empty");
  vi.setSystemTime(Date.now() + 12 * 3_600_000);
  expect(await searchPlaces("empty")).toEqual({ places: [] });
  expect(request).toHaveBeenCalledTimes(1);
  vi.setSystemTime(Date.now() + 12 * 3_600_000);
  await searchPlaces("empty");
  expect(request).toHaveBeenCalledTimes(2);
});

it("retries after malformed time zones, invalid search data and HTTP errors", async () => {
  vi.stubEnv("GOOGLE_MAPS_SERVER_API_KEY", "retry-key");
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ timeZone: { id: "Bad/Zone" } }))
    .mockResolvedValueOnce(Response.json({ timeZone: { id: "Asia/Tokyo" } }))
    .mockResolvedValueOnce(Response.json({ places: [null] }))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ places: [] }));
  vi.stubGlobal("fetch", request);
  await expect(destinationTimeZone("test-place-id")).rejects.toMatchObject({
    code: "PROVIDER_UNAVAILABLE",
  });
  expect(await destinationTimeZone("test-place-id")).toBe("Asia/Tokyo");
  await expect(searchPlaces("test query")).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
  await expect(searchPlaces("test query")).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
  expect(await searchPlaces("test query")).toEqual({ places: [] });
  expect(request).toHaveBeenCalledTimes(5);
});
