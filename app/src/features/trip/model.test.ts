import { describe, expect, it } from "vitest";
import {
  arrivalTimeFor,
  createInitialSnapshot,
  durationBetween,
  effectiveTripLanguage,
  itemForCreate,
  lodgingForDates,
  lodgingLeaveTime,
  newTripSchema,
  reorder,
  resolveLocalTime,
  tripDates,
  tripItemSchema,
  tripSettingsSchema,
  validateItemTimes,
} from "./model";

const destination = {
  placeId: "place-1",
};

describe("trip model", () => {
  it("creates one fixed-date day for each date in the inclusive range", () => {
    const snapshot = createInitialSnapshot("trip-1", {
      title: "Japan route",
      startDate: "2027-01-01",
      endDate: "2027-01-03",
      destination,
      timeZone: "Asia/Tokyo",
    });

    expect(snapshot.days).toEqual([
      { id: "2027-01-01", date: "2027-01-01" },
      { id: "2027-01-02", date: "2027-01-02" },
      { id: "2027-01-03", date: "2027-01-03" },
    ]);
    expect(snapshot.timeZone).toBe("Asia/Tokyo");
    expect(snapshot).toMatchObject({
      tripLanguage: null,
      distanceUnit: "metric",
      defaultTravelMode: "DRIVING",
      calendarStartHour: 6,
    });
  });
  it("accepts calendar start hours from 00 through 23", () => {
    const settings = {
      startDate: "2027-01-01",
      endDate: "2027-01-05",
      tripLanguage: null,
      distanceUnit: "metric",
      defaultTravelMode: "DRIVING",
    } as const;

    expect(tripSettingsSchema.safeParse({ ...settings, calendarStartHour: 0 }).success).toBe(true);
    expect(tripSettingsSchema.safeParse({ ...settings, calendarStartHour: 23 }).success).toBe(true);
    expect(tripSettingsSchema.safeParse({ ...settings, calendarStartHour: -1 }).success).toBe(
      false,
    );
    expect(tripSettingsSchema.safeParse({ ...settings, calendarStartHour: 24 }).success).toBe(
      false,
    );
  });

  it("accepts named time zones but not fixed offsets or unknown zones in trip settings", () => {
    const settings = createInitialSnapshot("zone", {
      startDate: "2027-03-14",
      endDate: "2027-03-14",
      destination,
      timeZone: "America/New_York",
    });
    expect(tripSettingsSchema.parse(settings).timeZone).toBe("America/New_York");
    for (const timeZone of ["+01:00", "", "Unknown/City"]) {
      expect(tripSettingsSchema.safeParse({ ...settings, timeZone }).success).toBe(false);
    }
  });

  it("uses the UI language until the trip language is overridden", () => {
    expect(effectiveTripLanguage("ja", null)).toBe("ja");
    expect(effectiveTripLanguage("ja", "fr")).toBe("fr");
  });

  it("keeps only the Google Place ID in the validated trip", () => {
    const parsed = newTripSchema.parse({
      title: "Japan route",
      startDate: "2027-01-01",
      endDate: "2027-01-03",
      destination: { placeId: "place-1", name: "Google name", address: "Google address" },
      timeZone: "Asia/Tokyo",
    });

    expect(parsed.destination).toEqual({ placeId: "place-1" });
  });

  it("keeps only the Google Place ID in a validated itinerary item", () => {
    const parsed = tripItemSchema.parse({
      ...itemForCreate("place", "2027-01-01"),
      place: { placeId: "place-2", name: "Google name", latitude: 35 },
    });

    expect(parsed.place).toEqual({ placeId: "place-2" });
  });

  it("allows only direct Gohan restaurant links, with HTTP limited to loopback", () => {
    for (const origin of [
      "https://food.example",
      "http://localhost:8080",
      "http://127.0.0.1",
      "http://[::1]",
    ]) {
      const gohanUrl = `${origin}/p/A-12_b`;
      expect(itemForCreate("place", null, { place: destination, gohanUrl }).gohanUrl).toBe(
        gohanUrl,
      );
    }

    const item = itemForCreate("place", null, { place: destination });
    for (const gohanUrl of [
      "http://food.example/p/123",
      "http://localhost.example/p/123",
      "javascript:alert(1)",
      "file://localhost/p/123",
      "https://user:pass@food.example/p/123",
      "https://@food.example/p/123",
      "https://food.example/p/123?key=secret",
      "https://food.example/p/123#",
      "https://food.example/p/",
      "https://food.example/p/a/b",
      "https://food.example/p/a%2Fb",
      "https://food.example/other/../p/123",
      "https://food.example\\p\\123",
      `https://food.example/p/${"a".repeat(129)}`,
    ]) {
      expect(tripItemSchema.safeParse({ ...item, gohanUrl }).success).toBe(false);
    }
  });

  it("rejects an empty title for an item without an automatic place label", () => {
    expect(() => itemForCreate("note", null, { title: "   " })).toThrow();
  });

  it("keeps notes untimed even when older data contains timing fields", () => {
    expect(
      itemForCreate("note", "2027-01-01", {
        title: "Untimed note",
        startTime: "09:30",
        durationMinutes: 90,
      }),
    ).toMatchObject({ startTime: null, durationMinutes: 0 });
  });

  it("requires a selected place for new reservations and lodging", () => {
    expect(() => itemForCreate("reservation", "2027-01-01")).toThrow();
    expect(
      itemForCreate("reservation", "2027-01-01", {
        place: destination,
        startTime: "19:30",
      }).title,
    ).toBe("");
    expect(() => itemForCreate("lodging", "2027-01-01")).toThrow();
    expect(itemForCreate("lodging", "2027-01-01", { place: destination }).title).toBe("");
  });

  it("requires a date and time for new reservations", () => {
    expect(() =>
      itemForCreate("reservation", null, { place: destination, startTime: "19:30" }),
    ).toThrow("Choose a date and time");
    expect(() => itemForCreate("reservation", "2027-01-01", { place: destination })).toThrow(
      "Choose a date and time",
    );
  });

  it("allows either transport endpoint and rejects an unnamed custom method", () => {
    const item = itemForCreate("transport", null);
    expect(
      tripItemSchema.parse({
        ...item,
        transport: {
          mode: "plane",
          customMode: "",
          from: { ...destination, name: "Google name" },
          to: null,
        },
      }).transport,
    ).toEqual({ mode: "plane", customMode: "", from: destination, to: null });
    expect(
      tripItemSchema.safeParse({
        ...item,
        transport: { mode: "custom", customMode: " ", from: null, to: destination },
      }).success,
    ).toBe(false);
    expect(
      tripItemSchema.parse({
        ...item,
        transport: { mode: "custom", customMode: "Cable car", from: null, to: destination },
      }).transport?.to,
    ).toEqual(destination);
    expect(
      tripItemSchema.safeParse({
        ...item,
        transport: { mode: "plane", customMode: "", from: { placeId: "" }, to: null },
      }).success,
    ).toBe(false);
  });

  it("converts transport departure, arrival, and overnight durations", () => {
    expect(arrivalTimeFor("09:00", 90)).toBe("10:30");
    expect(durationBetween("09:00", "10:30")).toBe(90);
    expect(arrivalTimeFor("23:30", 105)).toBe("01:15");
    expect(durationBetween("23:30", "01:15")).toBe(105);
    expect(durationBetween("09:00", "09:00")).toBe(0);
  });

  it("converts elapsed travel time across clock changes and checks the arrival clock", () => {
    const spring = { date: "2027-03-14", timeZone: "America/New_York", choice: null };
    expect(durationBetween("01:30", "03:30", spring)).toBe(60);
    expect(arrivalTimeFor("01:30", 60, spring)).toBe("03:30");
    expect(() => durationBetween("01:30", "02:30", spring)).toThrow(/daylight-saving gap/);
    const fall = { ...spring, date: "2027-11-06" };
    expect(() => durationBetween("23:30", "01:30", fall)).toThrow(/ambiguous/);
    expect(durationBetween("23:30", "01:30", { ...fall, choice: "earlier" })).toBe(120);
    expect(durationBetween("23:30", "01:30", { ...fall, choice: "later" })).toBe(180);
  });

  it("shows the clock arrival for transport durations longer than one day", () => {
    expect(arrivalTimeFor("09:00", 25 * 60)).toBe("10:00");
  });

  it("preserves older items without transport metadata", () => {
    const { transport: _, ...legacy } = itemForCreate("note", "2027-01-01", {
      title: "Keep this note",
    });
    expect(tripItemSchema.parse(legacy)).toMatchObject({
      title: "Keep this note",
      transport: null,
    });
  });

  it("creates one stored leave time for each lodging morning", () => {
    const lodging = lodgingForDates("2027-01-01", "2027-01-03", {
      "2027-01-02": "09:15",
    });

    expect(lodging).toEqual({
      startDate: "2027-01-01",
      endDate: "2027-01-03",
      leaveTimes: {
        "2027-01-02": "09:15",
        "2027-01-03": "08:00",
      },
    });
    expect(lodgingLeaveTime(lodging, "2027-01-02")).toBe("09:15");
    expect(() => lodgingLeaveTime(lodging, "2027-01-04")).toThrow("Missing lodging leave time");
  });

  it("rejects a trip longer than 30 days", () => {
    expect(() =>
      newTripSchema.parse({
        title: "Too long",
        startDate: "2027-01-01",
        endDate: "2027-02-01",
        destination,
        timeZone: "Asia/Tokyo",
      }),
    ).toThrow();
  });

  it("does not return more than the validation limit while calculating dates", () => {
    expect(tripDates("2027-01-01", "2027-12-31")).toHaveLength(31);
  });

  it.each(["reject", "earlier", "later"] as const)(
    "rejects a missing time even with %s",
    (choice) => {
      const item = itemForCreate("transport", "2027-03-14", {
        startTime: "02:30",
        timeChoice: choice === "reject" ? null : choice,
      });
      expect(() => validateItemTimes(item, "America/New_York")).toThrow(/daylight-saving gap/);
      expect(() => resolveLocalTime("2027-03-14", "02:30", "America/New_York", choice)).toThrow(
        /daylight-saving gap/,
      );
    },
  );

  it("keeps the choice for a repeated clock time when creating an item", () => {
    const date = "2027-11-07";
    const time = "01:30";
    const zone = "America/New_York";
    const item = itemForCreate("reservation", date, {
      place: destination,
      startTime: time,
      timeChoice: "later",
    });
    expect(item.timeChoice).toBe("later");
    expect(resolveLocalTime(date, time, zone, item.timeChoice ?? "reject")).toBe(
      "2027-11-07T06:30:00Z",
    );
    expect(resolveLocalTime(date, time, zone, "earlier")).toBe("2027-11-07T05:30:00Z");
    expect(() => validateItemTimes({ ...item, timeChoice: null }, zone)).toThrow(/ambiguous/);
  });

  it("moves an item without changing the input order", () => {
    const input = ["a", "b", "c"];
    expect(reorder(input, 0, 2)).toEqual(["b", "c", "a"]);
    expect(input).toEqual(["a", "b", "c"]);
  });
});
