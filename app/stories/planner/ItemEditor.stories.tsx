import type { Meta } from "@storybook/react-vite";
import { ItemEditorSkeleton } from "~/components/planner/ItemEditorSkeleton";
import { Entries } from "./Entries";
import { arrival, garden, lunch, note, saturday, stay, train } from "./fixtures";
import { TripComponents } from "./TripComponents";

const selected: Record<string, string> = {
  Populated: lunch.id,
  Place: garden.id,
  Note: note.id,
  Transport: train.id,
  Lodging: stay.id,
  "Linked option": "bakery",
  Inbox: "inbox",
};

export default {
  title: "Components/Entry editing/Item editor",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: [...Object.keys(selected), "Loading"],
    },
  },
  render: ({ scenario }) =>
    scenario === "Loading" ? (
      <div className="item-editor" style={{ maxWidth: "42rem" }}>
        <ItemEditorSkeleton item={lunch} />
      </div>
    ) : (
      <TripComponents scenario={scenario} selectedId={selected[scenario] ?? lunch.id}>
        {(sample) => (
          <Entries
            sample={sample}
            scenario={scenario}
            dayId={scenario === "Linked option" ? saturday : arrival}
          />
        )}
      </TripComponents>
    ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Item editor" };
