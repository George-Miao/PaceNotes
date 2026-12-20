import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { LayerSetting } from "~/components/gohan/LayerSetting";

function Preview({ scenario }: { scenario: string }) {
  const [checked, setChecked] = useState(scenario === "Populated");
  return <LayerSetting checked={checked} onChange={setChecked} />;
}

export default {
  title: "Components/Gohan/Gohan layer setting",
  args: { scenario: "Populated" },
  argTypes: { scenario: { control: "select", options: ["Populated", "Off"] } },
  render: Preview,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Gohan layer setting" };
