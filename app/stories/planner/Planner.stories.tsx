import type { Meta } from "@storybook/react-vite";
import { Workspace } from "./TripPreview";

export default {
  title: "Views/Planner",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: [
        "Populated",
        "Calendar",
        "Empty",
        "Overlap",
        "Long trip",
        "Link-only",
        "Join",
        "Guest",
        "Loading",
        "Unavailable",
        "Reconnecting",
        "Offline",
        "Public",
      ],
    },
  },
  render: ({ scenario }) => <Workspace scenario={scenario} calendar={scenario === "Calendar"} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Planner" };
export const Loading = { args: { scenario: "Loading" } };
export const Reconnecting = { args: { scenario: "Reconnecting" } };
export const Offline = { args: { scenario: "Offline" } };
