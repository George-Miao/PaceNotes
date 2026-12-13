import { describe, expect, it } from "vitest";
import { buildCalendarLayout } from "~/features/trip/calendar-layout";
import { itemForCreate } from "~/features/trip/model";
import {
  adjustmentForItem,
  changesForItemGesture,
  type ItemGesture,
  itemGestureMembers,
  previewsForItemGesture,
} from "./calendar-item-gestures";

const first = "2027-04-10";
const last = "2027-04-11";
const days = [first, last].map((date) => ({ id: date, date }));
const dayIndex = new Map(days.map((day, index) => [day.id, index]));

describe("calendar gestures on a day that starts at 06:00", () => {
  it("does not round an end at 06:00 into the next planning day", () => {
    const item = itemForCreate("place", last, {
      id: "early",
      startTime: "05:05",
      durationMinutes: 40,
    });
    const segment = buildCalendarLayout(days, [item], new Map(), 6)[1]?.segments[0];
    if (!segment) throw new Error("Missing last calendar segment");

    const longer = adjustmentForItem(segment, "longer", dayIndex, days, 6);
    expect(longer).toMatchObject({ dayId: last, startTime: "05:05", durationMinutes: 55 });
    expect(longer?.extendThrough).toBeUndefined();
  });

  it.each([
    { startTime: "23:30", extendThrough: undefined },
    { startTime: "05:00", extendThrough: undefined },
    { startTime: "05:30", extendThrough: "2027-04-12" },
    { startTime: "05:55", extendThrough: "2027-04-12" },
  ])(
    "moves a one-hour item at $startTime to the last day without shifting its start",
    ({ startTime, extendThrough }) => {
      const item = itemForCreate("place", first, { id: "visit", startTime, durationMinutes: 60 });
      const layout = buildCalendarLayout(days, [item], new Map(), 6);
      const segment = layout[0]?.segments[0];
      if (!segment) throw new Error("Missing first calendar segment");
      const members = itemGestureMembers([item], segment, dayIndex, 6);
      const primary = members[0];
      if (!primary) throw new Error("Missing calendar drag origin");
      const gesture: ItemGesture = {
        type: "item",
        item,
        edge: "move",
        active: true,
        dragBox: null,
        pointerId: 1,
        startX: 0,
        startY: 0,
        startScrollLeft: 0,
        startScrollTop: 0,
        startAbsolute: primary.startAbsolute,
        endAbsolute: primary.endAbsolute,
        members,
      };
      const preview = previewsForItemGesture(gesture, { dayDelta: 1, minuteDelta: 0 }, days, 6);
      const [drag] = changesForItemGesture(gesture, preview.group, dayIndex, days, layout, 6);
      const keyboard = adjustmentForItem(segment, "next-day", dayIndex, days, 6);
      for (const change of [drag, keyboard]) {
        expect(change).toMatchObject({ dayId: last, startTime, durationMinutes: 60 });
        expect(change?.extendThrough).toBe(extendThrough);
      }
    },
  );
});
