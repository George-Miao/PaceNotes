import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { PublicItinerarySetting } from "~/components/planner/PublicItinerarySetting";

function Sharing({ scenario }: { scenario: string }) {
  const [value, setValue] = useState<boolean | "failed" | "loading">(
    scenario === "Error"
      ? "failed"
      : scenario === "Loading"
        ? "loading"
        : scenario === "Enabled" || scenario === "Saving",
  );
  return (
    <PublicItinerarySetting
      value={value}
      saving={scenario === "Saving"}
      onChange={setValue}
      onRetry={() => setValue(false)}
    />
  );
}

export default {
  title: "Components/Trip management/Public itinerary setting",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Enabled", "Loading", "Saving", "Error"],
    },
  },
  render: ({ scenario }) => <Sharing scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Public itinerary setting" };
