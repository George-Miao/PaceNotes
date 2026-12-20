import type { Meta } from "@storybook/react-vite";
import { Workspace } from "./TripPreview";

export default {
  title: "Views/Public itinerary",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Calendar", "Empty", "Private", "Unavailable"],
    },
  },
  render: ({ scenario }) => (
    <Workspace scenario={scenario} calendar={scenario === "Calendar"} visitor />
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Public itinerary" };
