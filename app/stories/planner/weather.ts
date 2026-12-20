import type { GooglePlaceView } from "~/features/google/google";
import type { WeatherLocation } from "~/features/google/weather-location";
import type { DayPlan } from "~/features/trip/day-plan";
import type { Weather } from "~/features/weather/daily";

export const kyotoWeather: WeatherLocation = {
  id: "kyoto",
  resolve: async () => ({ name: "Kyoto", latitude: 35.01, longitude: 135.77 }),
};

export function weatherLocation(place: GooglePlaceView | undefined) {
  return place ? kyotoWeather : null;
}

export function dayWeatherLocation(plan: DayPlan, places: ReadonlyMap<string, GooglePlaceView>) {
  return plan.items.some((item) => item.place && places.has(item.place.placeId))
    ? kyotoWeather
    : null;
}

export function createWeatherClient() {
  return async (date: string): Promise<Weather> => {
    if (date === "2027-04-10") return { kind: "forecast", code: 61, low: 10, high: 17 };
    if (date === "2027-04-11") return { kind: "forecast", code: 0, low: 12, high: 22 };
    return { kind: "forecast", code: 2, low: 11, high: 20 };
  };
}
