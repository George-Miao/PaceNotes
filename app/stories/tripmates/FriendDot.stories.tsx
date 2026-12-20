import type { Meta } from "@storybook/react-vite";
import { FriendDot } from "~/components/tripmates/FriendName";
import { ana, friends, longName } from "./fixtures";

function Dots({ scenario }: { scenario: string }) {
  const group = scenario === "Single" ? [ana] : [...friends, longName];
  return (
    <div style={{ display: "flex", gap: "var(--space-3)", flexWrap: "wrap" }}>
      {group.map((friend) => (
        <span key={friend.id}>
          <FriendDot color={friend.color} /> {friend.name}
        </span>
      ))}
    </div>
  );
}

export default {
  title: "Components/Tripmates/Tripmate color dot",
  render: Dots,
  args: { scenario: "Populated" },
  argTypes: {
    scenario: { control: "select", options: ["Populated", "Single"] },
  },
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Tripmate color dot" };
