import type { Meta } from "@storybook/react-vite";
import { FriendName } from "~/components/tripmates/FriendName";
import { ana, jules, longName } from "./fixtures";

function Name({ scenario }: { scenario: string }) {
  const friend = scenario === "Archived" ? jules : scenario === "Long name" ? longName : ana;
  return <FriendName friend={friend} />;
}

export default {
  title: "Components/Tripmates/Tripmate name",
  render: Name,
  args: { scenario: "Populated" },
  argTypes: {
    scenario: { control: "select", options: ["Populated", "Archived", "Long name"] },
  },
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Tripmate name" };
