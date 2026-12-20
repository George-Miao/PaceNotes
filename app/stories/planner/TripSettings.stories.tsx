import type { Meta } from "@storybook/react-vite";
import { useEffect, useEffectEvent } from "react";
import { useTripDialogs } from "~/components/planner/useTripDialogs";
import { type Sample, TripComponents } from "./TripComponents";

function Settings({ trip, session, navigation }: Sample) {
  const { controls, settingsDialog } = useTripDialogs(trip, session.settings, navigation);
  const { openSettings } = controls;
  const open = useEffectEvent(openSettings);
  useEffect(() => {
    open();
  }, []);
  return (
    <>
      <button className="secondary-button" type="button" onClick={openSettings}>
        {trip.text("tripSettings")}
      </button>
      {settingsDialog}
    </>
  );
}

export default {
  title: "Components/Trip management/Trip settings",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: { control: "select", options: ["Populated", "Link-only", "Empty", "Long trip"] },
  },
  render: ({ scenario }) => (
    <TripComponents scenario={scenario}>{(sample) => <Settings {...sample} />}</TripComponents>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Trip settings" };
