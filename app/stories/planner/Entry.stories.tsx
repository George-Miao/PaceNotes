import type { Meta } from "@storybook/react-vite";
import { Entries } from "./Entries";
import { TripComponents } from "./TripComponents";

export default {
  title: "Components/Planner/Itinerary entry",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Overlap", "Lodging", "Inbox", "Read-only"],
    },
  },
  render: ({ scenario }) => (
    <TripComponents scenario={scenario}>
      {(sample) => <Entries sample={sample} scenario={scenario} />}
    </TripComponents>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Itinerary entry" };
