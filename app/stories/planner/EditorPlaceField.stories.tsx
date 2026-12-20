import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { EditorPlaceField } from "~/components/planner/EditorPlaceField";
import { useTripText } from "~/features/trip/language";
import type { PlaceReference } from "~/features/trip/model";
import { places } from "../places/fixtures";
import { garden } from "./fixtures";

function Place({ scenario }: { scenario: string }) {
  const [value, setValue] = useState<PlaceReference | null>(
    scenario === "Empty" ? null : garden.place,
  );
  const text = useTripText();
  return (
    <div style={{ maxWidth: "28rem" }}>
      <EditorPlaceField
        label={text("place")}
        value={value}
        places={places}
        compact={scenario === "Compact"}
        optional={scenario === "Optional"}
        onChange={setValue}
      />
    </div>
  );
}

export default {
  title: "Components/Entry editing/Editor place field",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: { control: "select", options: ["Populated", "Optional", "Compact", "Empty"] },
  },
  render: ({ scenario }) => <Place scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Editor place field" };
