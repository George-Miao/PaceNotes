import type { Meta } from "@storybook/react-vite";
import { MapPreview } from "../places/MapPreview";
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
