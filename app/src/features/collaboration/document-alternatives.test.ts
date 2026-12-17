import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { balances } from "../expense/money";
import {
  type AlternativeChange,
  projectItems,
  projectTrip,
  resolveOptions,
} from "../trip/alternatives";
import { itemForCreate, lodgingForDates } from "../trip/model";
import {
  addTripItem,
  addTripItemWithNextTravelMode,
  applyAlternativeChange,
  applyCalendarItemChange,
  applyCalendarItemChanges,
  createTripUndoManager,
  decodePublicItinerary,
  deleteTripDay,
  encodeTripDocument,
  initializeTripDocument,
  moveTripItem,
  normalizeTripDocument,
  readTripDocument,
  removeTripItem,
  scheduleTripItem,
  selectTripRoute,
  setTripField,
  setTripOrder,
  setTripSettings,
  updateTripItem,
  upsertExpense,
  validateTripSettings,
} from "./document";
import {
  copyOf,
  destination,
  expenseFor,
  financeIds,
  financialDocument,
  seedDocument,
} from "./document-fixtures";

describe("alternative itineraries", () => {
  const day = "2027-01-01";
  const later = { route: "late" };
  const create = {
    kind: "create",
    id: "route",
    name: "Travel",
    dayId: day,
    optionId: "early",
    optionName: "Early train",
    itemIds: ["train"],
  } satisfies AlternativeChange;

  function routes(document = seedDocument()) {
    addTripItem(document, itemForCreate("transport", day, { id: "train", startTime: "08:00" }));
    applyAlternativeChange(document, create);
    applyAlternativeChange(document, {
      kind: "addOption",
      choiceId: "route",
      optionId: "late",
      name: "Late train",
      copyFromId: "early",
    });
    return document;
  }

  it("edits shared details and independently schedules, orders, and removes linked entries", () => {
    const document = routes();
    addTripItem(document, itemForCreate("place", day, { id: "station" }));
    addTripItemWithNextTravelMode(
      document,
      itemForCreate("note", day, { id: "lunch" }),
      { id: "train", travelMode: "WALKING" },
      0,
      later,
      "late",
    );
    updateTripItem(
      document,
      "train",
      { title: "Express", details: "Car 3", durationMinutes: 45 },
      later,
    );
    const order = ["station", "lunch", "train"];
    moveTripItem(document, "train", "2027-01-02", "14:00", order, undefined, undefined, later);
    scheduleTripItem(document, "train", "14:10", order, undefined, later);
    const canonical = readTripDocument(document);
    expect(canonical.items.train?.dayId).toBeNull();
    expect(projectTrip(canonical, later)).toMatchObject({
      order,
      items: {
        train: {
          dayId: "2027-01-02",
          startTime: "14:10",
          travelMode: "WALKING",
          durationMinutes: 45,
        },
      },
    });
    expect(projectTrip(canonical)).toMatchObject({
      order: ["train", "station"],
      items: {
        train: {
          title: "Express",
          details: "Car 3",
          dayId: day,
          startTime: "08:00",
          travelMode: "DRIVING",
          durationMinutes: 60,
        },
      },
    });

    moveTripItem(document, "train", null, null, order, undefined, undefined, later);
    expect(projectTrip(readTripDocument(document), later).order).toEqual(["station", "lunch"]);
    expect(projectTrip(readTripDocument(document)).items.train?.startTime).toBe("08:00");
    setTripOrder(document, ["lunch", "station"], later);
    expect(projectTrip(readTripDocument(document), later).order).toEqual(["lunch", "station"]);
    removeTripItem(document, "train");
    expect(readTripDocument(document).items.train).toBeUndefined();
    expect(readTripDocument(document).choices?.[0]?.options[0]?.placements).toEqual([]);
  });

  it("merges moves of common entries while keeping the train in its own slot on each route", () => {
    const local = routes();
    for (const id of ["a", "b", "c", "d"]) {
      addTripItem(local, itemForCreate("note", day, { id }));
    }
    const remote = copyOf(local);
    const history = createTripUndoManager(local);
    setTripOrder(local, ["b", "c", "a", "d", "train"], later);
    setTripOrder(remote, ["train", "a", "c", "d", "b"]);
    const remoteOnly = readTripDocument(remote);

    Y.applyUpdate(local, Y.encodeStateAsUpdate(remote));
    const merged = readTripDocument(local);
    expect(projectTrip(merged).order).toEqual(["train", "c", "a", "d", "b"]);
    expect(projectTrip(merged, later).order).toEqual(["c", "a", "d", "b", "train"]);

    history.undo();
    expect(readTripDocument(local)).toEqual(remoteOnly);
  });

  it("does not lose an untimed placement when a linked place becomes a reservation", () => {
    const document = seedDocument();
    addTripItem(document, itemForCreate("place", day, { id: "train", place: destination }));
    applyAlternativeChange(document, create);
    applyAlternativeChange(document, {
      kind: "addOption",
      choiceId: "route",
      optionId: "late",
      name: "Late",
      copyFromId: "early",
    });
    const before = readTripDocument(document);
    const reserve = () =>
      updateTripItem(document, "train", {
        type: "reservation",
        startTime: "12:00",
        reservation: { provider: "Cafe", confirmation: "123" },
      });
    expect(reserve).toThrow(/every option/);
    expect(readTripDocument(document)).toEqual(before);
    updateTripItem(document, "train", { startTime: "13:00" }, later);
    reserve();
    const snapshot = readTripDocument(document);
    expect(projectTrip(snapshot).items.train).toMatchObject({
      type: "reservation",
      startTime: "12:00",
    });
    expect(projectTrip(snapshot, later).items.train).toMatchObject({
      type: "reservation",
      startTime: "13:00",
    });
  });

  it("shares a Gohan link across schedules but lets a separate copy unlink independently", () => {
    const document = routes();
    addTripItem(
      document,
      itemForCreate("place", day, { id: "lunch", place: destination }),
      undefined,
      later,
      "late",
    );
    applyAlternativeChange(document, { kind: "assign", itemId: "lunch", optionId: "early" });
    const gohanUrl = "https://food.example/p/lunch";
    updateTripItem(document, "lunch", { gohanUrl, startTime: "13:00" }, later);
    expect(projectTrip(readTripDocument(document)).items.lunch).toMatchObject({
      gohanUrl,
      startTime: null,
    });
    applyAlternativeChange(document, {
      kind: "assign",
      itemId: "lunch",
      fromOptionId: "late",
      optionId: "late",
      newId: "copy",
    });
    expect(projectTrip(readTripDocument(document), later).items.copy).toMatchObject({
      gohanUrl,
      startTime: "13:00",
    });
    updateTripItem(document, "copy", { gohanUrl: null }, later);
    const snapshot = readTripDocument(document);
    expect(snapshot.items.copy?.gohanUrl).toBeNull();
    expect(snapshot.items.lunch?.gohanUrl).toBe(gohanUrl);
    document.destroy();
  });

  it("counts hidden items when checking the independent copy limit", () => {
    const source = routes();
    applyAlternativeChange(source, { kind: "remove", optionId: "early", itemId: "train" });
    const snapshot = readTripDocument(source);
    for (let index = 1; index < 500; index++) {
      const id = `stop-${index}`;
      snapshot.items[id] = itemForCreate("place", day, { id });
      snapshot.order.push(id);
    }
    const document = new Y.Doc();
    initializeTripDocument(document, snapshot);
    expect(() =>
      applyAlternativeChange(document, {
        kind: "assign",
        itemId: "train",
        fromOptionId: "late",
        optionId: "early",
        newId: "extra",
      }),
    ).toThrow(/500 items/);
    expect(readTripDocument(document).items.extra).toBeUndefined();
  });

  it("retains fractional order on a hidden route when a common neighbor is permanently deleted", () => {
    const document = routes();
    for (const id of ["station", "park"]) {
      addTripItem(document, itemForCreate("place", day, { id }));
    }
    setTripOrder(document, ["station", "train", "park"], later);
    const history = createTripUndoManager(document);
    removeTripItem(document, "station");
    const snapshot = readTripDocument(document);
    expect(projectTrip(snapshot).order).toEqual(["train", "park"]);
    expect(projectTrip(snapshot, later).order).toEqual(["train", "park"]);
    history.undo();
    expect(projectTrip(readTripDocument(document), later).order).toEqual([
      "station",
      "train",
      "park",
    ]);
  });

  it("keeps all schedules and notes public while stripping private fields from nested shared data", () => {
    const document = routes(financialDocument());
    addTripItem(
      document,
      itemForCreate("reservation", day, {
        id: "dinner",
        startTime: "20:00",
        place: destination,
        gohanUrl: "https://food.example/p/dinner",
        reservation: { provider: "PRIVATE-merchant", confirmation: "PRIVATE-booking" },
      }),
      undefined,
      later,
      "late",
    );
    applyAlternativeChange(document, {
      kind: "editOption",
      optionId: "late",
      name: "Dinner train",
      note: "Reserve seats",
    });
    upsertExpense(document, {
      ...expenseFor(financeIds.meal, "dinner"),
      description: "PRIVATE-price",
    });
    const row = document.getMap<Y.Map<unknown>>("choices").get("route");
    const options = row?.get("options");
    const late = options instanceof Y.Map && options.get("late");
    const placements = late instanceof Y.Map && late.get("placements");
    const dinner = placements instanceof Y.Map && placements.get("dinner");
    if (!row || !(late instanceof Y.Map) || !(dinner instanceof Y.Map))
      throw new Error("Missing nested dinner placement");
    row.set("secret", "PRIVATE-choice");
    late.set("expenses", "PRIVATE-ledger");
    dinner.set("when", { ...(dinner.get("when") as object), booking: "PRIVATE-when" });

    const snapshot = readTripDocument(document);
    const restored = new Y.Doc();
    Y.applyUpdate(restored, encodeTripDocument(snapshot));
    expect(readTripDocument(restored)).toEqual(snapshot);
    const view = decodePublicItinerary(Y.encodeStateAsUpdate(document));
    expect(view.choices?.[0]?.options[1]?.note).toBe("Reserve seats");
    expect(projectItems(view.items, view.choices ?? []).map((item) => item.id)).toEqual(["train"]);
    expect(
      projectItems(view.items, view.choices ?? [], later).find((item) => item.id === "dinner"),
    ).toMatchObject({ dayId: day, startTime: "20:00", gohanUrl: "https://food.example/p/dinner" });
    expect(JSON.stringify(view)).not.toContain("PRIVATE-");
    expect(JSON.stringify(view)).not.toContain(financeIds.alice);
  });

  it("converges on independent option fields, schedules and concurrent additions to an empty option", () => {
    const first = routes();
    applyAlternativeChange(first, {
      kind: "addOption",
      choiceId: "route",
      optionId: "empty",
      name: "Bus",
    });
    const second = copyOf(first);
    applyAlternativeChange(first, {
      kind: "editOption",
      optionId: "late",
      name: "Evening",
      note: "",
    });
    applyAlternativeChange(second, {
      kind: "editOption",
      optionId: "late",
      name: "Late train",
      note: "Buy tickets",
    });
    updateTripItem(first, "train", { startTime: "18:00" }, later);
    updateTripItem(second, "train", { durationMinutes: 90 }, later);
    for (const [document, id] of [
      [first, "stop"],
      [second, "cafe"],
    ] as const) {
      addTripItem(
        document,
        itemForCreate("place", day, { id }),
        undefined,
        { route: "empty" },
        "empty",
      );
      applyAlternativeChange(document, {
        kind: "addOption",
        choiceId: "route",
        optionId: `${id}-option`,
        name: id,
      });
    }
    Y.applyUpdate(first, Y.encodeStateAsUpdate(second));
    Y.applyUpdate(second, Y.encodeStateAsUpdate(first));
    expect(readTripDocument(first)).toEqual(readTripDocument(second));
    expect(projectTrip(readTripDocument(first), later).items.train).toMatchObject({
      startTime: "18:00",
      durationMinutes: 90,
    });
    const options = readTripDocument(first).choices?.[0]?.options;
    expect(options?.[1]).toMatchObject({ name: "Evening", note: "Buy tickets" });
    expect(options?.map((option) => option.id)).toEqual([
      "early",
      "late",
      "empty",
      "cafe-option",
      "stop-option",
    ]);
    expect(projectTrip(readTripDocument(first), { route: "empty" }).order.slice().sort()).toEqual([
      "cafe",
      "stop",
    ]);
  });

  it("confirms sibling options and their parent in one undo step or not at all", () => {
    const document = routes();
    for (const id of ["meal", "visit", "evening"]) {
      applyAlternativeChange(document, {
        ...create,
        id,
        optionId: `${id}-first`,
        itemIds: [],
        parentOptionId: id === "evening" ? undefined : "late",
      });
      applyAlternativeChange(document, {
        kind: "addOption",
        choiceId: id,
        optionId: `${id}-second`,
        name: "Second",
      });
    }
    const history = createTripUndoManager(document);
    const selected = () => resolveOptions(readTripDocument(document).choices ?? []);
    const initial = selected();
    expect(() => selectTripRoute(document, ["meal-second", "removed"])).toThrow(RangeError);
    expect(() => selectTripRoute(document, ["meal-second", "early"])).toThrow(RangeError);
    expect(selected()).toEqual(initial);
    selectTripRoute(document, ["meal-second", "visit-second"]);
    expect(selected()).toEqual({
      route: "late",
      meal: "meal-second",
      visit: "visit-second",
      evening: "evening-first",
    });
    history.undo();
    expect(selected()).toEqual(initial);
    expect(history.canUndo()).toBe(false);
  });

  it("undoes a local selection and option edit separately without reverting remote changes", () => {
    const local = routes();
    const remote = copyOf(local);
    const history = createTripUndoManager(local);
    applyAlternativeChange(local, {
      kind: "editOption",
      optionId: "late",
      name: "Evening",
      note: "",
    });
    applyAlternativeChange(local, { kind: "select", optionId: "late" });
    applyAlternativeChange(remote, {
      kind: "editOption",
      optionId: "late",
      name: "Late train",
      note: "Platform 2",
    });
    updateTripItem(remote, "train", { startTime: "17:40" }, later);
    Y.applyUpdate(local, Y.encodeStateAsUpdate(remote), "alternative");
    history.undo();
    expect(readTripDocument(local).choices?.[0]).toMatchObject({
      selectedId: "early",
      options: [{}, { name: "Evening", note: "Platform 2" }],
    });
    history.undo();
    expect(readTripDocument(local).choices?.[0]?.options[1]).toMatchObject({
      name: "Late train",
      note: "Platform 2",
    });
    expect(projectTrip(readTripDocument(local), later).items.train?.startTime).toBe("17:40");
    expect(history.canUndo()).toBe(false);
    history.redo();
    history.redo();
    expect(readTripDocument(local).choices?.[0]?.selectedId).toBe("late");
  });

  it("repairs concurrent orphaned branches and stale memberships without reviving lost placements", () => {
    const first = routes();
    const second = copyOf(first);
    applyAlternativeChange(first, {
      kind: "create",
      id: "child",
      dayId: day,
      name: "Stop",
      optionName: "Cafe",
      optionId: "coffee",
      parentOptionId: "late",
      itemIds: [],
    });
    addTripItem(
      first,
      itemForCreate("place", day, { id: "child-stop" }),
      undefined,
      { ...later, child: "coffee" },
      "coffee",
    );
    applyAlternativeChange(second, { kind: "removeOption", optionId: "late" });
    Y.applyUpdate(first, Y.encodeStateAsUpdate(second));
    Y.applyUpdate(second, Y.encodeStateAsUpdate(first));
    normalizeTripDocument(first);
    normalizeTripDocument(second);
    expect(readTripDocument(first)).toEqual(readTripDocument(second));
    expect(readTripDocument(first).choices).toBeUndefined();
    expect(readTripDocument(first).items["child-stop"]?.dayId).toBeNull();
    expect(readTripDocument(first).items.train?.dayId).toBe(day);
    applyAlternativeChange(first, create);
    applyAlternativeChange(first, {
      kind: "addOption",
      choiceId: "route",
      optionId: "late",
      name: "Later",
    });
    expect(readTripDocument(first).choices?.map((choice) => choice.id)).toEqual(["route"]);
  });

  it("keeps one real expense with a fixed date through selection, detachment, and undo", () => {
    const document = financialDocument();
    addTripItem(document, itemForCreate("place", "2027-01-02", { id: "train" }));
    upsertExpense(document, expenseFor(financeIds.meal, "train"));
    const history = createTripUndoManager(document);
    applyAlternativeChange(document, create);
    expect(readTripDocument(document).expenses[financeIds.meal]).toMatchObject({
      date: "2027-01-02",
      followsItemDate: false,
      itemId: "train",
    });
    history.undo();
    expect(readTripDocument(document).expenses[financeIds.meal]).toMatchObject({
      date: "2027-01-02",
      followsItemDate: true,
      itemId: "train",
    });
    history.redo();
    applyAlternativeChange(document, {
      kind: "addOption",
      choiceId: "route",
      optionId: "late",
      name: "Later",
    });
    applyAlternativeChange(document, { kind: "select", optionId: "late" });
    const hidden = projectTrip(readTripDocument(document));
    expect(hidden.items.train).toBeUndefined();
    expect(hidden.expenses[financeIds.meal]?.itemId).toBe("train");
    expect(balances(hidden)[financeIds.alice]).toBe(500);
    removeTripItem(document, "train");
    expect(readTripDocument(document).expenses[financeIds.meal]).toMatchObject({
      date: "2027-01-02",
      followsItemDate: false,
      itemId: null,
    });
    history.undo();
    expect(readTripDocument(document).expenses[financeIds.meal]?.itemId).toBe("train");
    expect(projectTrip(readTripDocument(document), { route: "early" }).items.train?.dayId).toBe(
      "2027-01-02",
    );
  });

  it("uses the displayed schedule for a new attachment and freezes concurrent attachments before normalization", () => {
    const document = routes(financialDocument());
    updateTripItem(document, "train", { dayId: "2027-01-04" }, later);
    upsertExpense(document, expenseFor(financeIds.meal, "train"), undefined, later);
    updateTripItem(document, "train", { dayId: "2027-01-05" }, later);
    applyAlternativeChange(document, { kind: "select", optionId: "late" });
    expect(readTripDocument(document).expenses[financeIds.meal]).toMatchObject({
      date: "2027-01-04",
      followsItemDate: false,
      itemId: "train",
    });
    const other = financialDocument();
    addTripItem(other, itemForCreate("note", "2027-01-03", { id: "train" }));
    const remote = copyOf(other);
    applyAlternativeChange(other, create);
    upsertExpense(remote, expenseFor(financeIds.meal, "train"));
    Y.applyUpdate(other, Y.encodeStateAsUpdate(remote));
    expect(readTripDocument(other).expenses[financeIds.meal]).toMatchObject({
      date: "2027-01-03",
      followsItemDate: false,
      itemId: "train",
    });
    normalizeTripDocument(other);
    applyAlternativeChange(other, { kind: "collapse", choiceId: "route" });
    updateTripItem(other, "train", { dayId: day });
    expect(readTripDocument(other).expenses[financeIds.meal]?.date).toBe("2027-01-03");
  });

  it("validates inactive schedules before zone changes and commits no partial calendar edits on a gap", () => {
    const document = routes();
    applyCalendarItemChanges(
      document,
      [
        {
          id: "train",
          patch: { dayId: "2027-01-07", startTime: "15:00" },
          extendThrough: "2027-01-07",
        },
      ],
      undefined,
      later,
    );
    expect(projectTrip(readTripDocument(document)).items.train?.dayId).toBe(day);
    expect(projectTrip(readTripDocument(document), later).items.train?.dayId).toBe("2027-01-07");
    setTripSettings(document, {
      ...readTripDocument(document),
      startDate: "2027-03-14",
      endDate: "2027-03-15",
    });
    applyAlternativeChange(document, {
      kind: "assign",
      itemId: "train",
      optionId: "late",
      dayId: "2027-03-14",
    });
    updateTripItem(document, "train", { startTime: "02:30" }, later);
    const before = readTripDocument(document);
    const settings = { ...before, timeZone: "America/New_York" };
    expect(() => validateTripSettings(document, settings)).toThrow(/gap/);
    expect(() => setTripSettings(document, settings)).toThrow(/gap/);
    expect(() => setTripField(document, "timeZone", settings.timeZone)).toThrow(/gap/);
    expect(readTripDocument(document)).toEqual(before);
    updateTripItem(document, "train", { startTime: "01:30" }, later);
    setTripSettings(document, settings);
    addTripItem(document, itemForCreate("place", "2027-03-14", { id: "stop" }));
    const valid = readTripDocument(document);
    expect(() =>
      applyCalendarItemChanges(
        document,
        [
          { id: "stop", patch: { startTime: "09:00" }, extendThrough: "2027-03-18" },
          { id: "train", patch: { startTime: "02:45", timeChoice: "later" } },
        ],
        ["train", "stop"],
        later,
      ),
    ).toThrow(/gap/);
    expect(readTripDocument(document)).toEqual(valid);
  });

  it("requires disambiguation on an inactive assignment or move and preserves the chosen occurrence", () => {
    const document = seedDocument();
    const startDate = "2027-11-07";
    setTripSettings(document, {
      ...readTripDocument(document),
      startDate,
      endDate: "2027-11-08",
      timeZone: "America/New_York",
    });
    applyAlternativeChange(document, { ...create, dayId: startDate, itemIds: [] });
    applyAlternativeChange(document, {
      kind: "addOption",
      choiceId: "route",
      optionId: "late",
      name: "Late",
    });
    addTripItem(document, itemForCreate("place", null, { id: "train", startTime: "01:20" }));
    const before = readTripDocument(document);
    expect(() =>
      applyAlternativeChange(document, {
        kind: "assign",
        optionId: "late",
        itemId: "train",
        dayId: startDate,
      }),
    ).toThrow(/ambiguous/);
    expect(readTripDocument(document)).toEqual(before);
    applyAlternativeChange(document, {
      kind: "assign",
      optionId: "late",
      itemId: "train",
      dayId: "2027-11-08",
    });
    expect(() =>
      moveTripItem(document, "train", startDate, "01:15", ["train"], undefined, undefined, later),
    ).toThrow(/ambiguous/);
    moveTripItem(document, "train", startDate, "01:15", ["train"], undefined, "later", later);
    expect(projectTrip(readTripDocument(document), later).items.train).toMatchObject({
      dayId: startDate,
      startTime: "01:15",
      timeChoice: "later",
    });
    expect(projectTrip(readTripDocument(document)).items.train).toBeUndefined();
    applyCalendarItemChange(document, { id: "train", patch: { startTime: "03:00" } }, later);
    expect(projectTrip(readTripDocument(document), later).items.train?.timeChoice).toBeNull();
  });

  it("checks lodging departures on every option but not the obsolete inbox schedule", () => {
    const document = seedDocument();
    const startDate = "2027-03-13";
    const endDate = "2027-03-14";
    setTripSettings(document, { ...readTripDocument(document), startDate, endDate });
    addTripItem(
      document,
      itemForCreate("lodging", startDate, {
        id: "hotel",
        place: destination,
        lodging: lodgingForDates(startDate, endDate, { [endDate]: "02:30" }),
      }),
    );
    applyAlternativeChange(document, { ...create, dayId: startDate, itemIds: ["hotel"] });
    applyAlternativeChange(document, {
      kind: "addOption",
      choiceId: "route",
      optionId: "late",
      name: "Late",
      copyFromId: "early",
    });
    const lodging = lodgingForDates(startDate, endDate, { [endDate]: "08:30" });
    updateTripItem(document, "hotel", { lodging });
    expect(() => setTripField(document, "timeZone", "America/New_York")).toThrow(/gap/);
    updateTripItem(document, "hotel", { lodging }, later);
    setTripField(document, "timeZone", "America/New_York");
    expect(readTripDocument(document).timeZone).toBe("America/New_York");
  });

  it("clamps every retained stay, drops invalid placements, and restores them together on undo", () => {
    const document = routes();
    addTripItem(
      document,
      itemForCreate("lodging", "2027-01-02", {
        id: "stay",
        place: destination,
        lodging: lodgingForDates("2027-01-02", "2027-01-05", { "2027-01-04": "09:30" }),
      }),
      undefined,
      later,
      "late",
    );
    updateTripItem(document, "train", { dayId: "2027-01-05" }, later);
    const history = createTripUndoManager(document);
    deleteTripDay(document, "2027-01-05");
    const shortened = readTripDocument(document);
    expect(projectTrip(shortened).items.train?.dayId).toBe(day);
    expect(projectTrip(shortened, later).items.train).toBeUndefined();
    expect(projectTrip(shortened, later).items.stay?.lodging).toEqual(
      lodgingForDates("2027-01-02", "2027-01-04", { "2027-01-04": "09:30" }),
    );
    history.undo();
    expect(projectTrip(readTripDocument(document), later).items.train?.dayId).toBe("2027-01-05");
    expect(projectTrip(readTripDocument(document), later).items.stay?.lodging?.endDate).toBe(
      "2027-01-05",
    );
    deleteTripDay(document, day);
    deleteTripDay(document, "2027-01-02");
    expect(readTripDocument(document).choices?.[0]?.dayId).toBe("2027-01-03");
    expect(projectTrip(readTripDocument(document), later).items.stay?.dayId).toBeNull();
  });
});
