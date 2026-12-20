import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { type PlannerSchedule, TimePromptDialog } from "~/components/planner/usePlannerSchedule";
import { useTripText } from "~/features/trip/language";
import { createInitialSnapshot, itemTimeIssue, type TimeChoice } from "~/features/trip/model";
import { tripId } from "./fixtures";

function TimePrompt({ scenario }: { scenario: string }) {
  const text = useTripText();
  const missing = scenario === "Missing time";
  const date = missing ? "2027-03-14" : "2027-11-07";
  const time = missing ? "02:30" : "01:30";
  const [snapshot] = useState(() =>
    createInitialSnapshot(tripId, {
      title: "New York weekend",
      startDate: date,
      endDate: date,
      timeZone: "America/New_York",
      destination: { placeId: "new-york" },
    }),
  );
  const [choice, setChoice] = useState<TimeChoice>();
  const [issue] = useState(() =>
    itemTimeIssue({ dayId: date, startTime: time, lodging: null }, snapshot.timeZone),
  );
  const prompt = issue && { issue, snapshot, choose: setChoice };
  const [timePrompt, setTimePrompt] = useState<PlannerSchedule["timePrompt"]>(prompt);
  return (
    <>
      <button type="button" className="secondary-button" onClick={() => setTimePrompt(prompt)}>
        {text("timeChoice")} · {date} {time}
        {choice && issue?.offsets?.[choice === "earlier" ? 0 : 1]}
      </button>
      <TimePromptDialog
        trip={{ snapshot: scenario === "Changed" ? { ...snapshot } : snapshot, paused: false }}
        time={{ timePrompt, setTimePrompt }}
        stacked={false}
      />
    </>
  );
}

export default {
  title: "Components/Entry editing/Time prompt",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: { control: "select", options: ["Populated", "Missing time", "Changed"] },
  },
  render: ({ scenario }) => <TimePrompt scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Time prompt" };
