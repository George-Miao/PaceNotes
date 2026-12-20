import type { Meta } from "@storybook/react-vite";
import { TermsPage } from "~/components/pages/StaticPage";

export default {
  title: "Views/Terms",
  args: { scenario: "Sign-in required" },
  argTypes: { scenario: { control: "select", options: ["Sign-in required", "Link only"] } },
  render: ({ scenario }) => <TermsPage authEnabled={scenario === "Sign-in required"} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Terms" };
