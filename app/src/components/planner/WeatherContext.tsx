import { createContext, type ReactNode, useEffect, useMemo, useState } from "react";
import {
  dayWeatherLocation,
  type WeatherLocation,
  weatherLocation,
} from "~/features/google/weather-location";
import type { DistanceUnit } from "~/features/trip/model";
import { createWeatherClient } from "~/features/weather/daily";
import type { PlanData, PlannerPlan } from "./usePlannerData";

export const WeatherContext = createContext<{
  places: ReadonlyMap<string, WeatherLocation | null>;
  destination: WeatherLocation | null;
  unit: DistanceUnit;
  load: ReturnType<typeof createWeatherClient>;
} | null>(null);

export function WeatherProvider({
  snapshot: { destination, timeZone, distanceUnit },
  data: { dayPlans, placeViews },
  children,
}: {
  snapshot: PlannerPlan["snapshot"];
  data: PlanData;
  children: ReactNode;
}) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden && Date.now() - now.getTime() >= 3_600_000) setNow(new Date());
    };
    const timer = setInterval(refresh, 3_600_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [now]);
  const load = useMemo(() => createWeatherClient(timeZone, now), [timeZone, now]);
  const value = useMemo(
    () => ({
      places: new Map(
        dayPlans.map((plan) => [plan.day.date, dayWeatherLocation(plan, placeViews)]),
      ),
      destination: weatherLocation(placeViews.get(destination.placeId)),
      unit: distanceUnit,
      load,
    }),
    [dayPlans, placeViews, destination.placeId, distanceUnit, load],
  );
  return <WeatherContext value={value}>{children}</WeatherContext>;
}
