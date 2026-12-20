import type { Meta } from "@storybook/react-vite";
import { DayWeather } from "~/components/planner/DayWeather";
import { WeatherContext } from "~/components/planner/WeatherContext";
import type { Weather } from "~/features/weather/daily";
import { arrival } from "./fixtures";
import { kyotoWeather } from "./weather";

async function forecast(scenario: string): Promise<Weather | null> {
  if (scenario === "Unavailable") return null;
  if (scenario === "Average") return { kind: "average", low: 9, high: 19 };
  if (scenario === "Snow") return { kind: "forecast", code: 73, low: -3, high: 1 };
  return { kind: "forecast", code: scenario === "Rain" ? 61 : 2, low: 11, high: 20 };
}

export default {
  title: "Components/Planner/Day weather",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Rain", "Snow", "Average", "Imperial", "Unavailable"],
    },
  },
  render: ({ scenario }) => (
    <WeatherContext
      value={{
        places: new Map(),
        destination: kyotoWeather,
        unit: scenario === "Imperial" ? "imperial" : "metric",
        load: () => forecast(scenario),
      }}
    >
      <DayWeather date={arrival} />
    </WeatherContext>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Day weather" };
