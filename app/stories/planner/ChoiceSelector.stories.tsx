import type { Meta } from "@storybook/react-vite";
import { useEffect } from "react";
import { ChoiceNotice, ChoiceSelector } from "~/components/alternatives/Controls";
import { selectTripRoute } from "~/features/collaboration/document";
import { Entries } from "./Entries";
import { saturday } from "./fixtures";
import { type Sample, TripComponents } from "./TripComponents";

function Choices({ sample, scenario }: { sample: Sample; scenario: string }) {
  const { alternatives, trip } = sample;
  const { document, choices, text } = trip;
  useEffect(() => {
    // Another editor changed the shared selection; the local preview stays on its route.
    if (scenario === "Shared route changed") selectTripRoute(document, ["rain"]);
  }, [document, scenario]);
  return (
    <div style={{ maxWidth: scenario === "Compact" ? "20rem" : "36rem" }}>
      {alternatives.showSelected && <ChoiceNotice show={alternatives.showSelected} />}
      {choices.map((choice) => (
        <ChoiceSelector
          key={choice.id}
          actions={alternatives.actions}
          choice={choice}
          dayId={choice.dayId}
          compact={scenario === "Compact"}
        />
      ))}
      {!choices.length && (
        <button
          className="secondary-button"
          type="button"
          onClick={() => alternatives.actions.open({ kind: "new", dayId: saturday })}
        >
          {text("alternativeAdd")}
        </button>
      )}
      <Entries sample={sample} scenario={scenario} dayId={saturday} />
    </div>
  );
}

export default {
  title: "Components/Alternatives/Choice selector",
  args: { scenario: "Single day" },
  argTypes: {
    scenario: {
      control: "select",
      options: [
        "Single day",
        "Multiple days",
        "With note",
        "Compact",
        "Rain route",
        "Shared route changed",
      ],
    },
  },
  render: ({ scenario }) => (
    <TripComponents scenario={scenario}>
      {(sample) => <Choices scenario={scenario} sample={sample} />}
    </TripComponents>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Choice selector" };
