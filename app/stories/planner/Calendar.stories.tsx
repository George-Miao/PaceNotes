import type { Meta } from "@storybook/react-vite";
import { Workspace } from "./TripPreview";

export default {
  title: "Views/Calendar",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Overlap", "Empty", "One day", "Long trip", "Public"],
    },
  },
  render: ({ scenario }) => <Workspace scenario={scenario} calendar />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Calendar" };
