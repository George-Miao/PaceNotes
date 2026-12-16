import { crc32 } from "node:zlib";
import { afterEach, expect, it, vi } from "vitest";
import { decodePolyline } from "../routing/motis.server";
import { placement } from "../trip/alternatives";
import { dayColor } from "../trip/day-colors";
import { itemForCreate } from "../trip/model";
import { tripPreview } from "../trip/preview.server";
import { previewMap } from "./preview-map.server";
import { type MapPlan, mapPlanSchema, previewMapPlan } from "./preview-plan.server";

const day = "2027-01-03";
const next = "2027-01-04";
const view = {
  title: "Snow trip",
  tripLanguage: "en",
  days: [day, next].map((date) => ({ id: date, date })),
  calendarStartHour: 6,
  timeZone: "Asia/Tokyo",
  destinationPlaceId: "city",
} as const;
const place = (id: string, date: string | null = day) =>
  itemForCreate("place", date, { id, place: { placeId: id }, travelMode: "WALKING" });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("routes only the confirmed stops, preserves order and breaks at a flight", () => {
  const chosen = place("chosen");
  const other = place("other");
  const flight = itemForCreate("transport", day, {
    travelMode: "WALKING",
    transport: {
      from: { placeId: "airport" },
      to: { placeId: "arrival" },
      mode: "plane",
      customMode: "",
    },
  });
  const card = tripPreview({
    ...view,
    items: [
      place("start"),
      { ...chosen, dayId: null },
      { ...other, dayId: null },
      flight,
      place("finish"),
      place("inbox", null),
      place("tomorrow", next),
    ],
    choices: [
      {
        id: "choice",
        dayId: day,
        name: "Route",
        parentOptionId: null,
        selectedId: "chosen",
        options: [other, chosen].map((item) => ({
          id: item.id,
          name: item.id,
          note: "",
          placements: [placement(item, 1)],
        })),
      },
    ],
  });
  const plan = mapPlanSchema.parse(previewMapPlan(card, view.timeZone));
  expect(plan.legs).toEqual([
    { day: 0, places: ["start", "chosen", "airport"], mode: "WALK" },
    { day: 1, places: ["finish", "tomorrow"], mode: "WALK" },
    { day: 0, places: ["arrival", "finish"], mode: "WALK" },
  ]);
});

it("keeps transit legs separate and uses the local departure from a stay", () => {
  const stay = itemForCreate("lodging", day, {
    place: { placeId: "inn" },
    lodging: { startDate: day, endDate: next, leaveTimes: { [next]: "08:00" } },
  });
  const card = tripPreview({
    ...view,
    items: [
      stay,
      ...["one", "two"].map((id) => ({
        ...place(id, next),
        travelMode: "TRANSIT" as const,
      })),
    ],
  });
  expect(previewMapPlan(card, view.timeZone)?.legs).toEqual([
    { day: 1, places: ["inn", "one"], mode: "TRANSIT", departure: "2027-01-03T23:00:00Z" },
    { day: 1, places: ["one", "two"], mode: "TRANSIT" },
  ]);
});

const plan: MapPlan = {
  language: "ja",
  title: "Private label",
  date: day,
  legs: [
    { day: 0, mode: "DRIVE", places: ["a", "b", "c"] },
    { day: 1, mode: "TRANSIT", places: ["c", "d"] },
  ],
};

// A 600 x 630 monochrome PNG.
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAlgAAAJ2AQAAAACru8E3AAAARUlEQVR42u3BMQEAAADCoPVPbQ0PoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB4NLsIAAHG3miyAAAAAElFTkSuQmCC",
  "base64",
);

function stubMaps(key: string) {
  vi.stubEnv("PACENOTES_GOOGLE_MAP_PREVIEWS", "true");
  vi.stubEnv("GOOGLE_MAPS_SERVER_API_KEY", key);
  const routes = vi.fn(() =>
    Response.json({
      routes: [
        {
          polyline: {
            geoJsonLinestring: {
              type: "LineString",
              coordinates: [
                [139, 35],
                [140, 36],
              ],
            },
          },
        },
      ],
    }),
  );
  const maps = vi.fn(
    (_url: URL) => new Response(png, { headers: { "Content-Type": "image/png" } }),
  );
  vi.stubGlobal("fetch", async (url: string | URL) =>
    typeof url === "string" ? routes() : maps(url),
  );
  return { routes, maps };
}

it("shares only the map across concurrent and later text edits, rechecking permission on hits", async () => {
  const { routes, maps } = stubMaps("crawler-key");
  const edited = { ...plan, title: "New title", date: next };
  expect(await Promise.all([previewMap("a", plan), previewMap("b", edited)])).toEqual([png, png]);
  expect(await previewMap("c", edited)).toEqual(png);
  expect(routes).toHaveBeenCalledTimes(2);
  expect(maps).toHaveBeenCalledTimes(1);

  vi.stubEnv("PACENOTES_GOOGLE_MAP_PREVIEWS", "false");
  expect(await previewMap("c", edited)).toBeNull();
  vi.stubEnv("PACENOTES_GOOGLE_MAP_PREVIEWS", "true");
  vi.stubEnv("GOOGLE_MAPS_API_KEY", "crawler-key");
  expect(await previewMap("c", edited)).toBeNull();
  vi.stubEnv("GOOGLE_MAPS_SERVER_API_KEY", "rotated-crawler-key");
  expect(await previewMap("c", edited)).toEqual(png);
  expect(routes).toHaveBeenCalledTimes(4);
  expect(maps).toHaveBeenCalledTimes(2);
});

it("reuses identical geometry without confusing day colors, language or a changed stop", async () => {
  const { routes, maps } = stubMaps("geometry-key");
  const leg = { day: 0, places: ["a", "b"], mode: "WALK" } as const;
  const repeated: MapPlan = {
    ...plan,
    legs: [0, 1].map((day) => ({ ...leg, places: [...leg.places], day })),
  };
  expect(await previewMap("colors", repeated)).toEqual(png);
  expect(routes).toHaveBeenCalledTimes(1);
  const paths = maps.mock.calls[0]?.[0].searchParams.getAll("path");
  for (const day of [0, 1]) expect(paths?.[day]).toContain(dayColor(day).background.slice(1));
  await previewMap("colors", { ...repeated, language: "en" });
  expect(maps.mock.calls[1]?.[0].searchParams.get("language")).toBe("en");
  await previewMap("colors", { ...repeated, legs: repeated.legs.slice(1) });
  expect(routes).toHaveBeenCalledTimes(1);
  await previewMap("colors", { ...repeated, legs: [{ ...leg, places: ["a", "z"] }] });
  expect(routes).toHaveBeenCalledTimes(2);
  expect(maps).toHaveBeenCalledTimes(4);
});

it("does not retain partial or invalid map responses, but saves successful legs on retries", async () => {
  const { routes, maps } = stubMaps("retry-map-key");
  routes.mockReturnValueOnce(Response.json({ routes: [null] }));
  expect(await previewMap("retry", plan)).toEqual(png);
  maps.mockReturnValueOnce(new Response("error", { headers: { "Content-Type": "image/png" } }));
  expect(await previewMap("retry", plan)).toBeNull();
  maps.mockReturnValueOnce(
    new Response(png, {
      headers: { "Content-Type": "image/png", "X-Staticmap-API-Warning": "bad input" },
    }),
  );
  expect(await previewMap("retry", plan)).toBeNull();
  expect(await previewMap("retry", plan)).toEqual(png);
  expect(await previewMap("retry", plan)).toEqual(png);
  expect(routes).toHaveBeenCalledTimes(3);
  expect(maps).toHaveBeenCalledTimes(4);
});

const mapLimit = 2 * 1024 * 1024;

it.each([
  { length: mapLimit + 1, pulls: 0 },
  { length: undefined, pulls: 2 },
  { length: 1, pulls: 2 },
])("cancels oversized maps before caching (length: $length)", async ({ length, pulls }) => {
  const id = `oversize-${length}`;
  const { maps } = stubMaps(id);
  const headers = new Headers({ "Content-Type": "image/png" });
  if (length !== undefined) headers.set("Content-Length", String(length));
  const cancel = vi.fn();
  let reads = 0;
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        reads++;
        if (reads === 1) controller.enqueue(png);
        else if (reads === 2) controller.enqueue(new Uint8Array(mapLimit - png.length + 1));
        else controller.close();
      },
      cancel,
    },
    { highWaterMark: 0 },
  );
  maps.mockReturnValueOnce(new Response(body, { headers }));
  expect(await previewMap(id, plan)).toBeNull();
  expect(reads).toBe(pulls);
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(await previewMap(id, plan)).toEqual(png);
  expect(await previewMap(id, plan)).toEqual(png);
  expect(maps).toHaveBeenCalledTimes(2);
});

it("accepts a map exactly at the 2 MiB limit", async () => {
  const { maps } = stubMaps("map-limit-key");
  // Insert a PNG text chunk before IEND to reach the limit without changing the pixels.
  const text = Buffer.alloc(mapLimit - png.length, 0x20);
  text.writeUInt32BE(text.length - 12);
  text.write("tEXtComment\0", 4);
  text.writeUInt32BE(crc32(text.subarray(4, -4)), text.length - 4);
  const image = Buffer.concat([png.subarray(0, -12), text, png.subarray(-12)]);
  const headers = { "Content-Type": "image/png", "Content-Length": String(image.length) };
  maps.mockReturnValueOnce(new Response(image, { headers }));
  expect((await previewMap("map-limit", plan))?.equals(image)).toBe(true);
});

it("limits repeated failed attempts and refreshes expired maps and routes", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const { routes, maps } = stubMaps("expiry-key");
  for (let i = 0; i < 4; i++) {
    maps.mockReturnValueOnce(new Response(null, { status: 503 }));
    expect(await previewMap("expiry", plan)).toBeNull();
  }
  expect(await previewMap("expiry", plan)).toBeNull();
  expect(maps).toHaveBeenCalledTimes(4);
  vi.setSystemTime(Date.now() + 60_000);
  expect(await previewMap("expiry", plan)).toEqual(png);
  expect(routes).toHaveBeenCalledTimes(2);
  vi.setSystemTime(Date.now() + 86_400_000);
  expect(await previewMap("expiry", plan)).toEqual(png);
  expect(routes).toHaveBeenCalledTimes(4);
  expect(maps).toHaveBeenCalledTimes(6);
});

it("preserves bends and the day color when another route has no geometry", async () => {
  vi.stubEnv("PACENOTES_GOOGLE_MAP_PREVIEWS", "true");
  vi.stubEnv("GOOGLE_MAPS_SERVER_API_KEY", "server-key");
  let map: URL | undefined;
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string | URL, init: RequestInit) => {
    if (typeof url === "string") {
      const body = String(init.body);
      calls.push(body);
      if (body.includes("DRIVE")) return Response.json({});
      return Response.json({
        routes: [
          {
            polyline: {
              geoJsonLinestring: {
                type: "LineString",
                coordinates: [
                  [139, 35],
                  [139.1, 35.2],
                  [139.4, 35.1],
                ],
              },
            },
          },
        ],
      });
    }
    map = url;
    return new Response("Payment error", { status: 403 });
  });
  expect(await previewMap("bends", plan)).toBeNull();
  expect(JSON.parse(calls[0] ?? "{}")).toMatchObject({ intermediates: [{ placeId: "b" }] });
  expect(calls.join()).not.toContain(plan.title);
  const paths = map?.searchParams.getAll("path");
  expect(paths).toHaveLength(1);
  expect(paths?.[0]).toContain(`color:0x${dayColor(1).background.slice(1)}`);
  expect(decodePolyline(paths?.[0]?.split("enc:")[1] ?? "", 5).map((p) => [p.lng, p.lat])).toEqual([
    [139, 35],
    [139.1, 35.2],
    [139.4, 35.1],
  ]);
});

it.each([
  [undefined, "places-key"],
  ["false", "places-key"],
  ["true", ""],
  ["true", "browser-key"],
])("does not send trip data without opt-in and a server key (%s, %s)", async (enabled, key) => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  vi.stubEnv("GOOGLE_MAPS_API_KEY", "browser-key");
  vi.stubEnv("GOOGLE_MAPS_SERVER_API_KEY", key);
  vi.stubEnv("PACENOTES_GOOGLE_MAP_PREVIEWS", enabled);
  expect(await previewMap("disabled", plan)).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});
