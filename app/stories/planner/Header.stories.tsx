import type { Meta } from "@storybook/react-vite";
import { PlannerHeader } from "~/components/planner/Header";
import { usePlannerTripmates } from "~/components/planner/usePlannerTripmates";
import { useTripDialogs } from "~/components/planner/useTripDialogs";
import { type Sample, TripComponents } from "./TripComponents";

function Header({ session, trip, navigation, display, alternatives }: Sample) {
  const tripmates = usePlannerTripmates(trip, session.presence);
  const dialogs = useTripDialogs(trip, session.settings, navigation);
  return (
    <div className="planner" style={{ height: "auto" }}>
      <PlannerHeader
        trip={trip}
        title={session.settings.title}
        navigation={navigation}
        display={display}
        editing={{ session, tripmates: tripmates.controls, dialogs: dialogs.controls }}
        alternatives={alternatives}
      />
      {tripmates.dialogs}
      {dialogs.settingsDialog}
      {dialogs.shareDialog}
    </div>
  );
}

export default {
  title: "Components/Planner/Planner header",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Long trip", "Link-only", "Guest", "Reconnecting", "Offline"],
    },
  },
  render: ({ scenario }) => (
    <TripComponents scenario={scenario}>{(sample) => <Header {...sample} />}</TripComponents>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Planner header" };
