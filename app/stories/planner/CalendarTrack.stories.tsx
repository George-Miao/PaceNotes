import type { Meta } from "@storybook/react-vite";
import type { CSSProperties } from "react";
import { CalendarTimeGutter, CalendarTrack } from "~/components/calendar/Track";
import { itemsInOrder, projectTrip } from "~/features/trip/alternatives";
import { buildCalendarLayout } from "~/features/trip/calendar-layout";
import { places } from "../places/fixtures";
import { itinerary } from "./fixtures";

const range = { startMinute: 0, endMinute: 540 };
const style = {
  display: "grid",
  gridTemplateColumns: "4.5rem minmax(0, 1fr)",
  maxWidth: "28rem",
  paddingBlock: "var(--space-3)",
  "--calendar-track-height": "36rem",
} satisfies CSSProperties & { "--calendar-track-height": string };

export default {
  title: "Components/Calendar/Calendar track",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: { control: "select", options: ["Populated", "Overlap", "Overnight", "Shared"] },
  },
  render: ({ scenario }) => {
    const trip = projectTrip(itinerary(scenario));
    const layout = buildCalendarLayout(
      trip.days,
      itemsInOrder(trip),
      new Map(),
      trip.calendarStartHour,
    );
    const column = layout[scenario === "Overnight" ? 1 : 0];
    return (
      <div style={style}>
        <CalendarTimeGutter range={range} calendarStartHour={trip.calendarStartHour} />
        {column && (
          <CalendarTrack
            column={column}
            calendarStartHour={trip.calendarStartHour}
            places={places}
            language="en"
            range={range}
            shared={scenario === "Shared"}
          />
        )}
      </div>
    );
  },
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Calendar track" };
