import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { TitleField } from "~/components/planner/TitleField";
import { useTripText } from "~/features/trip/language";
import { title } from "./fixtures";

function Title({ scenario }: { scenario: string }) {
  const [value, setValue] = useState(
    scenario === "Empty"
      ? ""
      : scenario === "Long title"
        ? "Kyoto in blossom · a long weekend of gardens, temples and riverside walks"
        : title,
  );
  const text = useTripText();
  return (
    <div className="planner-header-title" style={{ maxWidth: "18rem" }}>
      <TitleField
        label={text("tripTitle")}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        maxLength={200}
      />
    </div>
  );
}

export default {
  title: "Components/Trip management/Trip title field",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: { control: "select", options: ["Populated", "Long title", "Empty"] },
  },
  render: ({ scenario }) => <Title scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Trip title field" };
