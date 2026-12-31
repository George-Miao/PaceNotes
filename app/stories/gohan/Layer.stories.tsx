import type { Meta } from "@storybook/react-vite";
import { PlannerMap } from "~/components/planner/Map";
import { MapPreview } from "../places/MapPreview";
import { TripComponents } from "../planner/TripComponents";
import { GohanStory } from "./fixtures";

export default {
  title: "Components/Gohan/Gohan map layer",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Empty", "Visitor", "Loading", "Error"],
    },
  },
  render: ({ scenario }) => (
    <div style={{ height: "85dvh" }}>
      <GohanStory scenario={scenario}>{() => <MapPreview scenario={scenario} />}</GohanStory>
    </div>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Gohan map layer" };

export const PlannerToolbar = {
  render: ({ scenario }: { scenario: string }) => (
    <TripComponents scenario="Populated">
      {({ trip, session, data, map, selection, editing, alternatives }) => (
        <GohanStory scenario={scenario}>
          {({ editable }) => (
            <div style={{ display: "grid", height: "85dvh" }}>
              <PlannerMap
                trip={trip}
                data={data}
                map={map}
                selection={selection}
                editing={
                  editable
                    ? { ...editing, session, changeAlternative: alternatives.changeAlternative }
                    : null
                }
                searchLabel={trip.text("addPlace")}
              />
            </div>
          )}
        </GohanStory>
      )}
    </TripComponents>
  ),
};
