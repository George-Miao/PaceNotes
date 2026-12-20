import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { SettlementEditor } from "~/components/expenses/SettlementEditor";
import type { Settlement } from "~/features/expense/model";
import { outstandingDebt } from "~/features/expense/money";
import { useTripText } from "~/features/trip/language";
import { ana, luca } from "../tripmates/fixtures";
import { transfer, useLedger } from "./fixtures";

function Editor({ scenario }: { scenario: string }) {
  const { document, snapshot } = useLedger(scenario);
  const text = useTripText();
  const [open, setOpen] = useState(true);
  const [settlement, setSettlement] = useState<Settlement | null>(() => {
    if (scenario === "Changed by a tripmate") return { ...transfer, note: "Apartment" };
    return scenario === "Populated" ? (snapshot.settlements[transfer.id] ?? null) : null;
  });
  const due =
    scenario === "Suggested" || scenario === "Overpayment"
      ? outstandingDebt(snapshot, luca.id, ana.id)
      : undefined;
  const saved = settlement
    ? snapshot.settlements[settlement.id]
    : Object.values(snapshot.settlements).find(({ id }) => id !== transfer.id);
  return open ? (
    <SettlementEditor
      document={document}
      snapshot={snapshot}
      settlement={settlement}
      fromId={luca.id}
      toId={ana.id}
      amountMinor={scenario === "Overpayment" ? (due ?? 0) + 1000 : due}
      onClose={() => setOpen(false)}
    />
  ) : (
    <button
      type="button"
      className="primary-button"
      onClick={() => {
        setSettlement(saved ?? null);
        setOpen(true);
      }}
    >
      {text(saved ? "expenseEditSettlement" : "expenseRecordSettlement")}
    </button>
  );
}

export default {
  title: "Components/Expenses/Settlement editor",
  render: Editor,
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: [
        "Populated",
        "Empty",
        "Suggested",
        "Overpayment",
        "Rates refreshing",
        "Changed by a tripmate",
        "No currency",
      ],
    },
  },
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Settlement editor" };
