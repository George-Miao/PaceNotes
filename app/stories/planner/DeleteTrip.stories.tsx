import type { Meta } from "@storybook/react-vite";
import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { DeleteTripDialog } from "~/components/planner/DeleteTripDialog";
import { useTripText } from "~/features/trip/language";
import { title, tripId } from "./fixtures";

function Deletion({ scenario }: { scenario: string }) {
  const [open, setOpen] = useState(true);
  const text = useTripText();
  const router = useRouter();
  useEffect(() => router.subscribe("onResolved", () => setOpen(false)), [router]);
  return (
    <>
      <button type="button" className="danger-button" onClick={() => setOpen(true)}>
        {text("deleteTrip")}
      </button>
      {open && (
        <DeleteTripDialog
          tripId={tripId}
          title={scenario === "Long title" ? `${title} · gardens, markets and tea houses` : title}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

export default {
  title: "Components/Trip management/Delete trip dialog",
  args: { scenario: "Populated" },
  argTypes: { scenario: { control: "select", options: ["Populated", "Long title"] } },
  render: ({ scenario }) => <Deletion scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Delete trip dialog" };
