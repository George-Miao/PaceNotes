import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { DateTabs } from "~/components/planner/DateTabs";
import { usePlannerView } from "~/components/planner/usePlannerView";
import { useTripText } from "~/features/trip/language";
import { itinerary } from "./fixtures";
import { TripPreview } from "./TripPreview";

function Dates({ scenario }: { scenario: string }) {
  const [snapshot] = useState(() => itinerary(scenario));
  const { navigation } = usePlannerView(snapshot);
  const text = useTripText();
  return (
    <div className="planner" style={{ height: "auto", maxWidth: "20rem" }}>
      <DateTabs navigation={navigation} trip={{ snapshot, text }} />
    </div>
  );
}

export default {
  title: "Components/Planner/Date tabs",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: { control: "select", options: ["Populated", "One day", "Long trip", "In progress"] },
  },
  render: ({ scenario }) => (
    <TripPreview scenario={scenario}>
      <Dates key={scenario} scenario={scenario} />
    </TripPreview>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Date tabs" };
