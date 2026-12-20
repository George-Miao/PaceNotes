import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { DestinationPicker } from "~/components/places/DestinationPicker";
import { kyoto, places } from "./fixtures";

function Preview({ scenario }: { scenario: string }) {
  const [id, setId] = useState(scenario === "Populated" ? kyoto.placeId : "");
  return (
    <div
      style={{ maxWidth: "24rem" }}
      data-selection-error={scenario === "Selection error" ? "" : undefined}
    >
      <DestinationPicker
        label="Destination"
        onSelect={({ reference }) => setId(reference.placeId)}
      />
      {id && <output>{places.get(id)?.displayName}</output>}
    </div>
  );
}

export default {
  title: "Components/Places/Destination picker",
  args: { scenario: "Populated" },
  argTypes: { scenario: { control: "select", options: ["Populated", "Empty", "Selection error"] } },
  render: Preview,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Destination picker" };
