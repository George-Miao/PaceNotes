import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { itemForCreate, lodgingForDates } from "../trip/model";
import {
  addTripDay,
  addTripItem,
  applyCalendarItemChange,
  applyCalendarItemChanges,
  createTripUndoManager,
  deleteTripDay,
  initializeTripDocument,
  moveTripItem,
  normalizeTripDocument,
  readPublicItinerary,
  readTripDocument,
  removeTripItem,
  scheduleTripItem,
  setTripOrder,
  setTripSettings,
  updateTripItem,
  upsertExpense,
} from "./document";
import {
  copyOf,
  destination,
  expenseFor,
  financeIds,
  financialDocument,
  seedDocument,
} from "./document-fixtures";

describe("collaboration document", () => {
  it("publishes itinerary notes and map stops without ledger, tripmate or booking records", () => {
    const document = financialDocument();
    const day = "2027-01-01";
    addTripItem(
      document,
      itemForCreate("reservation", day, {
        id: "lunch",
        startTime: "12:00",
        place: { placeId: "tokyo-cafe" },
        title: "Lunch in Tokyo",
        details: "Meet outside",
        reservation: { provider: "Private booking account", confirmation: "PRIVATE-BOOKING-42" },
      }),
    );
    upsertExpense(document, {
      ...expenseFor(financeIds.meal, "lunch"),
      description: "PRIVATE-LEDGER-42",
    });
    // Extra properties from other Yjs clients must not leak through valid itinerary records.
    const days = document.getArray("days");
    days.insert(0, [{ id: day, date: day, wallet: "PRIVATE-WALLET-42" }]);
    updateTripItem(document, "lunch", { details: "Meet inside instead" });
    const result = readPublicItinerary(document);
    expect(result.days[0]).toEqual({ id: day, date: day });
    expect(result.items[0]).toMatchObject({
      title: "Lunch in Tokyo",
      details: "Meet inside instead",
      startTime: "12:00",
      place: { placeId: "tokyo-cafe" },
    });
    expect(result.items[0]).not.toHaveProperty("reservation");
    for (const key of ["currency", "friends", "expenses", "settlements"]) {
      expect(result).not.toHaveProperty(key);
    }
    const wire = JSON.stringify(result);
    expect(wire).not.toContain("PRIVATE-");
    expect(wire).not.toContain(financeIds.alice);
    expect(wire).not.toContain("Alice");
    document.destroy();
  });

  it("keeps the saved Gohan link with its place through edits, replacement and undo", () => {
    const document = seedDocument();
    const gohanUrl = "https://food.example/p/cafe";
    addTripItem(document, itemForCreate("place", null, { id: "lunch", place: destination }));
    updateTripItem(document, "lunch", { gohanUrl });
    updateTripItem(document, "lunch", { place: { ...destination }, details: "Meet outside" });
    const history = createTripUndoManager(document);
    expect(readPublicItinerary(document).items[0]).toMatchObject({
      gohanUrl,
      details: "Meet outside",
    });

    updateTripItem(document, "lunch", { place: { placeId: "another" } });
    expect(readTripDocument(document).items.lunch?.gohanUrl).toBeNull();
    history.undo();
    expect(readTripDocument(document).items.lunch).toMatchObject({ place: destination, gohanUrl });

    const replacement = "https://new.example/p/another";
    updateTripItem(document, "lunch", { place: { placeId: "another" }, gohanUrl: replacement });
    expect(readTripDocument(document).items.lunch?.gohanUrl).toBe(replacement);
    updateTripItem(document, "lunch", { gohanUrl: null });
    expect(readPublicItinerary(document).items[0]).not.toHaveProperty("gohanUrl");
    document.destroy();
  });

  it("seeds only the Gohan link and rejects invalid replacements without losing it", () => {
    const source = seedDocument();
    const snapshot = readTripDocument(source);
    const gohanUrl = "https://food.example/p/cafe";
    const item = {
      ...itemForCreate("place", null, { id: "lunch", place: destination, gohanUrl }),
      restaurant: { name: "Transient restaurant", wanted: true },
    };
    snapshot.items.lunch = item;
    snapshot.order.push(item.id);
    const document = new Y.Doc();
    initializeTripDocument(document, snapshot);

    expect(JSON.stringify(document.getMap("items").toJSON())).not.toContain("Transient restaurant");
    expect(() => updateTripItem(document, item.id, { gohanUrl: "javascript:alert(1)" })).toThrow();
    expect(readPublicItinerary(document).items[0]).toMatchObject({ gohanUrl, place: destination });
    document.destroy();
    source.destroy();
  });

  it("does not attach a concurrent Gohan link to a replacement place", () => {
    const document = seedDocument();
    addTripItem(document, itemForCreate("place", null, { id: "lunch", place: destination }));
    const remote = copyOf(document);
    updateTripItem(remote, "lunch", { gohanUrl: "https://food.example/p/cafe" });
    updateTripItem(document, "lunch", { place: { placeId: "bakery" } });
    Y.applyUpdate(document, Y.encodeStateAsUpdate(remote));
    expect(readTripDocument(document).items.lunch).toMatchObject({
      place: { placeId: "bakery" },
      gohanUrl: null,
    });
    expect(readPublicItinerary(document).items[0]).not.toHaveProperty("gohanUrl");
    remote.destroy();
    document.destroy();
  });

  it("uses default settings for documents without settings metadata", () => {
    expect(readTripDocument(new Y.Doc())).toMatchObject({
      destination: { placeId: "" },
      tripLanguage: null,
      distanceUnit: "metric",
      defaultTravelMode: "DRIVING",
      calendarStartHour: 6,
    });
  });
  it.each([
    [undefined, 6],
    [24, 0],
    [30, 6],
  ] as const)("normalizes legacy calendar hours %s to start hour %s", (legacyHours, startHour) => {
    const document = new Y.Doc();
    const metadata = document.getMap<unknown>("metadata");
    if (legacyHours !== undefined) metadata.set("calendarHours", legacyHours);

    normalizeTripDocument(document);

    expect(readTripDocument(document).calendarStartHour).toBe(startHour);
    expect(metadata.get("calendarStartHour")).toBe(startHour);
    expect(metadata.has("calendarHours")).toBe(false);
  });

  it("migrates the shared legacy language to a trip language override", () => {
    const document = new Y.Doc();
    const metadata = document.getMap<unknown>("metadata");
    metadata.set("language", "ja");

    normalizeTripDocument(document);

    expect(readTripDocument(document).tripLanguage).toBe("ja");
    expect(metadata.has("language")).toBe(false);
    expect(metadata.has("uiLanguage")).toBe(false);
  });

  it("updates all trip settings in one transaction", () => {
    const document = seedDocument();
    addTripItem(
      document,
      itemForCreate("note", "2027-01-01", { id: "outside-range", title: "Outside range" }),
    );
    let transactions = 0;
    document.on("afterTransaction", (transaction) => {
      if (transaction.origin === "trip-settings") transactions += 1;
    });

    setTripSettings(document, {
      startDate: "2027-01-02",
      endDate: "2027-01-04",
      tripLanguage: "fr",
      distanceUnit: "imperial",
      defaultTravelMode: "WALKING",
      calendarStartHour: 17,
    });

    expect(transactions).toBe(1);
    expect(readPublicItinerary(document)).toMatchObject({
      calendarStartHour: 17,
      distanceUnit: "imperial",
    });
    expect(readTripDocument(document)).toMatchObject({
      startDate: "2027-01-02",
      endDate: "2027-01-04",
      days: [
        { id: "2027-01-02", date: "2027-01-02" },
        { id: "2027-01-03", date: "2027-01-03" },
        { id: "2027-01-04", date: "2027-01-04" },
      ],
      items: {
        "outside-range": { dayId: null },
      },
      tripLanguage: "fr",
      distanceUnit: "imperial",
      defaultTravelMode: "WALKING",
      calendarStartHour: 17,
    });
  });

  it("adds one trip day at either edge", () => {
    const document = seedDocument();

    expect(addTripDay(document, "before")).toBe("2026-12-31");
    expect(addTripDay(document, "after")).toBe("2027-01-06");

    const snapshot = readTripDocument(document);
    expect(snapshot).toMatchObject({
      startDate: "2026-12-31",
      endDate: "2027-01-06",
    });
    expect(snapshot.days.map((day) => day.date)).toEqual([
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
      "2027-01-04",
      "2027-01-05",
      "2027-01-06",
    ]);
  });

  it("converges after ten editors add items at the same time", () => {
    const source = seedDocument();
    const seed = Y.encodeStateAsUpdate(source);
    const editors = Array.from({ length: 10 }, (_, index) => {
      const document = new Y.Doc();
      Y.applyUpdate(document, seed);
      addTripItem(
        document,
        itemForCreate("note", "2027-01-01", { id: `note-${index}`, title: `Editor ${index}` }),
      );
      return document;
    });
    const updates = editors.map((document) => Y.encodeStateAsUpdate(document));
    for (const editor of editors) {
      for (const update of updates) Y.applyUpdate(editor, update);
    }

    const snapshots = editors.map((document) => readTripDocument(document));
    expect(snapshots[0]?.order).toHaveLength(10);
    expect(new Set(snapshots.map((snapshot) => snapshot.order.join(","))).size).toBe(1);
    expect(snapshots[0] ? Object.keys(snapshots[0].items).sort() : []).toEqual(
      Array.from({ length: 10 }, (_, index) => `note-${index}`).sort(),
    );
  });

  it("uses one deterministic winner for simultaneous edits to the same field", () => {
    const source = seedDocument();
    addTripItem(source, itemForCreate("note", "2027-01-01", { id: "shared", title: "Original" }));
    const seed = Y.encodeStateAsUpdate(source);
    const first = new Y.Doc();
    const second = new Y.Doc();
    Y.applyUpdate(first, seed);
    Y.applyUpdate(second, seed);
    updateTripItem(first, "shared", { title: "First" });
    updateTripItem(second, "shared", { title: "Second" });
    const firstUpdate = Y.encodeStateAsUpdate(first);
    const secondUpdate = Y.encodeStateAsUpdate(second);
    Y.applyUpdate(first, secondUpdate);
    Y.applyUpdate(second, firstUpdate);

    expect(readTripDocument(first).items.shared?.title).toBe(
      readTripDocument(second).items.shared?.title,
    );
  });

  it("keeps a place when its custom label is cleared and synchronized", () => {
    const source = seedDocument();
    const copy = new Y.Doc();
    addTripItem(
      source,
      itemForCreate("place", "2027-01-01", {
        id: "meeting-point",
        title: "Meeting point",
        place: { placeId: "place-2" },
      }),
    );
    updateTripItem(source, "meeting-point", { title: "   " });
    Y.applyUpdate(copy, Y.encodeStateAsUpdate(source));
    expect(readTripDocument(copy).items["meeting-point"]).toMatchObject({
      title: "",
      dayId: "2027-01-01",
      place: { placeId: "place-2" },
    });
    source.destroy();
    copy.destroy();
  });

  it("does not save a reservation without its date and time", () => {
    const document = seedDocument();
    const reservation = itemForCreate("reservation", "2027-01-01", {
      id: "reservation",
      place: { placeId: "restaurant" },
      startTime: "19:30",
      reservation: { provider: "", confirmation: "" },
    });
    addTripItem(document, reservation);

    expect(() =>
      addTripItem(document, { ...reservation, id: "missing-time", startTime: null }),
    ).toThrow("Choose a date and time");
    expect(() => updateTripItem(document, reservation.id, { dayId: null })).toThrow(
      "Choose a date and time",
    );
    expect(() => moveTripItem(document, reservation.id, null, null, [reservation.id])).toThrow(
      "Choose a date and time",
    );
    expect(() =>
      applyCalendarItemChange(document, {
        id: reservation.id,
        patch: { startTime: null, durationMinutes: 0 },
      }),
    ).toThrow("Choose a date and time");
    expect(readTripDocument(document).items.reservation).toMatchObject({
      dayId: "2027-01-01",
      startTime: "19:30",
    });
    deleteTripDay(document, "2027-01-01");
    updateTripItem(document, reservation.id, { startTime: "19:45" });
    expect(readTripDocument(document).items.reservation).toMatchObject({
      dayId: null,
      startTime: "19:45",
      reservation: reservation.reservation,
    });
    expect(readTripDocument(document).days[0]?.date).toBe("2027-01-02");
    document.destroy();
  });

  it("keeps a stay in the inbox after check-in is deleted, even if the dates return", () => {
    const document = seedDocument();
    const stay = itemForCreate("lodging", "2027-01-01", {
      place: destination,
      lodging: lodgingForDates("2027-01-01", "2027-01-03"),
    });
    addTripItem(document, stay);
    deleteTripDay(document, "2027-01-01");
    setTripSettings(document, { ...readTripDocument(document), startDate: "2027-01-01" });
    expect(readTripDocument(document).items[stay.id]).toMatchObject({
      dayId: null,
      lodging: stay.lodging,
    });
  });

  it("merges independent item edits, resizes and date changes without duplicating rows", () => {
    const first = seedDocument();
    for (const id of ["a", "b", "c"]) {
      addTripItem(first, itemForCreate("place", "2027-01-02", { id, startTime: "10:00" }));
    }
    const second = copyOf(first);
    updateTripItem(first, "a", { title: "First edit" });
    updateTripItem(second, "a", { details: "Second edit" });
    for (const [doc, id, durationMinutes] of [
      [first, "b", 60],
      [second, "c", 120],
    ] as const) {
      applyCalendarItemChange(doc, {
        id,
        patch: { durationMinutes },
        order: ["a", "b", "c"],
        extendThrough: "2027-01-06",
      });
    }
    Y.applyUpdate(first, Y.encodeStateAsUpdate(second));
    Y.applyUpdate(second, Y.encodeStateAsUpdate(first));
    expect(readTripDocument(first)).toMatchObject({
      order: ["a", "b", "c"],
      items: {
        a: { title: "First edit", details: "Second edit" },
        b: { durationMinutes: 60 },
        c: { durationMinutes: 120 },
      },
    });
    expect(readTripDocument(first).days).toHaveLength(6);
    setTripOrder(first, ["c", "b", "a"]);
    setTripOrder(second, ["b", "c", "a"]);
    Y.applyUpdate(first, Y.encodeStateAsUpdate(second));
    Y.applyUpdate(second, Y.encodeStateAsUpdate(first));
    const merged = readTripDocument(first);
    expect(merged.order).toEqual(readTripDocument(second).order);
    expect(merged.order.slice().sort()).toEqual(["a", "b", "c"]);
    expect(readPublicItinerary(first).items.map((item) => item.id)).toEqual(merged.order);
    removeTripItem(first, "b");
    setTripOrder(first, ["a", "c"]);
    expect(readTripDocument(first).order).toEqual(["a", "c"]);
  });

  it("keeps a short late entry when only display settings change", () => {
    const document = seedDocument();
    const stop = itemForCreate("place", "2027-01-05", { startTime: "23:58", durationMinutes: 5 });
    addTripItem(document, stop);
    setTripSettings(document, { ...readTripDocument(document), distanceUnit: "imperial" });
    expect(readTripDocument(document).items[stop.id]).toMatchObject({
      startTime: "23:58",
      durationMinutes: 5,
    });
  });

  it("rejects missing local times and requires a choice on a repeated time before writing", () => {
    const document = seedDocument();
    setTripSettings(document, {
      ...readTripDocument(document),
      startDate: "2027-03-14",
      endDate: "2027-03-15",
      timeZone: "America/New_York",
    });
    const stop = itemForCreate("place", "2027-03-14", { startTime: "01:00" });
    addTripItem(document, stop);
    expect(() =>
      applyCalendarItemChange(document, {
        id: stop.id,
        patch: { startTime: "02:30", timeChoice: "later" },
        extendThrough: "2027-03-16",
      }),
    ).toThrow(/gap/);
    expect(readTripDocument(document).endDate).toBe("2027-03-15");
    expect(readTripDocument(document).items[stop.id]?.startTime).toBe("01:00");
    setTripSettings(document, {
      ...readTripDocument(document),
      startDate: "2027-11-07",
      endDate: "2027-11-08",
    });
    moveTripItem(document, stop.id, "2027-11-07", "00:30", [stop.id]);
    expect(() => scheduleTripItem(document, stop.id, "01:30", [stop.id])).toThrow(/ambiguous/);
    scheduleTripItem(document, stop.id, "01:30", [stop.id], "later");
    expect(readPublicItinerary(document).items[0]?.timeChoice).toBe("later");
    updateTripItem(document, stop.id, { startTime: "02:15" });
    expect(readTripDocument(document).items[stop.id]?.timeChoice).toBeNull();
  });

  it("rejects deletion of a middle day", () => {
    const document = seedDocument();
    addTripItem(document, itemForCreate("note", "2027-01-03", { id: "middle" }));
    addTripItem(document, itemForCreate("note", "2027-01-04", { id: "later" }));

    expect(() => deleteTripDay(document, "2027-01-03")).toThrow(
      "Only the first or last trip day can be deleted",
    );
    const snapshot = readTripDocument(document);
    expect(snapshot.days.map((day) => day.date)).toEqual([
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
      "2027-01-04",
      "2027-01-05",
    ]);
    expect(snapshot.items.middle?.dayId).toBe("2027-01-03");
    expect(snapshot.items.later?.dayId).toBe("2027-01-04");
    expect(snapshot.endDate).toBe("2027-01-05");
    document.destroy();
  });

  it.each([
    {
      deletedDay: "2027-01-01",
      otherDay: "2027-01-02",
      remainingDates: ["2027-01-02", "2027-01-03", "2027-01-04", "2027-01-05"],
      startDate: "2027-01-02",
      endDate: "2027-01-05",
    },
    {
      deletedDay: "2027-01-05",
      otherDay: "2027-01-04",
      remainingDates: ["2027-01-01", "2027-01-02", "2027-01-03", "2027-01-04"],
      startDate: "2027-01-01",
      endDate: "2027-01-04",
    },
  ])(
    "deletes boundary day $deletedDay without moving items on other days",
    ({ deletedDay, otherDay, remainingDates, startDate, endDate }) => {
      const document = seedDocument();
      addTripItem(document, itemForCreate("note", deletedDay, { id: "deleted-day" }));
      addTripItem(document, itemForCreate("note", otherDay, { id: "other-day" }));

      deleteTripDay(document, deletedDay);
      const snapshot = readTripDocument(document);
      expect(snapshot.days.map((day) => day.date)).toEqual(remainingDates);
      expect(snapshot.items["deleted-day"]?.dayId).toBeNull();
      expect(snapshot.items["other-day"]?.dayId).toBe(otherDay);
      expect(snapshot.startDate).toBe(startDate);
      expect(snapshot.endDate).toBe(endDate);
      document.destroy();
    },
  );

  it("applies calendar scheduling and trip extension in one transaction", () => {
    const document = seedDocument();
    addTripItem(
      document,
      itemForCreate("place", "2027-01-01", {
        id: "calendar-item",
        title: "Calendar item",
        startTime: "10:00",
      }),
    );
    let transactions = 0;
    document.on("afterTransaction", (transaction) => {
      if (transaction.origin === "calendar-item") transactions += 1;
    });

    const extended = applyCalendarItemChange(document, {
      id: "calendar-item",
      patch: { dayId: "2027-01-07", startTime: "22:30", durationMinutes: 180 },
      extendThrough: "2027-01-08",
      order: ["calendar-item"],
    });

    expect(transactions).toBe(1);
    expect(extended).toEqual({ endDate: "2027-01-08", clamped: false });
    expect(readTripDocument(document)).toMatchObject({
      endDate: "2027-01-08",
      order: ["calendar-item"],
      items: {
        "calendar-item": {
          dayId: "2027-01-07",
          startTime: "22:30",
          durationMinutes: 180,
        },
      },
    });
    applyCalendarItemChange(document, {
      id: "calendar-item",
      patch: { startTime: null, durationMinutes: 0 },
    });
    expect(readTripDocument(document).items["calendar-item"]).toMatchObject({
      dayId: "2027-01-07",
      startTime: null,
      durationMinutes: 0,
    });

    const clamped = applyCalendarItemChange(document, {
      id: "calendar-item",
      patch: { dayId: "2027-02-15", startTime: "12:00", durationMinutes: 60 },
      extendThrough: "2027-02-15",
    });

    expect(clamped).toEqual({ endDate: "2027-01-30", clamped: true });
    expect(readTripDocument(document).items["calendar-item"]).toMatchObject({
      dayId: "2027-01-30",
      startTime: "05:45",
      durationMinutes: 15,
    });

    const lateStart = applyCalendarItemChange(document, {
      id: "calendar-item",
      patch: { dayId: "2027-01-30", startTime: "23:59", durationMinutes: 60 },
      extendThrough: "2027-01-30",
    });

    expect(lateStart).toEqual({ endDate: "2027-01-30", clamped: false });
    expect(readTripDocument(document).items["calendar-item"]).toMatchObject({
      dayId: "2027-01-30",
      startTime: "23:59",
      durationMinutes: 60,
    });
    applyCalendarItemChange(document, {
      id: "calendar-item",
      patch: { startTime: "05:59", durationMinutes: 60 },
    });
    expect(readTripDocument(document).items["calendar-item"]).toMatchObject({
      startTime: "05:45",
      durationMinutes: 15,
    });
    document.destroy();
  });
  it("moves calendar items together in one transaction", () => {
    const document = seedDocument();
    addTripItem(
      document,
      itemForCreate("place", "2027-01-01", {
        id: "group-first",
        title: "First",
        startTime: "09:00",
      }),
    );
    addTripItem(
      document,
      itemForCreate("place", "2027-01-01", {
        id: "group-second",
        title: "Second",
        startTime: "11:00",
      }),
    );
    let transactions = 0;
    document.on("afterTransaction", (transaction) => {
      if (transaction.origin === "calendar-item") transactions += 1;
    });

    applyCalendarItemChanges(document, [
      { id: "group-first", patch: { dayId: "2027-01-02", startTime: "10:00" } },
      { id: "group-second", patch: { dayId: "2027-01-02", startTime: "12:00" } },
    ]);

    expect(transactions).toBe(1);
    const snapshot = readTripDocument(document);
    expect(snapshot.items["group-first"]).toMatchObject({
      dayId: "2027-01-02",
      startTime: "10:00",
    });
    expect(snapshot.items["group-second"]).toMatchObject({
      dayId: "2027-01-02",
      startTime: "12:00",
    });
  });

  it("normalizes legacy note schedule fields in the shared document", () => {
    const document = seedDocument();
    addTripItem(
      document,
      itemForCreate("note", "2027-01-02", {
        id: "legacy-note",
        title: "Legacy note",
      }),
    );
    const note = document.getMap<Y.Map<unknown>>("items").get("legacy-note");
    expect(note).toBeDefined();
    note?.set("startTime", "09:30");
    note?.set("durationMinutes", 45);
    let transactions = 0;
    document.on("afterTransaction", (transaction) => {
      if (transaction.origin === "normalize-document") transactions += 1;
    });

    normalizeTripDocument(document);

    expect(transactions).toBe(1);
    expect(note?.get("startTime")).toBeNull();
    expect(note?.get("durationMinutes")).toBe(0);
    document.destroy();
  });

  it("migrates daily leave times into legacy lodging records", () => {
    const document = seedDocument();
    addTripItem(
      document,
      itemForCreate("lodging", "2027-01-01", {
        id: "legacy-stay",
        place: { placeId: "hotel" },
        lodging: lodgingForDates("2027-01-01", "2027-01-03"),
      }),
    );
    const item = document.getMap<Y.Map<unknown>>("items").get("legacy-stay");
    item?.set("lodging", { startDate: "2027-01-01", endDate: "2027-01-03" });

    normalizeTripDocument(document);

    expect(item?.get("lodging")).toEqual(lodgingForDates("2027-01-01", "2027-01-03"));
    expect(readTripDocument(document).items["legacy-stay"]?.lodging).toEqual(
      lodgingForDates("2027-01-01", "2027-01-03"),
    );
    document.destroy();
  });

  it("clamps a lodging change to the 30-day trip limit", () => {
    const document = seedDocument();
    addTripItem(
      document,
      itemForCreate("lodging", "2027-01-02", {
        id: "calendar-stay",
        title: "Calendar stay",
        place: { placeId: "calendar-hotel" },
        lodging: lodgingForDates("2027-01-02", "2027-01-05"),
      }),
    );

    const clamped = applyCalendarItemChange(document, {
      id: "calendar-stay",
      patch: {
        dayId: "2027-02-15",
        startTime: null,
        lodging: lodgingForDates("2027-02-15", "2027-02-18"),
      },
      extendThrough: "2027-02-18",
    });

    expect(clamped).toEqual({ endDate: "2027-01-30", clamped: true });
    expect(readTripDocument(document)).toMatchObject({
      endDate: "2027-01-30",
      items: {
        "calendar-stay": {
          dayId: "2027-01-29",
          lodging: {
            startDate: "2027-01-29",
            endDate: "2027-01-30",
          },
        },
      },
    });
    document.destroy();
  });
});
