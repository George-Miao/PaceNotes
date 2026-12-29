import { expect, it } from "vitest";
import { maxTiles } from "../offline/map";
import { planTiles } from "./tile-plan";

it("pads both sides of the date line without crossing the rest of the world", () => {
  const west = { latitude: 0, longitude: 179.999 };
  const east = { latitude: 0, longitude: -179.999 };
  const levels = planTiles([west, east]);
  expect(planTiles([west, west, east, east])).toEqual(levels);
  for (const { viewport, tiles } of levels) {
    const size = 2 ** viewport.zoom;
    expect(viewport.west).toBeGreaterThan(viewport.east);
    expect(new Set(tiles.map(({ x }) => x))).toEqual(new Set([size - 2, size - 1, 0, 1]));
    expect(tiles).toHaveLength(12);
  }
});

it("keeps a rectangular overview and street tiles when the overview spans several blocks", () => {
  const stops = [
    { latitude: 35.58, longitude: 139.63 },
    { latitude: 35.79, longitude: 139.87 },
  ];
  const levels = planTiles(stops);
  for (const { tiles } of levels.slice(0, 2)) {
    const xs = tiles.map(({ x }) => x);
    const ys = tiles.map(({ y }) => y);
    const columns = Math.max(...xs) - Math.min(...xs) + 1;
    const rows = Math.max(...ys) - Math.min(...ys) + 1;
    expect(tiles).toHaveLength(columns * rows);
  }
  const street = levels.find(({ viewport }) => viewport.zoom >= 16);
  if (!street) throw new Error("Missing street coverage");
  for (const { longitude } of stops) {
    const x = Math.floor(((longitude + 180) / 360) * 2 ** street.viewport.zoom);
    expect(street.tiles).toContainEqual(expect.objectContaining({ x }));
  }
});

it("covers all 500 widely separated stops, including both poles, without out-of-range XYZ", () => {
  const stops = Array.from({ length: 500 }, (_, i) => ({
    latitude: (i * 180) / 499 - 90,
    longitude: ((i * 137) % 360) - 180,
  }));
  const levels = planTiles(stops);
  const tiles = levels.flatMap((level) => level.tiles);
  expect(tiles.length).toBeLessThanOrEqual(maxTiles);
  expect(new Set(tiles.map(({ x, y, z }) => `${z}/${x}/${y}`)).size).toBe(tiles.length);
  expect(tiles.every(({ x, y, z }) => x >= 0 && y >= 0 && x < 2 ** z && y < 2 ** z)).toBe(true);
  for (const { viewport, tiles } of levels.slice(0, 2)) {
    expect(tiles).toHaveLength(4 ** viewport.zoom);
    expect(viewport.west).toBeGreaterThan(-180);
    expect(viewport.east).toBeLessThan(180);
  }
});
