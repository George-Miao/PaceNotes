import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { ExpenseEditor } from "~/components/expenses/Editor";
import { ExpenseLedger } from "~/components/expenses/Ledger";
import { useLedger } from "./fixtures";
import { useLinkedItem } from "./linked-item";

type Args = { scenario: string; readOnly: boolean };

function Ledger({ scenario, readOnly }: Args) {
  const ledger = useLedger(scenario);
  const { snapshot, selectedFriendId } = ledger;
  const { onOpenItem, dialog } = useLinkedItem(ledger);
  const [editing, setEditing] = useState<string | null>(null);
  const expense = editing ? snapshot.expenses[editing] : null;
  return (
    <div style={{ containerType: "inline-size" }}>
      <ExpenseLedger
        snapshot={snapshot}
        selectedFriendId={selectedFriendId}
        friends={Object.values(snapshot.friends)}
        readOnly={readOnly}
        onOpenItem={onOpenItem}
        openExpense={setEditing}
      />
      {!readOnly && expense ? (
        <ExpenseEditor {...ledger} expense={expense} onClose={() => setEditing(null)} />
      ) : null}
      {!readOnly && dialog}
    </div>
  );
}

export default {
  title: "Components/Expenses/Expense ledger",
  render: Ledger,
  args: { scenario: "Populated", readOnly: false },
  argTypes: {
    scenario: { control: "select", options: ["Populated", "Empty", "Guest", "Rates refreshing"] },
  },
} satisfies Meta<Args>;

export const Example = { name: "Expense ledger" };
