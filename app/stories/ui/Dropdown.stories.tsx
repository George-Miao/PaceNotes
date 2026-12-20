import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { Dropdown } from "~/components/ui/Dropdown";

function Picker({ scenario }: { scenario: string }) {
  const [value, select] = useState(scenario === "Placeholder" ? "" : "kyoto");
  const grouped = scenario === "Grouped";
  return (
    <Dropdown
      label="Destination"
      value={value}
      onChange={select}
      disabled={scenario === "Disabled"}
      compact={scenario === "Compact"}
      options={
        scenario === "Empty"
          ? []
          : [
              { value: "kyoto", label: "Kyoto", ...(grouped && { groupLabel: "Kansai" }) },
              { value: "nara", label: "Nara", disabled: true, separatorAfter: grouped },
              { value: "tokyo", label: "Tokyo", ...(grouped && { groupLabel: "Kanto" }) },
              { value: "yokohama", label: "Yokohama", muted: true },
            ]
      }
    />
  );
}
export default {
  title: "Components/Shared UI/Dropdown",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Empty", "Disabled", "Grouped", "Compact", "Placeholder"],
    },
  },
  render: ({ scenario }) => <Picker scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Dropdown" };
