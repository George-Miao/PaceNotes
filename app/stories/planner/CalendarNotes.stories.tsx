import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { NoteStack } from "~/components/calendar/Notes";
import { MarkdownPreview } from "~/components/ui/MarkdownPreview";
import type { TripItem } from "~/features/trip/model";
import { note, reminder } from "./fixtures";

function Notes({ scenario }: { scenario: string }) {
  const [selected, setSelected] = useState<TripItem>();
  const owners = new Map<string, string>();
  if (scenario === "Alternative") owners.set(note.id, "sun");
  return (
    <div style={{ maxWidth: "24rem", textAlign: "center" }}>
      <div data-calendar-day-header>
        <NoteStack
          notes={scenario === "Single" ? [note] : [note, reminder]}
          owners={owners}
          onSelect={(item) => setSelected((active) => (active === item ? undefined : item))}
          draggable={false}
        />
      </div>
      {selected && <MarkdownPreview source={selected.details} />}
    </div>
  );
}

export default {
  title: "Components/Calendar/Calendar notes",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: { control: "select", options: ["Populated", "Single", "Alternative"] },
  },
  render: ({ scenario }) => <Notes scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Calendar notes" };
