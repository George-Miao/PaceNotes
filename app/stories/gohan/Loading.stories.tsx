import type { Meta } from "@storybook/react-vite";
import { PanelSkeleton, ReviewsSkeleton } from "~/components/gohan/Loading";

export default {
  title: "Components/Gohan/Gohan loading",
  args: { scenario: "Populated" },
  argTypes: { scenario: { control: "select", options: ["Populated", "New listing", "Reviews"] } },
  render: ({ scenario }) => (
    <div style={{ maxWidth: "32rem" }}>
      {scenario === "Reviews" ? (
        <ReviewsSkeleton />
      ) : (
        <PanelSkeleton listing={scenario === "New listing"} />
      )}
    </div>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Gohan loading" };
