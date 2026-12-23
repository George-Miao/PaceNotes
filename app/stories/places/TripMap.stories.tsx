import type { Meta } from "@storybook/react-vite";
import { MapPreview } from "./MapPreview";

export default {
  title: "Views/Trip map",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Grouped", "Details", "Arrival", "Empty", "Error"],
    },
  },
  render: ({ scenario }) => (
    <div style={{ height: "100dvh" }}>
      <MapPreview scenario={scenario} />
    </div>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Trip map" };
export const Grouped = { args: { scenario: "Grouped" } };
