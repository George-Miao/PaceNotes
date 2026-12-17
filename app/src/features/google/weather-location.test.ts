import { afterEach, expect, it, vi } from "vitest";
import { weatherLocation } from "./weather-location";

const point = {
  latitude: -17.68,
  longitude: -179.99,
  placeId: "stop",
  displayName: "Private label",
  countryCode: null,
  primaryType: null,
  types: [],
};

afterEach(() => vi.unstubAllGlobals());

it("uses only the nearest catalog city, including across the date line", async () => {
  vi.stubGlobal(
    "fetch",
    async () => new Response("-17.780\t-179.882\tWest\n-17.700\t179.990\tEast\n"),
  );
  expect(await weatherLocation(point)?.resolve()).toEqual({
    name: "East",
    latitude: -17.7,
    longitude: 179.99,
  });
});

it("does not fall back to sending stop coordinates when there is no nearby city", async () => {
  vi.stubGlobal("fetch", async () => new Response("-48.390\t-120.630\tWest\n"));
  const remote = weatherLocation({ ...point, latitude: -48.12, longitude: -125.58 });
  expect(await remote?.resolve()).toBeNull();
});
