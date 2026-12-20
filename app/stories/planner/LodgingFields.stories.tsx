import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { LodgingFields } from "~/components/planner/ItemFields";
import { departure, itinerary, stay } from "./fixtures";

const { days } = itinerary("Populated");

function Lodging({ scenario }: { scenario: string }) {
  const [value, setValue] = useState(stay.lodging);
  return (
    <div className="editor-grid" style={{ maxWidth: "32rem" }}>
      <LodgingFields
        days={days}
        value={value}
        editDate={scenario === "Departure" ? departure : null}
        onChange={setValue}
      />
    </div>
  );
}

export default {
  title: "Components/Entry editing/Lodging fields",
  args: { scenario: "Populated" },
  argTypes: { scenario: { control: "select", options: ["Populated", "Departure"] } },
  render: ({ scenario }) => <Lodging scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Lodging fields" };
