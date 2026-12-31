import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { TransportLeg } from "~/components/planner/ItineraryEntry";
import type { RouteLeg } from "~/features/routing/model";
import { dayColor } from "~/features/trip/day-colors";
import type { TravelMode } from "~/features/trip/model";
import { garden, soba } from "../places/fixtures";
import { segment } from "../places/routes";

function Leg({ scenario }: { scenario: string }) {
  const [mode, setMode] = useState<TravelMode>("WALKING");
  const unavailable = scenario === "Unavailable";
  const leg: RouteLeg = {
    fromId: garden.placeId,
    toId: soba.placeId,
    from: garden,
    to: soba,
    mode,
    color: dayColor(0).background,
    geometryQuality: "approximate",
    ...(unavailable
      ? { distanceMeters: null, durationMinutes: null, path: [] }
      : segment(garden, soba, mode)),
    state: unavailable
      ? "unavailable"
      : scenario === "Updating"
        ? "updating"
        : scenario === "Stale"
          ? "stale"
          : "ready",
  };
  return (
    <div className="day-section" style={{ maxWidth: "36rem" }}>
      <TransportLeg
        leg={leg}
        onTravelMode={scenario === "Read-only" ? null : setMode}
        distanceUnit={scenario === "Imperial" ? "imperial" : "metric"}
        motionStyle={undefined}
      />
    </div>
  );
}

export default {
  title: "Components/Planner/Transport leg",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Imperial", "Updating", "Stale", "Unavailable", "Read-only"],
    },
  },
  render: ({ scenario }) => <Leg scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Transport leg" };
export const ReadOnly = { args: { scenario: "Read-only" } };
