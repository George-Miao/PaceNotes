import type { Meta } from "@storybook/react-vite";
import { RejectionPage } from "~/features/auth/GrantPages";
import { GrantPreview } from "./GrantPreview";

export default {
  title: "Views/Authorization error",
  args: { scenario: "Rejected" },
  argTypes: { scenario: { control: "select", options: ["Rejected", "Invalid key"] } },
  render: ({ scenario }) => (
    <GrantPreview>
      <RejectionPage message={scenario === "Invalid key" ? "grantInvalidKey" : "grantRejected"} />
    </GrantPreview>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Authorization error" };
