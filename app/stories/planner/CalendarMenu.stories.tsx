import type { Meta } from "@storybook/react-vite";
import { fireEvent } from "storybook/test";
import { PlannerCalendar } from "~/components/planner/Calendar";
import { lunch, stay, train } from "./fixtures";
import { TripComponents } from "./TripComponents";

export default {
  title: "Components/Calendar/Calendar menu",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: { control: "select", options: ["Populated", "Reservation", "Lodging"] },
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
  play: async ({ canvas, args }) => {
    const item =
      args.scenario === "Lodging" ? stay : args.scenario === "Reservation" ? lunch : train;
    const target = await canvas.findByRole("button", { name: item.title });
    target.focus();
    await fireEvent.keyDown(target, { key: "ContextMenu" });
  },
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Calendar menu" };
