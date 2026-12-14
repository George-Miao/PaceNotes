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
