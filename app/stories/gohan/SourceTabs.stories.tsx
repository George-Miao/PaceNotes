import { Tabs } from "@base-ui/react/tabs";
import type { Meta } from "@storybook/react-vite";
import { SourceTabs } from "~/components/gohan/SourceTabs";
import { garden } from "../places/fixtures";
import { lunch } from "./actions";

function Preview({ scenario }: { scenario: string }) {
  const edit = scenario === "With editor";
  return (
    <Tabs.Root defaultValue="google" style={{ maxWidth: "24rem" }}>
      <SourceTabs
        label="Place details"
        {...(scenario !== "Populated" && {
          sources: { google: true, gohan: true, edit, googleRef: null },
        })}
      />
      <Tabs.Panel value="google">{garden.displayName}</Tabs.Panel>
      <Tabs.Panel value="gohan">{lunch.name}</Tabs.Panel>
      {edit && (
        <Tabs.Panel value="edit">
          <label className="field">
            <span>Title</span>
            <input defaultValue={garden.displayName} />
          </label>
        </Tabs.Panel>
      )}
    </Tabs.Root>
  );
}

export default {
  title: "Components/Gohan/Place source tabs",
  args: { scenario: "Populated" },
  argTypes: { scenario: { control: "select", options: ["Populated", "Icons", "With editor"] } },
  render: Preview,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Place source tabs" };
