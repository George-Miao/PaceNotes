import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { PublicItinerarySetting } from "~/components/planner/PublicItinerarySetting";
import { tripId } from "./fixtures";

function Sharing({ scenario }: { scenario: string }) {
  const [value, setValue] = useState<boolean | "failed" | undefined>(
    scenario === "Error" ? "failed" : scenario === "Enabled" ? true : undefined,
  );
  return <PublicItinerarySetting tripId={tripId} value={value} onChange={setValue} />;
}

export default {
  title: "Components/Trip management/Public itinerary setting",
  args: { scenario: "Populated" },
  argTypes: { scenario: { control: "select", options: ["Populated", "Enabled", "Error"] } },
  render: ({ scenario }) => <Sharing scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Public itinerary setting" };
