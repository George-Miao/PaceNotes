import type { Meta } from "@storybook/react-vite";
import { type CSSProperties, useState } from "react";
import { CalendarLodging } from "~/components/calendar/Lodging";
import { DayLabel } from "~/components/planner/DayLabel";
import { MarkdownPreview } from "~/components/ui/MarkdownPreview";
import { buildCalendarLodgingLayout } from "~/features/trip/calendar-layout";
import { lodgingForDates, type TripItem } from "~/features/trip/model";
import { places } from "../places/fixtures";
import { departure, itinerary, saturday, stay } from "./fixtures";

const { days } = itinerary("Populated");
const secondStay: TripItem = {
  ...stay,
  id: "second-stay",
  title: "Hinoki Inn · annex",
  dayId: saturday,
  lodging: lodgingForDates(saturday, departure),
  details: "Collect the annex key from reception.",
};
const style = {
  display: "grid",
  gridTemplateColumns: "0 repeat(3, minmax(0, 1fr))",
  maxWidth: "42rem",
  "--calendar-header-height": "0px",
} satisfies CSSProperties & { "--calendar-header-height": string };

function Lodging({ scenario }: { scenario: string }) {
  const [active, setActive] = useState<TripItem>();
  const stays = scenario === "Overlap" ? [stay, secondStay] : [stay];
  const visible = scenario === "Partial stay" ? days.slice(1) : days;
  return (
    <>
      <div style={style}>
        {visible.map((day, index) => (
          <div key={day.id} style={{ gridColumn: index + 2, gridRow: 1 }}>
            <DayLabel date={day.date} index={index} />
          </div>
        ))}
        <CalendarLodging
          calendar={{
            days: visible,
            language: "en",
            places,
            onSelect: (item) => setActive((current) => (current === item ? undefined : item)),
          }}
          layout={buildCalendarLodgingLayout(visible, stays)}
          controls={null}
        />
      </div>
      {active && <MarkdownPreview source={active.details} />}
    </>
  );
}

export default {
  title: "Components/Calendar/Calendar lodging",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: { control: "select", options: ["Populated", "Overlap", "Partial stay"] },
  },
  render: ({ scenario }) => <Lodging scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Calendar lodging" };
