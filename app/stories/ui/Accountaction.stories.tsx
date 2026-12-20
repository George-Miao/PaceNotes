import type { Meta } from "@storybook/react-vite";
import { AccountAction } from "~/components/ui/AccountAction";

export default {
  title: "Components/App shell/Account action",
  args: { scenario: "API keys" },
  argTypes: { scenario: { control: "select", options: ["API keys", "Gohan", "Sign out"] } },
  render: ({ scenario }) => (
    <div className="user-menu">
      <a
        href={
          scenario === "Sign out"
            ? "/auth/logout"
            : scenario === "Gohan"
              ? "/auth/gohan"
              : "/auth/account"
        }
      >
        <AccountAction
          action={scenario === "Sign out" ? "logout" : scenario === "Gohan" ? "gohan" : "keys"}
        />
      </a>
    </div>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Account action" };
