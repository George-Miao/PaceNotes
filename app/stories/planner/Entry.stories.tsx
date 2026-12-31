import type { Meta } from "@storybook/react-vite";
import { Entries } from "./Entries";
import { arrival, saturday } from "./fixtures";
import { TripComponents } from "./TripComponents";

export default {
  title: "Components/Planner/Itinerary entry",
  args: { scenario: "Shared pins", narrow: false },
  argTypes: {
    scenario: {
      control: "select",
      options: [
        "Populated",
        "Shared pins",
        "Title only",
        "Overlap",
        "Lodging",
        "Inbox",
        "Read-only",
      ],
    },
  },
  render: ({ scenario, narrow }) => (
    <div style={{ maxWidth: narrow ? "24rem" : undefined }}>
      <TripComponents scenario={scenario}>
        {(sample) => (
          <Entries
            sample={sample}
            scenario={scenario}
            dayId={scenario === "Title only" ? saturday : arrival}
          />
        )}
      </TripComponents>
    </div>
  ),
} satisfies Meta<{ scenario: string; narrow: boolean }>;

export const Example = { name: "Itinerary entry" };
export const NarrowSharedStops = { args: { narrow: true } };
export const TitleOnly = { args: { scenario: "Title only" } };
export const Lodging = { args: { scenario: "Lodging" } };
export const ScheduleConflict = { args: { scenario: "Overlap" } };
export const ReadOnly = { args: { scenario: "Read-only" } };
