import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { AmountInput } from "~/components/expenses/CurrencyAmountInput";
import { useTripText } from "~/features/trip/language";

function Amount({ scenario }: { scenario: string }) {
  const text = useTripText();
  const currency = scenario === "No decimals" ? "JPY" : "EUR";
  const [amount, setAmount] = useState(
    scenario === "Empty" ? "" : currency === "JPY" ? "5400" : "32.50",
  );
  return (
    <label className="field" htmlFor="expense-amount">
      <span>
        {text("expenseAmountPaid")} ({currency})
      </span>
      <AmountInput
        id="expense-amount"
        currency={currency}
        amount={amount}
        disabled={scenario === "Disabled"}
        onAmountChange={setAmount}
      />
    </label>
  );
}

export default {
  title: "Components/Expenses/Amount input",
  render: Amount,
  args: { scenario: "Populated" },
  argTypes: {
    scenario: { control: "select", options: ["Populated", "Empty", "No decimals", "Disabled"] },
  },
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Amount input" };
