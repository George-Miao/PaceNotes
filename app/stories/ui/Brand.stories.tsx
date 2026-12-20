import type { Meta } from "@storybook/react-vite";
import { Brand } from "~/components/ui/Brand";

export default {
  title: "Components/App shell/Brand",
  args: { scenario: "Full" },
  argTypes: { scenario: { control: "select", options: ["Full", "Compact"] } },
  render: ({ scenario }) => <Brand compact={scenario === "Compact"} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Brand" };
