import type { Meta } from "@storybook/react-vite";
import type { AlternativePanel } from "~/components/alternatives/Controls";
import PlannerItinerary from "~/components/planner/Itinerary";
import { choiceId, saturday } from "./fixtures";
import { TripComponents } from "./TripComponents";

function initialPanel(scenario: string): AlternativePanel {
  if (scenario === "Create") return { kind: "new", dayId: saturday };
  if (scenario === "Nested") return { kind: "new", dayId: saturday, parentOptionId: "sun" };
  if (scenario === "Manage") return { kind: "manage", choiceId };
  if (scenario === "Changed") return { kind: "manage", choiceId: "removed" };
  return { kind: "list" };
}

export default {
  title: "Views/Alternatives",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Manage", "Create", "Nested", "Empty", "Changed"],
    },
  },
  render: ({ scenario }) => (
    <TripComponents scenario={scenario} panel={initialPanel(scenario)}>
      {(sample) => (
        <div style={{ maxWidth: "42rem", padding: "var(--space-4)" }}>
          <button
            type="button"
            className="secondary-button"
            onClick={() => sample.alternatives.actions.open({ kind: "list" })}
          >
            {sample.trip.text("alternatives")}
          </button>
          <PlannerItinerary {...sample} />
        </div>
      )}
    </TripComponents>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Alternatives" };
