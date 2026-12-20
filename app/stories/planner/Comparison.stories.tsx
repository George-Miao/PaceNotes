import type { Meta } from "@storybook/react-vite";
import { ChoiceSelector } from "~/components/alternatives/Controls";
import { Entries } from "./Entries";
import { choiceId, saturday } from "./fixtures";
import { TripComponents } from "./TripComponents";

export default {
  title: "Views/Route comparison",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Rain route", "Missing lodging", "Changed"],
    },
  },
  render: ({ scenario }) => (
    <TripComponents
      scenario={scenario}
      panel={{ kind: "compare", choiceId: scenario === "Changed" ? "removed" : choiceId }}
    >
      {(sample) => (
        <div style={{ maxWidth: "42rem", padding: "var(--space-4)" }}>
          {sample.trip.choices.map((choice) => (
            <ChoiceSelector
              key={choice.id}
              actions={sample.alternatives.actions}
              choice={choice}
              dayId={choice.dayId}
            />
          ))}
          <Entries sample={sample} scenario={scenario} dayId={saturday} />
        </div>
      )}
    </TripComponents>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Route comparison" };
