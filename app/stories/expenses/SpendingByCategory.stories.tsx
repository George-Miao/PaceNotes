import type { Meta } from "@storybook/react-vite";
import { SpendingByCategory } from "~/components/expenses/SpendingByCategory";
import { hasStaleConversions } from "~/features/expense/money";
import { useLedger } from "./fixtures";

function Spending({ scenario }: { scenario: string }) {
  const { snapshot } = useLedger(scenario);
  return (
    <div style={{ maxWidth: "var(--size-dialog)" }}>
      <SpendingByCategory
        snapshot={snapshot}
        currency="EUR"
        stale={hasStaleConversions(snapshot)}
      />
    </div>
  );
}

export default {
  title: "Components/Expenses/Spending by category",
  render: Spending,
  args: { scenario: "Populated" },
  argTypes: {
    scenario: { control: "select", options: ["Populated", "Empty", "Rates refreshing"] },
  },
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Spending by category" };
