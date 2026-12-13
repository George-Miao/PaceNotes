import { expect, it } from "vitest";
import { createInitialSnapshot, itemForCreate, lodgingForDates } from "../trip/model";
import { ExternalError } from "./contract";
import { assertItemSchedule, assertItemTimes } from "./state.server";

const zone = "America/New_York";
const destination = { placeId: "stay" };

it("rejects a daylight-saving gap without moving the local clock", () => {
  const item = itemForCreate("place", "2027-03-14", { startTime: "02:30" });
  expect(() => assertItemTimes(item, zone)).toThrow(/daylight-saving gap/);
});

it("returns both offsets for a duplicate local time", () => {
  const item = itemForCreate("place", "2027-11-07", { startTime: "01:30" });
  try {
    assertItemTimes(item, zone);
    throw new Error("Expected an ambiguous local time error");
  } catch (error) {
    expect(error).toBeInstanceOf(ExternalError);
    expect(error).toMatchObject({
      code: "INVALID_PARAMS",
      data: { offsets: ["-04:00", "-05:00"] },
    });
  }
});

it("validates each lodging departure on its own civil date, including on a zone change", () => {
  const snapshot = createInitialSnapshot("trip", {
    startDate: "2027-03-12",
    endDate: "2027-03-15",
    timeZone: zone,
    destination,
  });
  const item = itemForCreate("lodging", snapshot.startDate, {
    place: destination,
    lodging: lodgingForDates(snapshot.startDate, snapshot.endDate, { "2027-03-14": "02:15" }),
    timeChoice: "later",
  });
  expect(() => assertItemSchedule(item, snapshot)).toThrow(/daylight-saving gap/);
  expect(() => assertItemTimes({ ...item, dayId: null }, zone)).toThrow(/daylight-saving gap/);
});

it("returns both possible offsets for a repeated lodging departure", () => {
  const item = itemForCreate("lodging", "2027-11-06", {
    place: destination,
    lodging: lodgingForDates("2027-11-06", "2027-11-07", { "2027-11-07": "01:45" }),
  });
  expect(() => assertItemTimes(item, zone)).toThrow(
    expect.objectContaining({
      code: "INVALID_PARAMS",
      data: { offsets: ["-04:00", "-05:00"] },
    }),
  );
});
