import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { ConfirmItem, ConfirmRemoval } from "~/components/alternatives/Confirm";
import { useCatalog } from "~/components/alternatives/Items";
import { Entries } from "./Entries";
import { saturday } from "./fixtures";
import { type Sample, TripComponents } from "./TripComponents";

function Confirmation({ sample, scenario }: { sample: Sample; scenario: string }) {
  const { session, trip, data, alternatives } = sample;
  const catalog = useCatalog(trip.choices, data.allItems, trip.snapshot.days, data.placeViews);
  const [open, setOpen] = useState(true);
  const choice = trip.choices[0];
  const option = choice?.options[0];
  const close = () => setOpen(false);
  const props = { catalog, change: alternatives.changeAlternative, cancel: close };
  const separate = scenario === "Separate linked item";
  return (
    <div style={{ maxWidth: "36rem" }}>
      {session.history.canUndo ? (
        <button type="button" className="secondary-button" onClick={session.history.undo}>
          {trip.text("undo")}
        </button>
      ) : (
        <button type="button" className="secondary-button" onClick={() => setOpen(true)}>
          {trip.text(
            separate
              ? "alternativeSeparate"
              : scenario === "Collapse"
                ? "alternativeCollapse"
                : scenario === "Remove item"
                  ? "alternativeRemove"
                  : "alternativeRemoveOption",
          )}
        </button>
      )}
      <Entries sample={sample} scenario={scenario} dayId={saturday} />
      {open &&
        choice &&
        option &&
        (separate || scenario === "Remove item" ? (
          <ConfirmItem
            {...props}
            option={option}
            action={{
              kind: separate ? "separate" : "remove",
              optionId: option.id,
              itemId: "bakery",
            }}
          />
        ) : (
          <ConfirmRemoval
            {...props}
            choices={trip.choices}
            choice={choice}
            close={close}
            {...(scenario !== "Collapse" && { option })}
          />
        ))}
    </div>
  );
}

export default {
  title: "Components/Alternatives/Alternative confirmation",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Collapse", "Remove item", "Separate linked item"],
    },
  },
  render: ({ scenario }) => (
    <TripComponents scenario={scenario}>
      {(sample) => <Confirmation sample={sample} scenario={scenario} />}
    </TripComponents>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Alternative confirmation" };
