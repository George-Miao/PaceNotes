import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { CurrencyAmountInput } from "~/components/expenses/CurrencyAmountInput";
import { parsedAmount } from "~/components/expenses/helpers";
import { useConversionPreview } from "~/components/expenses/useConversionPreview";
import { useAmountVisibility } from "~/features/expense/visibility";
import { useTripText } from "~/features/trip/language";

function CurrencyAmount({ scenario }: { scenario: string }) {
  const text = useTripText();
  const { visible } = useAmountVisibility();
  const [amount, setAmount] = useState(scenario === "Empty" ? "" : "52.80");
  const [currency, setCurrency] = useState(scenario === "Rate unavailable" ? "AED" : "USD");
  const preview = useConversionPreview(
    null,
    visible ? parsedAmount(amount, currency) : null,
    currency,
    "EUR",
    "2026-09-17",
  );
  return (
    <div className="field">
      <label htmlFor="train-fare">{text("expenseAmount")}</label>
      <CurrencyAmountInput
        currencyId="train-currency"
        amountId="train-fare"
        currency={currency}
        amount={amount}
        onCurrencyChange={(value) => {
          setCurrency(value);
          setAmount("");
        }}
        onAmountChange={setAmount}
        amountDisabled={scenario === "Disabled"}
        currencyDisabled={scenario === "Disabled"}
        preview={preview}
      />
    </div>
  );
}

export default {
  title: "Components/Expenses/Currency amount input",
  render: CurrencyAmount,
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Empty", "Rate unavailable", "Disabled"],
    },
  },
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Currency amount input" };
