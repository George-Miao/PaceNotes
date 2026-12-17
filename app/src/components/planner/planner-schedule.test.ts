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

  it.each([15, 30])(
    "allows a %i-minute earlier occurrence that ends by the later occurrence",
    (minutes) => {
      const later = { ...stop("01:10"), timeChoice: "later" as const };
      const earlier = { ...stop("01:40", minutes), timeChoice: "earlier" as const };
      expect(buildScheduleWarnings([later, earlier], [], date, zone, "en", 6).size).toBe(0);
    },
  );

  it("warns the visit that starts later even when it appears first on the clock", () => {
    const later = { ...stop("01:10"), timeChoice: "later" as const };
    const earlier = { ...stop("01:40", 45), timeChoice: "earlier" as const };
    const warnings = buildScheduleWarnings([later, earlier], [], date, zone, "en", 6);
    expect(warnings.get(later.id)).toEqual(["Overlaps 01:40."]);
    expect(warnings.has(earlier.id)).toBe(false);
  });

  it("breaks ties between equal instants in itinerary order", () => {
    const first = { ...stop("01:10"), timeChoice: "later" as const };
    const second = { ...first, id: "second", title: "Second" };
    const warnings = buildScheduleWarnings([first, second], [], date, zone, "en", 6);
    expect(warnings.get(second.id)).toEqual(["Overlaps 01:10."]);
    expect(warnings.has(first.id)).toBe(false);
  });

  it("keeps an unresolved repeated time out of overlap comparisons", () => {
    const unresolved = stop("01:05", 60);
    const later = { ...stop("01:10"), timeChoice: "later" as const };
    const warnings = buildScheduleWarnings([unresolved, later], [], date, zone, "en", 6);
    expect(warnings.get(unresolved.id)).toEqual([
      "This local time is missing or ambiguous because of a clock change.",
    ]);
    expect(warnings.has(later.id)).toBe(false);
  });

  it("uses the saved date for a gap after the calendar rolls past midnight", () => {
    const item = { ...stop("02:15"), dayId: "2027-03-14" };
    const warnings = buildScheduleWarnings([item], [], item.dayId, zone, "en", 6);
    expect(warnings.get(item.id)).toEqual([
      "This local time is missing or ambiguous because of a clock change.",
    ]);
  });

  it("keeps an overnight overlap on the stop after midnight when the clocks fall back", () => {
    const late = stop("23:45", 45);
    const afterMidnight = stop("00:15");
    const warnings = buildScheduleWarnings([late, afterMidnight], [], date, zone, "en", 6);
    expect(warnings.get(afterMidnight.id)).toEqual(["Overlaps 23:45."]);
    expect(warnings.has(late.id)).toBe(false);
  });

  it("keeps a leading departure before a visit tied after rollover", () => {
    const departure = stop("00:15", 0);
    const evening = stop("23:15");
    expect(buildScheduleWarnings([departure, evening], [], date, zone, "en", 6).size).toBe(0);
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
