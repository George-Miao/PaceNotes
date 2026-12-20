import type { Meta } from "@storybook/react-vite";
import { PlannerCalendar } from "~/components/planner/Calendar";
import { TripComponents } from "./TripComponents";

export default {
  title: "Components/Calendar/Calendar grid",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Overlap", "Missing lodging", "One day", "Empty", "Long trip"],
    },
  },
  render: ({ scenario }) => (
    <TripComponents scenario={scenario}>
      {(sample) => (
        <div style={{ height: "calc(100dvh - 2rem)" }}>
          <PlannerCalendar {...sample} renderSelectors={sample.alternatives.renderSelectors} />
        </div>
      )}
    </TripComponents>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Calendar grid" };
