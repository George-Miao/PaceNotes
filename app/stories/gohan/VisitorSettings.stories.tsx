import type { Meta } from "@storybook/react-vite";
import { VisitorSettings } from "~/components/gohan/LayerSetting";
import { GohanStory } from "./fixtures";

export default {
  title: "Components/Gohan/Visitor settings",
  args: { scenario: "Populated" },
  argTypes: { scenario: { control: "select", options: ["Populated", "Off"] } },
  render: ({ scenario }) => (
    <GohanStory scenario={scenario}>
      {(gohan) => (
        <>
          <VisitorSettings />
          <output>{gohan.layerEnabled ? "Gohan layer on" : "Gohan layer off"}</output>
        </>
      )}
    </GohanStory>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Visitor settings" };
