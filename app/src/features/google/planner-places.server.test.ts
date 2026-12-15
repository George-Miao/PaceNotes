import { afterEach, expect, it, vi } from "vitest";
import { reserveGoogleRequest } from "./budget.server";
import { plannerPlaces } from "./planner-places.server";

vi.mock(import("./budget.server"), async (original) => ({
  ...(await original()),
  reserveGoogleRequest: vi.fn(() => true),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.mocked(reserveGoogleRequest).mockReset();
});

const location = { latitude: 35, longitude: 139 };

it("shares lookups across trips without mixing credentials or languages or charging for hits", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const request = vi.fn(async (url: string, init: RequestInit) => {
    const language = new URL(url).searchParams.get("languageCode");
    const key = new Headers(init.headers).get("X-Goog-Api-Key");
    return Response.json({ id: "park", location, displayName: { text: `${language}-${key}` } });
  });
  vi.stubGlobal("fetch", request);
  const lookup = (trip: string) => plannerPlaces("one", trip, "en", ["park"]);
  const expected = [{ displayName: "en-one" }];
  expect(await Promise.all([lookup("trip"), lookup("other")])).toMatchObject([expected, expected]);
  expect(await lookup("other")).toMatchObject(expected);
  expect(reserveGoogleRequest).toHaveBeenCalledExactlyOnceWith("trip");
  expect(request).toHaveBeenCalledExactlyOnceWith(
    "https://places.googleapis.com/v1/places/park?languageCode=en",
    expect.objectContaining({ redirect: "error", signal: expect.any(AbortSignal) }),
  );
  expect(await plannerPlaces("two", "trip", "en", ["park"])).toMatchObject([
    { displayName: "en-two" },
  ]);
  expect(await plannerPlaces("one", "trip", "zh-TW", ["park"])).toMatchObject([
    { displayName: "zh-TW-one" },
  ]);
  vi.setSystemTime(Date.now() + 86_400_000);
  await lookup("trip");
  expect(request).toHaveBeenCalledTimes(4);
});

it("keeps photo order, credits and HTTPS links, stripping unrequested provider fields", async () => {
  const name = "places/museum/photos/Az_-10";
  const uri = "https://example.com/profile";
  vi.stubGlobal("fetch", async () =>
    Response.json({
      id: "museum",
      displayName: { text: "Museum" },
      location,
      addressComponents: [{ types: ["country"], shortText: "jp" }],
      primaryType: "museum",
      types: ["museum", "point_of_interest"],
      photos: [
        {
          name,
          authorAttributions: [
            { displayName: "Alex", uri, photoUri: "https://example.com/avatar" },
            { displayName: "Sam", uri: "javascript:alert(1)" },
            { displayName: "Lee", uri: "http://example.com/lee" },
          ],
        },
        { name: `${name}b` },
      ],
    }),
  );
  expect(await plannerPlaces("photos", "trip", "ja", ["museum"])).toEqual([
    {
      placeId: "museum",
      displayName: "Museum",
      ...location,
      countryCode: "JP",
      primaryType: "museum",
      types: ["museum", "point_of_interest"],
      photos: [
        {
          name,
          authorAttributions: [
            { displayName: "Alex", uri },
            { displayName: "Sam", uri: null },
            { displayName: "Lee", uri: null },
          ],
        },
        { name: `${name}b`, authorAttributions: [] },
      ],
    },
  ]);
});

it("isolates failures, rejects unsafe identities and retries only misses", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: "ok", location }))
    .mockRejectedValueOnce(new Error("provider unavailable"))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ id: "other", location }))
    .mockResolvedValueOnce(Response.json({ id: "lat", location: { ...location, latitude: 91 } }))
    .mockResolvedValueOnce(Response.json({ id: "lng", location: { ...location, longitude: -181 } }))
    .mockResolvedValueOnce(
      Response.json({ id: "wrong", location, photos: [{ name: "places/other/photos/one" }] }),
    )
    .mockResolvedValueOnce(
      Response.json({ id: "path", location, photos: [{ name: "places/path/photos/../bad" }] }),
    )
    .mockResolvedValueOnce(Response.json({ id: "retry", location }));
  vi.stubGlobal("fetch", request);
  const ids = ["ok", "retry", "http", "mismatch", "lat", "lng", "wrong", "path", "../bad", "ok"];
  const ok = { placeId: "ok" };
  expect(await plannerPlaces("errors", "trip", "en", ids)).toMatchObject([
    ok,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    null,
    ok,
  ]);
  vi.mocked(reserveGoogleRequest).mockReturnValueOnce(false);
  const retry = ["ok", "retry"];
  expect(await plannerPlaces("errors", "trip", "en", retry)).toMatchObject([ok, null]);
  expect(await plannerPlaces("errors", "trip", "en", retry)).toMatchObject([
    ok,
    { placeId: "retry" },
  ]);
  expect(request).toHaveBeenCalledTimes(9);
});

it("limits simultaneous provider calls across batches and preserves order", async () => {
  let active = 0;
  let peak = 0;
  vi.stubGlobal("fetch", async (url: string) => {
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    active--;
    return Response.json({ id: new URL(url).pathname.split("/").at(-1), location });
  });
  const batch = async (prefix: string) => {
    const ids = Array.from({ length: 12 }, (_, index) => `${prefix}${index}`);
    const results = await plannerPlaces("queue", "trip", "fr", ids);
    expect(results.map((place) => place?.placeId)).toEqual(ids);
  };
  await Promise.all([batch("a"), batch("b")]);
  expect(peak).toBeLessThanOrEqual(8);
});
