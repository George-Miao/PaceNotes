import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { ExpenseEditor } from "~/components/expenses/Editor";
import { useTripText } from "~/features/trip/language";
import { dinner, lodging, lunch, souvenirs, tickets, useLedger } from "./fixtures";

function Editor({ scenario }: { scenario: string }) {
  const ledger = useLedger(scenario);
  const text = useTripText();
  const [open, setOpen] = useState(true);
  const { expenses } = ledger.snapshot;
  const fromEntry = scenario === "From entry";
  const selected =
    scenario === "Equal split"
      ? lodging
      : scenario === "Exact split"
        ? dinner
        : scenario === "Archived payer"
          ? souvenirs
          : tickets;
  const expense = fromEntry
    ? Object.values(expenses).find((entry) => entry.itemId === lunch.id)
    : scenario === "Empty"
      ? Object.values(expenses)[0]
      : expenses[selected.id];
  return open ? (
    <ExpenseEditor
      {...ledger}
      expense={expense ?? null}
      fromEntry={fromEntry}
      initialItemId={fromEntry ? lunch.id : null}
      onClose={() => setOpen(false)}
    />
  ) : (
    <button type="button" className="primary-button" onClick={() => setOpen(true)}>
      {text(expense ? "expenseEditExpense" : "expenseAddExpense")}
    </button>
  );
}

export default {
  title: "Components/Expenses/Expense editor",
  render: Editor,
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: [
        "Populated",
        "Empty",
        "From entry",
        "Equal split",
        "Exact split",
        "Archived payer",
        "No currency",
      ],
    },
  },
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Expense editor" };
