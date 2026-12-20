import type { Meta } from "@storybook/react-vite";
import { useEffect, useEffectEvent } from "react";
import { useTripDialogs } from "~/components/planner/useTripDialogs";
import { setPublicItinerary } from "../trips";
import { type Sample, TripComponents } from "./TripComponents";

function Share({ trip, session, navigation, scenario }: Sample & { scenario: string }) {
  const { controls, shareDialog } = useTripDialogs(trip, session.settings, navigation);
  const open = useEffectEvent(controls.share);
  const { tripId } = session.settings;
  useEffect(() => {
    if (scenario === "Public") void setPublicItinerary({ data: { id: tripId, enabled: true } });
    open();
  }, [scenario, tripId]);
  return (
    <>
      <button className="primary-button" type="button" onClick={controls.share}>
        {trip.text("share")}
      </button>
      {shareDialog}
    </>
  );
}

export default {
  title: "Components/Trip management/Share trip",
  args: { scenario: "Private" },
  argTypes: { scenario: { control: "select", options: ["Private", "Public", "Link-only"] } },
  render: ({ scenario }) => (
    <TripComponents scenario={scenario}>
      {(sample) => <Share {...sample} scenario={scenario} />}
    </TripComponents>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Share trip" };
