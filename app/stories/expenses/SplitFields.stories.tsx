import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { initialExpenseDraft } from "~/components/expenses/expense-draft";
import { MoneyDisplay } from "~/components/expenses/helpers";
import { ExpenseSplitFields } from "~/components/expenses/SplitFields";
import { useTripText } from "~/features/trip/language";
import { activeFriends, ana } from "../tripmates/fixtures";
import { dinner, lodging, tickets, useLedger } from "./fixtures";

function SplitFields({ scenario }: { scenario: string }) {
  const { snapshot, places } = useLedger(scenario);
  const text = useTripText();
  const expense =
    scenario === "Exact split" ? dinner : scenario === "Equal split" ? lodging : tickets;
  const [draft, setDraft] = useState(() => {
    const draft = initialExpenseDraft(snapshot, places, expense, ana.id, null, undefined);
    if (scenario === "Payer only") draft.splitKind = "payer";
    if (scenario === "Shares exceed total") draft.shares[ana.id] = "85.00";
    if (scenario === "Nobody selected") draft.participants = [];
    return draft;
  });
  return (
    <div className="field">
      <span>
        {text("expenseAmount")}:{" "}
        <MoneyDisplay currency={draft.currency} amountMinor={expense.amountMinor} />
      </span>
      <ExpenseSplitFields
        draft={draft}
        setDraft={setDraft}
        participants={activeFriends}
        amount={expense.amountMinor}
      />
    </div>
  );
}

export default {
  title: "Components/Expenses/Expense split fields",
  render: SplitFields,
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: [
        "Populated",
        "Payer only",
        "Equal split",
        "Exact split",
        "Nobody selected",
        "Shares exceed total",
      ],
    },
  },
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Expense split fields" };
