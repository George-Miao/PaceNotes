import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { NotesField } from "~/components/planner/NotesField";
import { note } from "./fixtures";

function Notes({ scenario }: { scenario: string }) {
  const [value, setValue] = useState(scenario === "Empty" ? "" : note.details);
  return (
    <div style={{ maxWidth: "32rem" }}>
      <NotesField value={value} rows={5} onChange={setValue} />
    </div>
  );
}

export default {
  title: "Components/Entry editing/Notes field",
  args: { scenario: "Populated" },
  argTypes: { scenario: { control: "select", options: ["Populated", "Empty"] } },
  render: ({ scenario }) => <Notes scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Notes field" };
