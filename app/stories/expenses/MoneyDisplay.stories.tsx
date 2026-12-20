import type { Meta } from "@storybook/react-vite";
import { MoneyDisplay } from "~/components/expenses/helpers";

function Amount({ scenario }: { scenario: string }) {
  if (scenario === "No decimals") return <MoneyDisplay amountMinor={3480} currency="JPY" />;
  if (scenario === "Three decimals") return <MoneyDisplay amountMinor={7205} currency="KWD" />;
  if (scenario === "Negative") return <MoneyDisplay amountMinor={-2340} currency="GBP" />;
  if (scenario === "Zero") return <MoneyDisplay amountMinor={0} currency="EUR" />;
  return <MoneyDisplay amountMinor={142850} currency="EUR" />;
}

export default {
  title: "Components/Expenses/Money display",
  render: Amount,
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Negative", "Zero", "No decimals", "Three decimals"],
    },
  },
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Money display" };
