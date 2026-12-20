import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { GooglePlacePicker } from "~/components/places/GooglePlacePicker";
import { kyoto, places, soba } from "./fixtures";

const lodging = ["lodging"];

function Preview({ scenario }: { scenario: string }) {
  const [id, setId] = useState(scenario === "Populated" ? soba.placeId : "");
  return (
    <div
      style={{ maxWidth: "24rem" }}
      data-selection-error={scenario === "Selection error" ? "" : undefined}
    >
      <GooglePlacePicker
        label="Search places in Kyoto"
        bias={kyoto}
        includedPrimaryTypes={scenario === "Lodging only" ? lodging : undefined}
        onSelect={({ reference }) => setId(reference.placeId)}
      />
      {id && <output>{places.get(id)?.address}</output>}
    </div>
  );
}

export default {
  title: "Components/Places/Google place picker",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Lodging only", "Selection error"],
    },
  },
  render: Preview,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Google place picker" };
