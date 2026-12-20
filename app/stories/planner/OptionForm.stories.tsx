import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { ChoiceSelector } from "~/components/alternatives/Controls";
import { OptionForm } from "~/components/alternatives/Forms";
import { AssignItem, useCatalog } from "~/components/alternatives/Items";
import { Entries } from "./Entries";
import { saturday } from "./fixtures";
import { type Sample, TripComponents } from "./TripComponents";

function Options({ sample, scenario }: { sample: Sample; scenario: string }) {
  const { trip, data, alternatives } = sample;
  const { actions } = alternatives;
  const catalog = useCatalog(trip.choices, data.allItems, trip.snapshot.days, data.placeViews);
  const [open, setOpen] = useState(true);
  const choice = trip.choices[0];
  const option = choice?.options.find((entry) => entry.id === trip.displayed[choice.id]);
  const close = () => setOpen(false);
  const props = { actions, cancel: close, close };
  return (
    <div style={{ maxWidth: "36rem" }}>
      {choice && option && (
        <>
          <ChoiceSelector actions={actions} choice={choice} dayId={choice.dayId} />
          <button className="secondary-button" type="button" onClick={() => setOpen(true)}>
            {trip.text(
              scenario === "Assign"
                ? "alternativeAssign"
                : scenario === "Add"
                  ? "alternativeAddOption"
                  : scenario === "Rename"
                    ? "alternativeEditName"
                    : "alternativeEditOption",
            )}
          </button>
          {open &&
            (scenario === "Assign" ? (
              <AssignItem {...props} choice={choice} option={option} catalog={catalog} />
            ) : (
              <OptionForm
                {...props}
                choice={choice}
                rename={scenario === "Rename"}
                {...(scenario === "Populated" && { option })}
              />
            ))}
        </>
      )}
      <Entries sample={sample} scenario={scenario} dayId={saturday} />
    </div>
  );
}

export default {
  title: "Components/Alternatives/Option editor",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: { control: "select", options: ["Populated", "Add", "Rename", "Assign"] },
  },
  render: ({ scenario }) => (
    <TripComponents scenario={scenario}>
      {(sample) => <Options sample={sample} scenario={scenario} />}
    </TripComponents>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Option editor" };
