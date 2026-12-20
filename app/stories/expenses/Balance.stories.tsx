import type { Meta } from "@storybook/react-vite";
import { Balance } from "~/components/expenses/helpers";
import { FriendName } from "~/components/tripmates/FriendName";
import { balances } from "~/features/expense/money";
import { ana, jules, luca } from "../tripmates/fixtures";
import { useLedger } from "./fixtures";

function Balances({ scenario }: { scenario: string }) {
  const { snapshot } = useLedger("Populated");
  const amounts = balances(snapshot);
  const rows = [ana, luca, jules].filter((friend) => {
    const value = amounts[friend.id] ?? 0;
    if (scenario === "Positive") return value > 0;
    if (scenario === "Negative") return value < 0;
    if (scenario === "Settled") return value === 0;
    return true;
  });
  return (
    <div style={{ display: "grid", gap: "var(--space-3)" }}>
      {rows.map((friend) => (
        <div key={friend.id} style={{ display: "flex", gap: "var(--space-3)" }}>
          <FriendName friend={friend} />
          <Balance amountMinor={amounts[friend.id] ?? 0} currency="EUR" />
        </div>
      ))}
    </div>
  );
}

export default {
  title: "Components/Expenses/Balance",
  render: Balances,
  args: { scenario: "Populated" },
  argTypes: {
    scenario: { control: "select", options: ["Populated", "Positive", "Negative", "Settled"] },
  },
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Balance" };
