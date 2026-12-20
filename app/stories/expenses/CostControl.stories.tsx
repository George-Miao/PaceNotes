import type { Meta } from "@storybook/react-vite";
import { ExpenseCostControl } from "~/components/expenses/CostControl";
import { lunch, train, useLedger } from "./fixtures";

function Cost({ scenario }: { scenario: string }) {
  const ledger = useLedger(scenario);
  const item = scenario === "Empty" ? lunch : train;
  return <ExpenseCostControl {...ledger} itemId={item.id} entryLabel={item.title} />;
}

export default {
  title: "Components/Expenses/Expense cost control",
  render: Cost,
  args: { scenario: "Populated" },
  argTypes: {
    scenario: { control: "select", options: ["Populated", "Empty", "Guest", "No currency"] },
  },
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Expense cost control" };
