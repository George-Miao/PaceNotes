import { describe, expect, it } from "vitest";
import { itemForCreate, type TravelMode, type TripItem } from "./model";
import {
  defaultTravelModeForPlacement,
  findBestPlaceInsertion,
  type PlacePlacementInput,
} from "./place-placement";

const day = "2027-01-01";
const mode: TravelMode = "WALKING";

function place(id: string, startTime: string | null = null, durationMinutes = 60): TripItem {
  return itemForCreate("place", day, {
    id,
    title: id,
    place: { placeId: `google-${id}` },
    startTime,
    durationMinutes,
    travelMode: mode,
  });
}

const earthRadiusMeters = 6_371_008.8;
const origin = { latitude: 0, longitude: 0 };
const pointAtDistance = (meters: number) => ({
  latitude: 0,
  longitude: (meters / earthRadiusMeters) * (180 / Math.PI),
});

function insertion(
  items: readonly TripItem[],
  distances: Record<string, number>,
  options: Partial<PlacePlacementInput> = {},
): number {
  return findBestPlaceInsertion({
    items,
    item: place("new"),
    location: origin,
    locations: new Map(
      Object.entries(distances).map(([id, meters]) => [`google-${id}`, pointAtDistance(meters)]),
    ),
    travelTimes: [],
    date: day,
    timeZone: "UTC",
    ...options,
  });
}

describe("placement travel mode", () => {
  it("uses walking only below 700 meters", () => {
    expect(defaultTravelModeForPlacement(origin, pointAtDistance(699), "DRIVING")).toBe("WALKING");
    expect(defaultTravelModeForPlacement(origin, pointAtDistance(700), "DRIVING")).toBe("DRIVING");
  });

  it("uses the configured default without a prior place", () => {
    expect(defaultTravelModeForPlacement(undefined, origin, "TRANSIT")).toBe("TRANSIT");
  });
});

describe("smart place placement", () => {
  it("inserts along the route without favoring a slow observed leg elsewhere", () => {
    const items = [place("a"), place("b"), place("c")];
    const distances = { a: -1000, b: 1000, c: 2000 };
    expect(insertion(items, distances)).toBe(1);
    expect(
      insertion(items, distances, {
        travelTimes: [{ fromId: "b", toId: "c", mode, durationMinutes: 120 }],
      }),
    ).toBe(1);
  });

  it("accounts for lodging at both ends of a day", () => {
    const items = [place("a"), place("b")];
    const distances = { a: 2000, b: 1000, hotel: -1000 };
    expect(insertion(items, distances, { previousBoundary: place("hotel") })).toBe(0);
    expect(insertion(items.toReversed(), distances, { nextBoundary: place("hotel") })).toBe(2);
  });

  it("prefers a schedule gap that fits over a shorter detour", () => {
    const items = [place("a", "09:00"), place("b", "11:15"), place("c", "14:00")];
    const distances = { a: -2000, b: 1200, c: 3000 };
    expect(insertion(items, distances)).toBe(0);
    expect(
      insertion(items, distances, {
        item: { ...place("new"), travelMode: "DRIVING" },
      }),
    ).toBe(1);
  });

  it("allows walking time on both short legs even with a driving default", () => {
    const items = [place("a", "09:00"), place("b", "11:07")];
    expect(
      insertion(
        items,
        { a: -400, b: 400 },
        {
          item: { ...place("new"), travelMode: "DRIVING" },
        },
      ),
    ).toBe(2);
  });

  it("counts open stops and observed travel that remains in the time window", () => {
    const items = [place("a", "09:00"), place("open"), place("b", "12:30")];
    const distances = { a: -800, open: -600, b: 800 };
    expect(insertion(items, distances)).toBe(2);
    expect(
      insertion(items, distances, {
        travelTimes: [{ fromId: "a", toId: "open", mode, durationMinutes: 25 }],
      }),
    ).toBe(3);
  });

  it("uses elapsed time across a daylight-saving clock change", () => {
    const items = [place("a", "01:00"), place("open"), place("b", "04:45")];
    const distances = { a: -800, open: -400, b: 800 };
    expect(insertion(items, distances)).toBe(2);
    expect(
      insertion(items, distances, {
        date: "2027-03-14",
        timeZone: "America/New_York",
      }),
    ).toBe(3);
  });

  it("falls back to schedule fit when a location is unavailable", () => {
    const items = [place("a", "00:00", 1_000), place("b", "23:00", 60)];
    expect(insertion(items, { a: -400 })).toBe(1);
  });

  it("leaves timed places out of automatic placement", () => {
    expect(
      insertion(
        [place("a"), place("b")],
        { a: -500, b: 500 },
        {
          item: place("new", "12:00"),
        },
      ),
    ).toBe(2);
  });

  it("keeps the existing append behavior when every score ties", () => {
    const items = [
      itemForCreate("note", day, { id: "a", durationMinutes: 0 }),
      itemForCreate("note", day, { id: "b", durationMinutes: 0 }),
    ];
    const candidate = place("new", null, 0);
    const originalIds = items.map((item) => item.id);

    expect(insertion(items, {}, { item: candidate })).toBe(2);
    expect(items.map((item) => item.id)).toEqual(originalIds);
  });
});
