import type { Meta } from "@storybook/react-vite";
import { PhotoCredit } from "~/components/media/Photo";
import { landscape } from "../places/fixtures";

function Preview({ scenario }: { scenario: string }) {
  const photo =
    scenario === "Multiple authors"
      ? {
          ...landscape,
          authorAttributions: [...landscape.authorAttributions, { displayName: "青木", uri: null }],
        }
      : landscape;
  return (
    <div style={{ position: "relative", maxWidth: "26rem" }}>
      <img src={photo.url} alt="A garden and pond in autumn" width="100%" />
      <PhotoCredit photo={photo} />
    </div>
  );
}

export default {
  title: "Components/Media/Photo credit",
  args: { scenario: "Populated" },
  argTypes: { scenario: { control: "select", options: ["Populated", "Multiple authors"] } },
  render: Preview,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Photo credit" };
