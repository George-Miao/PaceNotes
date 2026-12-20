import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { TripmatesDialog } from "~/components/expenses/TripmatesDialog";
import { FriendName } from "~/components/tripmates/FriendName";
import { TripmateJoinDialog } from "~/components/tripmates/JoinDialog";
import { createTripmate } from "~/features/collaboration/document";
import { useTripText } from "~/features/trip/language";
import { useLedger } from "../expenses/fixtures";

function Join({ scenario }: { scenario: string }) {
  const { document, snapshot } = useLedger(scenario);
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState(true);
  const text = useTripText();
  const current = selected ? snapshot.friends[selected] : null;
  const finish = (id: string | null) => {
    setSelected(id);
    setOpen(false);
  };
  return open ? (
    <TripmateJoinDialog
      friends={snapshot.friends}
      renderManager={(onClose) => (
        <TripmatesDialog
          snapshot={snapshot}
          document={document}
          selectedFriendId={selected}
          onSelectFriend={finish}
          onClose={onClose}
        />
      )}
      onCreate={(name, color) => {
        const id = crypto.randomUUID();
        createTripmate(document, { id, name, color, archived: false });
        return id;
      }}
      onClose={finish}
    />
  ) : (
    <button type="button" className="secondary-button" onClick={() => setOpen(true)}>
      {current ? <FriendName friend={current} /> : text("tripmateJoinTitle")}
    </button>
  );
}

export default {
  title: "Components/Tripmates/Tripmate join dialog",
  render: Join,
  args: { scenario: "Populated" },
  argTypes: {
    scenario: { control: "select", options: ["Populated", "No tripmates", "Archived only"] },
  },
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Tripmate join dialog" };
