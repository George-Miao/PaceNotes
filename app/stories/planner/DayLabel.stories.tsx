import type { Meta } from "@storybook/react-vite";
import { DayLabel, InboxLabel } from "~/components/planner/DayLabel";
import { tripDates } from "~/features/trip/model";
import { arrival, departure } from "./fixtures";

export default {
  title: "Components/Planner/Day label",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: { control: "select", options: ["Populated", "Long trip", "Inbox"] },
  },
  render: ({ scenario }) => (
    <div className="day-summary">
      {scenario === "Inbox" ? (
        <InboxLabel />
      ) : (
        tripDates(arrival, scenario === "Long trip" ? "2027-05-08" : departure).map(
          (date, index) => <DayLabel key={date} date={date} index={index} />,
        )
      )}
    </div>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Day label" };
