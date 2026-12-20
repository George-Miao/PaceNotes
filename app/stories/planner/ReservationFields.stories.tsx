import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { ReservationFields } from "~/components/planner/ItemFields";
import { lunch } from "./fixtures";

function Reservation({ scenario }: { scenario: string }) {
  const [value, setValue] = useState(scenario === "Empty" ? null : lunch.reservation);
  return (
    <div className="editor-grid" style={{ maxWidth: "32rem" }}>
      <ReservationFields value={value} onChange={setValue} />
    </div>
  );
}

export default {
  title: "Components/Entry editing/Reservation fields",
  args: { scenario: "Populated" },
  argTypes: { scenario: { control: "select", options: ["Populated", "Empty"] } },
  render: ({ scenario }) => <Reservation scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Reservation fields" };
