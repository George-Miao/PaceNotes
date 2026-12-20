import type { Meta } from "@storybook/react-vite";
import { Entries } from "./Entries";
import { TripComponents } from "./TripComponents";

export default {
  title: "Components/Planner/Day controls",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Last day", "One day", "Missing lodging", "Long trip", "Read-only"],
    },
  },
  render: ({ scenario }) => (
    <TripComponents scenario={scenario}>
      {(sample) => <Entries sample={sample} scenario={scenario} heading />}
    </TripComponents>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Day controls" };
