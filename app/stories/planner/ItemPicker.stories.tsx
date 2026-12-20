import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { ItemPicker, useCatalog } from "~/components/alternatives/Items";
import { places } from "../places/fixtures";
import { garden, itinerary } from "./fixtures";

function Picker({ scenario }: { scenario: string }) {
  const [trip] = useState(() => itinerary(scenario));
  const [items] = useState(() => Object.values(trip.items));
  const catalog = useCatalog(trip.choices ?? [], items, trip.days, places);
  const [selection, setSelection] = useState<Set<string> | string>(() =>
    scenario === "Single" ? garden.id : new Set([garden.id]),
  );
  return (
    <div style={{ maxWidth: "32rem" }}>
      <ItemPicker
        catalog={catalog}
        entries={catalog.common}
        selection={selection}
        onChange={(id) => {
          if (typeof selection === "string") setSelection(id);
          else {
            const next = new Set(selection);
            if (!next.delete(id)) next.add(id);
            setSelection(next);
          }
        }}
      />
    </div>
  );
}

export default {
  title: "Components/Alternatives/Alternative item picker",
  args: { scenario: "Populated" },
  argTypes: { scenario: { control: "select", options: ["Populated", "Single", "Empty"] } },
  render: ({ scenario }) => <Picker scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Alternative item picker" };
