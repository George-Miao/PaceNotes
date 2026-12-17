import { Popover } from "@base-ui/react/popover";
import { Icon } from "@iconify/react";
import cloudIcon from "@iconify-icons/lucide/cloud";
import drizzleIcon from "@iconify-icons/lucide/cloud-drizzle";
import fogIcon from "@iconify-icons/lucide/cloud-fog";
import stormIcon from "@iconify-icons/lucide/cloud-lightning";
import unavailableIcon from "@iconify-icons/lucide/cloud-off";
import rainIcon from "@iconify-icons/lucide/cloud-rain";
import snowIcon from "@iconify-icons/lucide/cloud-snow";
import partlyCloudyIcon from "@iconify-icons/lucide/cloud-sun";
import sunIcon from "@iconify-icons/lucide/sun";
import thermometerIcon from "@iconify-icons/lucide/thermometer";
import { useContext, useEffect, useState } from "react";
import type { WeatherLocation } from "~/features/google/weather-location";
import { useTripText } from "~/features/trip/language";
import type { createWeatherClient, Weather } from "~/features/weather/daily";
import styles from "./DayWeather.module.css";
import { WeatherContext } from "./WeatherContext";

function condition(weather: Weather) {
  if (weather.kind === "average") return [thermometerIcon, "weatherAverage"] as const;
  const { code } = weather;
  if (code <= 1) return [sunIcon, "weatherClear"] as const;
  if (code === 2) return [partlyCloudyIcon, "weatherPartlyCloudy"] as const;
  if (code === 3) return [cloudIcon, "weatherOvercast"] as const;
  if (code === 45 || code === 48) return [fogIcon, "weatherFog"] as const;
  if (code >= 51 && code <= 57) return [drizzleIcon, "weatherDrizzle"] as const;
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82))
    return [rainIcon, "weatherRain"] as const;
  if ((code >= 71 && code <= 77) || code === 85 || code === 86)
    return [snowIcon, "weatherSnow"] as const;
  if (code >= 95 && code <= 99) return [stormIcon, "weatherStorm"] as const;
  return [thermometerIcon, "weather"] as const;
}

export function DayWeather({ date, place }: { date: string; place?: WeatherLocation | null }) {
  const context = useContext(WeatherContext);
  if (!context) return null;
  const location = (place === undefined ? context.places.get(date) : place) ?? context.destination;
  if (!location) return null;
  return (
    <WeatherBadge
      key={`${date}/${location.id}`}
      date={date}
      location={location}
      imperial={context.unit === "imperial"}
      load={context.load}
    />
  );
}

function WeatherBadge({
  date,
  location,
  imperial,
  load,
}: {
  date: string;
  location: WeatherLocation;
  imperial: boolean;
  load: ReturnType<typeof createWeatherClient>;
}) {
  const text = useTripText();
  const [weather, setWeather] = useState<(Weather & { name: string }) | null>();
  useEffect(() => {
    let active = true;
    void location.resolve().then(async (city) => {
      if (!active) return;
      const result = city && (await load(date, city));
      if (active) setWeather(city && result ? { ...result, name: city.name } : null);
    });
    return () => {
      active = false;
    };
  }, [date, location, load]);

  if (weather === undefined) return <span className={styles.loading} aria-hidden="true" />;
  if (!weather)
    return (
      <span
        className={styles.unavailable}
        role="img"
        title={text("weatherUnavailable")}
        aria-label={text("weatherUnavailable")}
      >
        <Icon icon={unavailableIcon} />
      </span>
    );
  const temperature = (degrees: number) => Math.round(imperial ? degrees * 1.8 + 32 : degrees);
  const unit = imperial ? "°F" : "°C";
  const low = temperature(weather.low);
  const high = temperature(weather.high);
  const [icon, label] = condition(weather);
  const summary = text("weatherRange", { low: `${low}${unit}`, high: `${high}${unit}` });
  const title = `${weather.name} · ${text(label)} · ${summary}`;
  return (
    <Popover.Root>
      <Popover.Trigger
        className={styles.trigger}
        aria-label={`${text("weather")}: ${title}`}
        title={title}
      >
        <Icon icon={icon} aria-hidden="true" />
        {weather.kind === "average" ? <span>{text("weatherAvg")}</span> : null}
        <span>{low}°</span>
        <span className={styles.separator}>/</span>
        <strong>
          {high}
          {unit}
        </strong>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className={styles.positioner} sideOffset={5} collisionPadding={8}>
          <Popover.Popup className={styles.popup}>
            <Popover.Title className={styles.name}>{weather.name}</Popover.Title>
            <span>{text(label)}</span>
            <span>{summary}</span>
            <div className={styles.sources}>
              <a href="https://open-meteo.com/en/licence" target="_blank" rel="noreferrer">
                Open-Meteo
              </a>
              <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">
                GeoNames
              </a>
              <a
                href="https://creativecommons.org/licenses/by/4.0/"
                target="_blank"
                rel="noreferrer"
              >
                CC BY 4.0
              </a>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
