import type { Meta } from "@storybook/react-vite";
import { SiteFrame } from "~/components/pages/SiteFrame";
import { WebAccountLinks } from "~/components/ui/WebAccountLinks";

export default {
  title: "Components/App shell/Site frame",
  args: { scenario: "Signed in" },
  argTypes: { scenario: { control: "select", options: ["Signed in", "Signed out", "Link only"] } },
  render: ({ scenario }) => {
    const access =
      scenario === "Signed out"
        ? "anonymous"
        : scenario === "Link only"
          ? "unconfigured"
          : "signed-in";
    return <SiteFrame account={<WebAccountLinks access={access} returnTo="/" />}>{null}</SiteFrame>;
  },
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Site frame" };
