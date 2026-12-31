import type { Meta } from "@storybook/react-vite";
import { Entries } from "./Entries";
import { TripComponents } from "./TripComponents";

export default {
  title: "Components/Planner/Day controls",
  args: { scenario: "Populated", narrow: false },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Last day", "One day", "Missing lodging", "Long trip", "Read-only"],
    },
  },
  render: ({ scenario, narrow }) => (
    <TripComponents scenario={scenario}>
      {(sample) => (
        <div style={{ maxWidth: narrow ? "24rem" : "42rem" }}>
          <Entries sample={sample} scenario={scenario} heading />
        </div>
      )}
    </TripComponents>
  ),
} satisfies Meta<{ scenario: string; narrow: boolean }>;

export const Example = { name: "Day controls" };
export const Narrow = { args: { narrow: true } };
export const OneDay = { args: { scenario: "One day", narrow: true } };
export const MissingLodging = { args: { scenario: "Missing lodging" } };
export const ReadOnly = { args: { scenario: "Read-only", narrow: true } };
