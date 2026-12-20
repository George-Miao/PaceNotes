import { Icon } from "@iconify/react";
import star from "@iconify-icons/lucide/star";
import trash from "@iconify-icons/lucide/trash-2";
import type { Meta } from "@storybook/react-vite";
import { useState } from "react";

function Action({ scenario }: { scenario: string }) {
  const [active, setActive] = useState(false);
  const danger = scenario === "Destructive";
  return (
    <button
      type="button"
      disabled={scenario === "Disabled" || (danger && active)}
      className={`icon-button${danger ? " danger-icon" : ""}`}
      aria-label={danger ? (active ? "Removed" : "Remove stop") : "Favorite stop"}
      aria-pressed={danger ? undefined : active}
      onClick={() => setActive(!active)}
    >
      <Icon
        icon={danger ? trash : star}
        aria-hidden="true"
        style={{ fill: active ? "currentColor" : "none" }}
      />
    </button>
  );
}
export default {
  title: "Components/Shared UI/Icon button",
  args: { scenario: "Interactive" },
  argTypes: {
    scenario: { control: "select", options: ["Interactive", "Destructive", "Disabled"] },
  },
  render: ({ scenario }) => <Action scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Icon button" };
