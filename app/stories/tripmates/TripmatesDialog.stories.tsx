import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { TripmatesDialog } from "~/components/expenses/TripmatesDialog";
import { FriendName } from "~/components/tripmates/FriendName";
import { useTripText } from "~/features/trip/language";
import { useLedger } from "../expenses/fixtures";

function Manage({ scenario }: { scenario: string }) {
  const { document, snapshot, selectedFriendId } = useLedger(scenario);
  const [selected, setSelected] = useState(selectedFriendId);
  const [open, setOpen] = useState(true);
  const text = useTripText();
  const current = selected ? snapshot.friends[selected] : null;
  return open ? (
    <TripmatesDialog
      snapshot={snapshot}
      document={document}
      selectedFriendId={selected}
      onSelectFriend={setSelected}
      onClose={() => setOpen(false)}
    />
  ) : (
    <button type="button" className="secondary-button" onClick={() => setOpen(true)}>
      {text("tripmates")}: {current ? <FriendName friend={current} /> : text("tripmateGuest")}
    </button>
  );
}

export default {
  title: "Components/Tripmates/Tripmates dialog",
  render: Manage,
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Guest", "No tripmates", "Archived only"],
    },
  },
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Tripmates dialog" };
