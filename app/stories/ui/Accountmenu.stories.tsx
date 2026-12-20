import type { Meta } from "@storybook/react-vite";
import { WebAccountLinks } from "~/components/ui/WebAccountLinks";

export default {
  title: "Components/App shell/Account menu",
  args: { scenario: "Signed in" },
  argTypes: { scenario: { control: "select", options: ["Signed in", "Anonymous", "Link only"] } },
  render: ({ scenario }) => (
    <header className="site-header">
      <WebAccountLinks
        access={
          scenario === "Signed in"
            ? "signed-in"
            : scenario === "Anonymous"
              ? "anonymous"
              : "unconfigured"
        }
        returnTo="/"
      />
    </header>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Account menu" };
