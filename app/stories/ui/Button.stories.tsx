import type { Meta } from "@storybook/react-vite";
import { useState } from "react";

function Button({ scenario }: { scenario: string }) {
  const [submitted, setSubmitted] = useState(false);
  const variant =
    scenario === "Destructive"
      ? "danger"
      : ["Large", "Disabled"].includes(scenario)
        ? "primary"
        : scenario.toLowerCase();
  return (
    <button
      type="button"
      className={`${variant}-button${scenario === "Large" ? " large-button" : ""}`}
      disabled={scenario === "Disabled" || submitted}
      onClick={() => setSubmitted(true)}
    >
      {scenario === "Destructive"
        ? submitted
          ? "Trip removed"
          : "Remove trip"
        : submitted
          ? "Saved"
          : "Save changes"}
    </button>
  );
}
export default {
  title: "Components/Shared UI/Button",
  args: { scenario: "Primary" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Primary", "Secondary", "Ghost", "Text", "Destructive", "Disabled", "Large"],
    },
  },
  render: ({ scenario }) => <Button scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Button" };
