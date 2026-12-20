import type { Meta } from "@storybook/react-vite";
import { EntryScope } from "~/components/alternatives/EntryScope";
import { optionOwners } from "~/features/trip/alternatives";
import { Entries } from "./Entries";
import { saturday } from "./fixtures";
import { type Sample, TripComponents } from "./TripComponents";

function Scope({ sample, scenario }: { sample: Sample; scenario: string }) {
  const { trip, session, alternatives } = sample;
  const id = scenario === "Exclusive" ? "river" : "bakery";
  const item = trip.snapshot.items[id];
  const options = optionOwners(trip.choices, id);
  const current = options.find((option) => option.id === trip.owners.get(id));
  return (
    <>
      {item && current ? (
        <EntryScope
          option={current.name}
          shared={options.length > 1}
          onRemove={() => alternatives.removeItem(item)}
          onDelete={() => alternatives.deleteEverywhere(item)}
        />
      ) : (
        <button type="button" className="secondary-button" onClick={session.history.undo}>
          {trip.text("undo")}
        </button>
      )}
      <Entries sample={sample} scenario={scenario} dayId={saturday} />
    </>
  );
}

export default {
  title: "Components/Alternatives/Entry scope",
  args: { scenario: "Populated" },
  argTypes: { scenario: { control: "select", options: ["Populated", "Exclusive"] } },
  render: ({ scenario }) => (
    <TripComponents scenario={scenario}>
      {(sample) => <Scope scenario={scenario} sample={sample} />}
    </TripComponents>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Entry scope" };
