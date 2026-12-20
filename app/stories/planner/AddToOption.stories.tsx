import type { Meta } from "@storybook/react-vite";
import { AddToOption } from "~/components/alternatives/Controls";
import { Entries } from "./Entries";
import { choiceId, saturday } from "./fixtures";
import { TripComponents } from "./TripComponents";

export default {
  title: "Components/Alternatives/Add to option",
  args: { scenario: "Populated" },
  argTypes: { scenario: { control: "select", options: ["Populated", "Compact", "Rain route"] } },
  render: ({ scenario }) => (
    <TripComponents scenario={scenario}>
      {(sample) => {
        const option = sample.trip.displayed[choiceId];
        return (
          <>
            {option && (
              <AddToOption
                compact={scenario === "Compact"}
                onAdd={(type) => sample.editing.additions.addOptionItem(option, saturday, type)}
              />
            )}
            <Entries sample={sample} scenario={scenario} dayId={saturday} />
          </>
        );
      }}
    </TripComponents>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Add to option" };
