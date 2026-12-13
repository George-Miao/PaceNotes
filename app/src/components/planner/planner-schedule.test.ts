import { describe, expect, it } from "vitest";
import { itemForCreate } from "~/features/trip/model";
import { buildScheduleWarnings, timeForPosition } from "./planner-schedule";

const date = "2027-11-07";
const zone = "America/New_York";

function stop(startTime: string, durationMinutes = 15) {
  return itemForCreate("place", date, {
    id: startTime,
    title: startTime,
    startTime,
    durationMinutes,
  });
}

describe("planner schedule", () => {
  it("compares repeated clock times using the saved occurrence", () => {
    const first = { ...stop("01:10", 45), timeChoice: "earlier" as const };
    const second = { ...stop("01:20"), timeChoice: "later" as const };
    expect(buildScheduleWarnings([first, second], [], date, zone, "en", 6).size).toBe(0);
    const warnings = buildScheduleWarnings(
      [first, { ...second, timeChoice: "earlier" }],
      [],
      date,
      zone,
      "en",
      6,
    );
    expect(warnings.get(second.id)).toEqual(["Overlaps 01:10."]);
  });

  it("uses the saved date for a gap after the calendar rolls past midnight", () => {
    const item = { ...stop("02:15"), dayId: "2027-03-14" };
    const warnings = buildScheduleWarnings([item], [], item.dayId, zone, "en", 6);
    expect(warnings.get(item.id)).toEqual([
      "This local time is missing or ambiguous because of a clock change.",
    ]);
  });

  it("calculates the gap between late and early entries across midnight", () => {
    const late = stop("23:30");
    const afterMidnight = stop("00:30");
    expect(buildScheduleWarnings([late, afterMidnight], [], date, "UTC", "en", 6).size).toBe(0);
    expect(timeForPosition([late, stop("14:00"), afterMidnight], 1, 6)).toBe("00:00");
    expect(timeForPosition([stop("23:45", 30), afterMidnight], 1, 6)).toBe("00:15");
    expect(timeForPosition([stop("23:45", 30), afterMidnight], 1, 0)).toBe("23:59");
  });
});
