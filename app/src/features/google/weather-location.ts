import { z } from "zod";
import type { DayPlan } from "../trip/day-plan";
import { placeDistanceMeters } from "../trip/place-placement";
import type { GooglePlaceView } from "./google";

// GeoNames cities5000 (2026-12-17), CC BY 4.0. See scripts/weather-cities.mjs.
const regions = new Map<number, Promise<City[]>>();
export type City = { name: string; latitude: number; longitude: number };
export type WeatherLocation = { id: string; resolve: () => Promise<City | null> };

const row = z.tuple([
  z.coerce.number().min(-90).max(90),
  z.coerce.number().min(-180).max(180),
  z.string().min(1),
]);

async function readBand(south: number) {
  const response = await fetch(`/weather/cities/${south}.tsv`, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error("Missing city data");
  const data = z
    .string()
    .max(300_000)
    .parse(await response.text());
  return data
    .trimEnd()
    .split("\n")
    .map((line) => {
      const [latitude, longitude, name] = row.parse(line.split("\t"));
      return { name, latitude, longitude };
    });
}

async function nearestCity(point: GooglePlaceView) {
  const south = Math.floor(point.latitude / 10) * 10;
  if (south < -60 || south > 70) return null;
  let region = regions.get(south);
  if (!region) {
    region = readBand(south);
    regions.set(south, region);
  }
  let best: City | null = null;
  let distance = 100_000;
  for (const city of await region) {
    if (city.latitude < point.latitude - 1) continue;
    if (city.latitude > point.latitude + 1) break;
    const meters = placeDistanceMeters(point, city);
    if (meters < distance) {
      best = city;
      distance = meters;
    }
  }
  return best;
}

// Map points are only used for the in-memory distance comparison. Never send
// them to the weather service, even when there is no nearby city.
const locations = new WeakMap<GooglePlaceView, WeatherLocation>();
export function weatherLocation(point: GooglePlaceView | undefined): WeatherLocation | null {
  if (!point) return null;
  const existing = locations.get(point);
  if (existing) return existing;
  let city: Promise<City | null> | undefined;
  const location = {
    id: point.placeId,
    resolve: () => (city ??= nearestCity(point).catch(() => null)),
  };
  locations.set(point, location);
  return location;
}

export function dayWeatherLocation(plan: DayPlan, places: ReadonlyMap<string, GooglePlaceView>) {
  for (const item of plan.items) {
    const stop = item.transport?.to ?? item.place ?? item.transport?.from;
    const place = stop && places.get(stop.placeId);
    if (place) return weatherLocation(place);
  }
  for (const stays of [plan.end, plan.start]) {
    for (const stay of stays) {
      const place = stay.place && places.get(stay.place.placeId);
      if (place) return weatherLocation(place);
    }
  }
  return null;
}
