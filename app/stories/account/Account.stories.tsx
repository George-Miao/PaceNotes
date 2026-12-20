import type { Meta } from "@storybook/react-vite";
import { desktop, grants } from "./fixtures";
import { Keys } from "./Keys";

export default {
  title: "Views/Account",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: [
        "Populated",
        "Empty",
        "API keys only",
        "Key issued",
        "Loading",
        "Error",
        "External access off",
        "Gohan off",
      ],
    },
  },
  render: ({ scenario }) => (
    <Keys
      scenario={scenario}
      initial={scenario === "Empty" ? [] : scenario === "API keys only" ? [desktop] : grants}
      gohan={scenario !== "Gohan off"}
    />
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Account" };
