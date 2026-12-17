import { afterEach, expect, it, vi } from "vitest";
import { createWeatherClient } from "./daily";

const now = new Date("2027-01-01T16:00:00Z"); // January 2 in Tokyo
const weather = () => createWeatherClient("Asia/Tokyo", now);
const tokyo = { name: "Tokyo", latitude: 35.69, longitude: 139.692 };
const osaka = { name: "Osaka", latitude: 34.694, longitude: 135.502 };

afterEach(() => vi.unstubAllGlobals());

it("matches dates in the trip zone and shares forecasts for repeated stops", async () => {
  const request = vi.fn(async () =>
    Response.json({
      daily: {
        time: ["2027-01-01", "2027-01-02", "2027-01-17"],
        weather_code: [71, 3, 45],
        temperature_2m_min: [-5, -4, 0],
        temperature_2m_max: [-1, 0, 4],
      },
    }),
  );
  vi.stubGlobal("fetch", request);
  const load = weather();
  expect(
    await Promise.all(["2027-01-01", "2027-01-02", "2027-01-17"].map((date) => load(date, tokyo))),
  ).toEqual([
    { kind: "past", code: 71, low: -5, high: -1 },
    { kind: "forecast", code: 3, low: -4, high: 0 },
    { kind: "forecast", code: 45, low: 0, high: 4 },
  ]);
  expect(request).toHaveBeenCalledTimes(1);
});

it("uses full historical months across the new year instead of forecasting missing or distant dates", async () => {
  const request = vi.fn(async (url: string) => {
    const start = new URL(url).searchParams.get("start_date");
    if (!start)
      return Response.json({
        daily: {
          time: ["2027-01-17"],
          temperature_2m_min: [null],
          temperature_2m_max: [null],
          weather_code: [null],
        },
      });
    return Response.json(
      start.split(",").map((date, index) => ({
        daily: {
          time: Array.from(
            { length: 31 },
            (_, i) => `${date.slice(0, 8)}${String(i + 1).padStart(2, "0")}`,
          ),
          temperature_2m_min: Array(31).fill(index - 2),
          temperature_2m_max: Array(31).fill(index + 4),
        },
      })),
    );
  });
  vi.stubGlobal("fetch", request);
  const load = weather();
  const average = { kind: "average", low: -1, high: 5 };
  expect(await load("2027-01-17", tokyo)).toEqual(average);
  expect(await load("2027-01-23", tokyo)).toEqual(average);
  expect(request).toHaveBeenCalledTimes(2);
  const dates = new URL(String(request.mock.calls[1]?.[0])).searchParams;
  expect(dates.get("start_date")).toBe("2026-01-01,2025-01-01,2024-01-01");
  expect(dates.get("end_date")).toBe("2026-01-31,2025-01-31,2024-01-31");
});

it("keeps valid past weather when another location returns broken data", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json([
      {
        daily: {
          time: ["2024-02-29"],
          temperature_2m_min: [2],
          temperature_2m_max: [11],
          weather_code: [61],
        },
      },
      {
        daily: {
          time: ["2024-02-29"],
          temperature_2m_min: ["cold"],
          temperature_2m_max: [20],
          weather_code: [2],
        },
      },
    ]),
  );
  const load = weather();
  expect(await Promise.all([load("2024-02-29", tokyo), load("2024-02-29", osaka)])).toEqual([
    { kind: "past", code: 61, low: 2, high: 11 },
    null,
  ]);
});

it("does not turn a provider outage into a weather prediction", async () => {
  vi.stubGlobal("fetch", async () => new Response("", { status: 429 }));
  expect(await weather()("2027-01-04", tokyo)).toBeNull();
});
