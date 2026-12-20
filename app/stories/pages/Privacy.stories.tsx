import type { Meta } from "@storybook/react-vite";
import { PrivacyPage } from "~/components/pages/StaticPage";

export default {
  title: "Views/Privacy",
  args: { scenario: "Sign-in required" },
  argTypes: { scenario: { control: "select", options: ["Sign-in required", "Link only"] } },
  render: ({ scenario }) => <PrivacyPage authEnabled={scenario === "Sign-in required"} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Privacy" };
