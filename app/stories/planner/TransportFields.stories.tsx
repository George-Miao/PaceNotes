import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { TransportFields } from "~/components/planner/ItemFields";
import type { Transport } from "~/features/trip/model";
import { places } from "../places/fixtures";

function TransportEditor({ scenario }: { scenario: string }) {
  const [transport, setTransport] = useState<Transport>({
    from: null,
    to: scenario === "Empty" ? null : { placeId: "station" },
    mode: scenario === "Custom" ? "custom" : "train",
    customMode: scenario === "Custom" ? "Hotel shuttle" : "",
  });
  return (
    <div className="editor-grid" style={{ maxWidth: "32rem" }}>
      <TransportFields transport={transport} places={places} onChange={setTransport} />
    </div>
  );
}

export default {
  title: "Components/Entry editing/Transport fields",
  args: { scenario: "Populated" },
  argTypes: { scenario: { control: "select", options: ["Populated", "Empty", "Custom"] } },
  render: ({ scenario }) => <TransportEditor scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Transport fields" };
