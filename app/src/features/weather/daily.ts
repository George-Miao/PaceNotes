import { z } from "zod";
import type { City } from "../google/weather-location";
import { addDateDays } from "../trip/temporal";

type Temperatures = { low: number; high: number };
export type Weather = Temperatures &
  ({ kind: "forecast" | "past"; code: number } | { kind: "average" });

type Series = Map<string, Temperatures & { code: number | null }>;
const values = z.array(z.number().nullable()).max(31);
const responseSchema = z.object({
  daily: z.object({
    time: z.array(z.iso.date()).max(31),
    temperature_2m_min: values,
    temperature_2m_max: values,
    weather_code: values.optional(),
  }),
});

type Query = {
  city: City;
  month: string | null;
  resolve: (value: Series | null) => void;
};

const forecast = "https://api.open-meteo.com/v1/forecast";
const archive = "https://archive-api.open-meteo.com/v1/archive";
const batchSize = 24;

function endOfMonth(month: string) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  return date.toISOString().slice(0, 10);
}

async function fetchBatch(batch: Query[], timeZone: string, latestArchive: string) {
  const historical = !!batch[0]?.month;
  const params = new URLSearchParams({
    latitude: batch.map(({ city }) => city.latitude).join(","),
    longitude: batch.map(({ city }) => city.longitude).join(","),
    timezone: timeZone,
    daily: "weather_code,temperature_2m_min,temperature_2m_max",
  });
  if (historical) {
    params.set("start_date", batch.map(({ month }) => `${month}-01`).join(","));
    params.set(
      "end_date",
      batch
        .map(({ month }) => {
          const end = endOfMonth(String(month));
          return end > latestArchive ? latestArchive : end;
        })
        .join(","),
    );
  } else {
    params.set("past_days", "7");
    params.set("forecast_days", "16");
  }
  try {
    const response = await fetch(`${historical ? archive : forecast}?${params}`, {
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error("Weather unavailable");
    const payload: unknown = await response.json();
    const results = Array.isArray(payload) ? payload : [payload];
    if (results.length !== batch.length) throw new Error("Incomplete weather response");
    for (const [index, request] of batch.entries()) {
      const parsed = responseSchema.safeParse(results[index]);
      if (!parsed.success) {
        request.resolve(null);
        continue;
      }
      const { daily } = parsed.data;
      const days: Series = new Map();
      for (const [i, date] of daily.time.entries()) {
        const low = daily.temperature_2m_min[i];
        const high = daily.temperature_2m_max[i];
        if (low == null || high == null || low > high) continue;
        days.set(date, { low, high, code: daily.weather_code?.[i] ?? null });
      }
      request.resolve(days);
    }
  } catch {
    for (const request of batch) request.resolve(null);
  }
}

// Each planner shares one set of in-flight and completed requests across its views.
export function createWeatherClient(timeZone: string, now: Date) {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone }).format(now);
  const latestArchive = addDateDays(today, -8);
  const forecastEnd = addDateDays(today, 15);
  const cache = new Map<string, Promise<Series | null>>();
  const forecasts: Query[] = [];
  const archives: Query[] = [];

  function load(city: City, month: string | null) {
    const key = `${city.latitude}/${city.longitude}/${month ?? "forecast"}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const { promise, resolve } = Promise.withResolvers<Series | null>();
    cache.set(key, promise);
    const queue = month ? archives : forecasts;
    queue.push({ city, month, resolve });
    if (queue.length === 1) {
      queueMicrotask(() => {
        while (queue.length) void fetchBatch(queue.splice(0, batchSize), timeZone, latestArchive);
      });
    }
    return promise;
  }

  return async (date: string, city: City): Promise<Weather | null> => {
    if (date < "1940-01-01") return null;
    if (date <= forecastEnd) {
      const month = date <= latestArchive ? date.slice(0, 7) : null;
      const days = await load(city, month);
      const day = days?.get(date);
      if (day && day.code !== null)
        return { ...day, code: day.code, kind: date < today ? "past" : "forecast" };
      if (!days || date <= today) return null;
    }

    // A missing far-end forecast is not a prediction. Average the last three
    // completed occurrences of this month, including leap days when applicable.
    const month = date.slice(5, 7);
    const lastYear = Number(latestArchive.slice(0, 4)) - Number(month >= latestArchive.slice(5, 7));
    const samples = await Promise.all(
      [0, 1, 2].map((offset) => load(city, `${lastYear - offset}-${month}`)),
    );
    let low = 0;
    let high = 0;
    let count = 0;
    for (const days of samples) {
      if (!days || days.size < 28) return null;
      for (const day of days.values()) {
        low += day.low;
        high += day.high;
        count++;
      }
    }
    return { kind: "average", low: low / count, high: high / count };
  };
}
