import type { Meta } from "@storybook/react-vite";
import { useTripDialogs } from "~/components/planner/useTripDialogs";
import { type Sample, TripComponents } from "./TripComponents";

function Share({ trip, session, navigation }: Sample) {
  const { controls, shareDialog } = useTripDialogs(trip, session.settings, navigation);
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
  args: { scenario: "Populated" },
  argTypes: { scenario: { control: "select", options: ["Populated", "Link-only"] } },
  render: ({ scenario }) => (
    <TripComponents scenario={scenario}>{(sample) => <Share {...sample} />}</TripComponents>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Share trip" };
