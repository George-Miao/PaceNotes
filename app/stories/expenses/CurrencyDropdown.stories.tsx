import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { CurrencyDropdown } from "~/components/expenses/CurrencyDropdown";
import { useTripText } from "~/features/trip/language";

function Selector({ scenario }: { scenario: string }) {
  const text = useTripText();
  const [value, setValue] = useState(scenario === "Empty" ? "" : "EUR");
  return (
    <div className="field">
      <span>{text("tripCurrency")}</span>
      <CurrencyDropdown
        label={text("tripCurrency")}
        value={value}
        compact={scenario === "Compact"}
        disabled={scenario === "Disabled"}
        onChange={setValue}
      />
    </div>
  );
}

export default {
  title: "Components/Expenses/Currency dropdown",
  render: Selector,
  args: { scenario: "Populated" },
  argTypes: {
    scenario: { control: "select", options: ["Populated", "Empty", "Compact", "Disabled"] },
  },
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Currency dropdown" };
