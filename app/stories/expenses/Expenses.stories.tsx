import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { ExpensesWorkspace } from "~/components/expenses/Workspace";
import { tickets, useLedger } from "./fixtures";
import { useLinkedItem } from "./linked-item";

function Expenses({ scenario }: { scenario: string }) {
  const ledger = useLedger(scenario);
  const { onOpenItem, dialog } = useLinkedItem(ledger);
  const [focusExpenseId, setFocusExpenseId] = useState(() => {
    if (scenario === "Expense removed") return crypto.randomUUID();
    return scenario === "Edit expense" ? tickets.id : null;
  });
  return (
    <main className="planner-body view-list" style={{ height: "100dvh" }}>
      <div className="planner-panel">
        <div className="planner-scroll">
          <ExpensesWorkspace
            {...ledger}
            onOpenItem={onOpenItem}
            focusExpenseId={focusExpenseId}
            onFocusExpense={setFocusExpenseId}
          />
          {dialog}
        </div>
      </div>
    </main>
  );
}

export default {
  title: "Views/Expenses",
  render: Expenses,
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: [
        "Populated",
        "Settled",
        "Rates refreshing",
        "Empty",
        "No tripmates",
        "No currency",
        "Guest",
        "Edit expense",
        "Expense removed",
      ],
    },
  },
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Expenses" };
