import { describe, expect, it } from "vitest";
import { selectorsForDay } from "../../components/alternatives/useAlternatives";
import { changeAlternatives, reorderSchedule, saveSchedule } from "./alternative-changes";
import {
  type AlternativeChange,
  activeChoices,
  alternativePaths,
  choiceDays,
  cleanChoices,
  itemsInOrder,
  projectTrip,
  rangeImpact,
  resolveOptions,
  selectOption,
  type TripChoice,
} from "./alternatives";
import { buildDayPlans } from "./day-plan";
import {
  createInitialSnapshot,
  itemForCreate,
  lodgingForDates,
  type TripItem,
  type TripSnapshot,
} from "./model";

const first = "2027-01-03";
const last = "2027-01-04";
function trip(...items: TripItem[]): TripSnapshot {
  const snapshot = createInitialSnapshot("japan", {
    startDate: first,
    endDate: last,
    destination: { placeId: "akita" },
    timeZone: "Asia/Tokyo",
  });
  for (const item of items) {
    snapshot.items[item.id] = item;
    snapshot.order.push(item.id);
  }
  return snapshot;
}
function visit(id: string, dayId = first) {
  return itemForCreate("place", dayId, { id, title: id, place: { placeId: id } });
}
function create(
  id: string,
  optionId: string,
  itemIds: string[],
  parentOptionId?: string,
): AlternativeChange {
  return {
    kind: "create",
    id,
    name: id,
    dayId: first,
    optionId,
    optionName: optionId,
    itemIds,
    parentOptionId,
  };
}
function add(choiceId: string, optionId: string, copyFromId?: string): AlternativeChange {
  return { kind: "addOption", choiceId, optionId, name: optionId, copyFromId };
}
function apply(snapshot: TripSnapshot, ...changes: AlternativeChange[]) {
  return changes.reduce(changeAlternatives, snapshot);
}
function winterTrip() {
  const train = itemForCreate("transport", first, {
    id: "train",
    title: "Yuze to Kakunodate",
    startTime: "06:59",
    durationMinutes: 156,
  });
  const hotel = itemForCreate("lodging", first, {
    id: "hotel",
    place: { placeId: "hotel" },
    lodging: lodgingForDates(first, last),
  });
  const start = trip(
    train,
    visit("Kakunodate"),
    visit("lunch"),
    visit("onsen"),
    hotel,
    visit("Aomori", last),
  );
  let snapshot = apply(
    start,
    create("morning", "early", ["train", "Kakunodate"]),
    add("morning", "late", "early"),
    add("morning", "direct"),
    create("length", "short", ["Kakunodate"], "late"),
    add("length", "long", "short"),
    {
      kind: "assign",
      optionId: "direct",
      itemId: "Kakunodate",
      fromOptionId: "early",
      dayId: last,
    },
    create("bus", "eat", ["lunch"], "direct"),
    add("bus", "go"),
  );
  snapshot = saveSchedule(
    snapshot,
    { ...train, startTime: "07:59", durationMinutes: 160 },
    { morning: "late" },
  );
  snapshot = saveSchedule(
    snapshot,
    { ...visit("Kakunodate"), durationMinutes: 135 },
    { morning: "late", length: "long" },
  );
  return snapshot;
}

describe("alternative schedules", () => {
  it("compares three winter routes that rejoin at the same onsen and hotel", () => {
    const snapshot = winterTrip();
    const choices = snapshot.choices ?? [];
    const paths = [...alternativePaths(choices, {}, "morning")];
    expect(
      paths.map((path) => {
        const route = projectTrip(snapshot, path);
        const plans = buildDayPlans(itemsInOrder(route), route.days);
        expect(plans[0]?.end.map((item) => item.id)).toEqual(["hotel"]);
        expect(plans[1]?.start.map((item) => item.id)).toEqual(["hotel"]);
        return [
          route.items.train?.startTime,
          route.items.Kakunodate?.durationMinutes,
          ...plans.map((plan) => plan.items.map((item) => item.id)),
        ];
      }),
    ).toEqual([
      ["06:59", 60, ["train", "Kakunodate", "onsen"], ["Aomori"]],
      ["07:59", 60, ["train", "Kakunodate", "onsen"], ["Aomori"]],
      [undefined, 60, ["lunch", "onsen"], ["Kakunodate", "Aomori"]],
    ]);
    expect(choiceDays(choices, "morning")).toEqual([first, last]);
    expect(projectTrip(snapshot).items.train?.startTime).toBe("06:59");
  });
  it("shows a skipped visit after departure from the shared hotel on day two", () => {
    const snapshot = winterTrip();
    const route = projectTrip(snapshot);
    const second = buildDayPlans(itemsInOrder(route), route.days)[1];
    if (!second) throw new Error("Missing second day");
    const selectors = selectorsForDay(
      [...second.start, ...second.items],
      last,
      snapshot.choices ?? [],
      { morning: "early" },
      itemsInOrder(snapshot),
    );
    expect(selectors.get("Aomori")?.map((choice) => choice.id)).toEqual(["morning"]);
  });
  it("retains hidden decisions and selects only the requested branch and its ancestors", () => {
    let snapshot = apply(winterTrip(), create("dinner", "fish", []), add("dinner", "noodles"));
    let choices = snapshot.choices ?? [];
    let browsing = selectOption(choices, { dinner: "noodles" }, "long");
    browsing = selectOption(choices, browsing, "go");
    expect(activeChoices(choices, browsing).map((choice) => choice.id)).toEqual([
      "morning",
      "bus",
      "dinner",
    ]);
    expect(
      projectTrip(snapshot, selectOption(choices, browsing, "late")).items.Kakunodate
        ?.durationMinutes,
    ).toBe(135);
    snapshot = apply(snapshot, { kind: "select", optionId: "go" });
    choices = snapshot.choices ?? [];
    expect(resolveOptions(choices)).toEqual({
      morning: "direct",
      length: "short",
      bus: "go",
      dinner: "fish",
    });
    expect(
      [...alternativePaths(choices, browsing, "length")].map((path) => [
        path.morning,
        path.length,
        path.dinner,
      ]),
    ).toEqual([
      ["late", "long", "noodles"],
      ["late", "short", "noodles"],
    ]);
    expect(() => apply(snapshot, { kind: "assign", itemId: "train", optionId: "fish" })).toThrow(
      RangeError,
    );
    expect(() => apply(snapshot, { kind: "assign", itemId: "train", optionId: "short" })).toThrow(
      RangeError,
    );
  });
  it("keeps details linked across schedules until a separate copy replaces one placement", () => {
    const snapshot = winterTrip();
    const train = projectTrip(snapshot).items.train;
    if (!train) throw new Error("Missing train");
    const linked = saveSchedule(snapshot, {
      ...train,
      title: "Updated train",
      travelMode: "WALKING",
    });
    expect(projectTrip(linked, { morning: "late" }).items.train).toMatchObject({
      title: "Updated train",
      travelMode: "DRIVING",
      startTime: "07:59",
    });
    const independent = apply(linked, {
      kind: "assign",
      itemId: "train",
      optionId: "late",
      fromOptionId: "late",
      newId: "second",
    });
    const later = projectTrip(independent, { morning: "late" });
    expect(later.items.train).toBeUndefined();
    expect(later.items.second?.startTime).toBe("07:59");
    if (!later.items.second) throw new Error("Missing copied train");
    const renamed = saveSchedule(
      independent,
      { ...later.items.second, title: "Different train" },
      { morning: "late" },
    );
    expect(projectTrip(renamed).items.train?.title).toBe("Updated train");
  });
  it("preserves the order of inactive linked rows around shared stops, including collapse", () => {
    const snapshot = apply(
      trip(visit("start"), visit("a"), visit("b"), visit("end")),
      create("route", "original", ["a", "b"]),
      add("route", "reverse", "original"),
    );
    const other = { route: "reverse" };
    const changed = reorderSchedule(snapshot, ["b", "start", "end", "a"], other);
    expect(projectTrip(changed).order).toEqual(["start", "a", "b", "end"]);
    expect(projectTrip(changed, other).order).toEqual(["b", "start", "end", "a"]);
    const collapsed = apply(
      changed,
      { kind: "select", optionId: "reverse" },
      { kind: "collapse", choiceId: "route" },
    );
    expect(collapsed.order).toEqual(["b", "start", "end", "a"]);
    expect(collapsed.items.a?.dayId).toBe(first);
    expect(collapsed.choices).toBeUndefined();
  });
  it("promotes the surviving child choices, then releases unused entries without deleting them", () => {
    const chosen = apply(winterTrip(), { kind: "removeOption", optionId: "early" });
    expect(resolveOptions(chosen.choices ?? []).morning).toBe("late");
    const reduced = apply(chosen, { kind: "removeOption", optionId: "direct" });
    expect(reduced.choices?.map((choice) => [choice.id, choice.parentOptionId])).toEqual([
      ["length", null],
    ]);
    expect(projectTrip(reduced).items.train?.startTime).toBe("07:59");
    expect(reduced.items.lunch?.dayId).toBeNull();
    expect(projectTrip(reduced).items.Kakunodate?.dayId).toBe(first);
    const direct = apply(
      winterTrip(),
      { kind: "select", optionId: "go" },
      { kind: "collapse", choiceId: "morning" },
    );
    expect(direct.items.Kakunodate?.dayId).toBe(last);
    expect(direct.items.train?.dayId).toBeNull();
    expect(direct.items.lunch?.dayId).toBeNull();
  });
  it("keeps the selector at a skipped stop and counts only items losing their last day", () => {
    const snapshot = apply(
      trip(visit("a"), visit("b"), visit("c")),
      create("route", "stop", ["b"]),
      add("route", "skip"),
      add("route", "tomorrow"),
      { kind: "assign", itemId: "b", optionId: "tomorrow", dayId: last },
    );
    const choices = snapshot.choices ?? [];
    const route = projectTrip(snapshot, { route: "skip" });
    const selectors = selectorsForDay(
      itemsInOrder(route),
      first,
      choices,
      { route: "skip" },
      Object.values(snapshot.items),
    );
    expect(selectors.get("c")?.map((choice) => choice.id)).toEqual(["route"]);
    expect(rangeImpact(snapshot, last, last).inboxCount).toBe(2);
    expect(rangeImpact(snapshot, first, first)).toEqual({
      inboxCount: 0,
      options: ["route: tomorrow"],
    });
    const empty = apply(trip(), create("question", "empty", []));
    expect(choiceDays(empty.choices ?? [], "question")).toEqual([first]);
  });
  it("leaves other options between the right neighbors after a reordered route becomes common", () => {
    const base = apply(
      trip(visit("a"), visit("b"), visit("c"), visit("d")),
      create("road", "first", ["a"]),
      create("stop", "second", ["b"]),
    );
    const plan = reorderSchedule(base, ["c", "b", "d", "a"]);
    const result = apply(plan, { kind: "collapse", choiceId: "road" });
    expect(projectTrip(result).order).toEqual(["c", "b", "d", "a"]);
    expect(projectTrip(plan).order).toEqual(["c", "b", "d", "a"]);
  });
  it("rejects a copied stay when the new departure is in a daylight-saving gap", () => {
    const day = "2027-03-12";
    const next = "2027-03-13";
    const last = "2027-03-14";
    const stay = itemForCreate("lodging", day, {
      id: "hotel",
      place: { placeId: "hotel" },
      lodging: lodgingForDates(day, next, { [next]: "02:15" }),
    });
    const original = createInitialSnapshot("dst", {
      startDate: day,
      endDate: last,
      destination: { placeId: "nyc" },
      timeZone: "America/New_York",
    });
    const snapshot = apply(
      saveSchedule(original, stay),
      {
        kind: "create",
        id: "route",
        dayId: day,
        optionId: "first",
        name: "Route",
        optionName: "First",
        itemIds: [stay.id],
      },
      add("route", "second"),
    );
    expect(() =>
      apply(snapshot, {
        kind: "assign",
        optionId: "second",
        itemId: stay.id,
        dayId: next,
        newId: "another",
        timeChoice: "later",
      }),
    ).toThrow(/daylight-saving gap/);
  });
  it("resolves concurrent assignments to unrelated options in either delivery order", () => {
    const initial = trip(visit("shared"));
    const choices = ["X", "Y"].flatMap(
      (id) => apply(initial, create(id, `option-${id}`, ["shared"])).choices ?? [],
    );
    const normalize = (input: TripChoice[]) =>
      cleanChoices(input, initial.items, initial.days).flatMap((choice) =>
        choice.options.filter((option) => option.placements.length).map((o) => o.id),
      );
    expect(normalize(choices)).toEqual(["option-X"]);
    expect(normalize(choices.toReversed())).toEqual(["option-X"]);
  });
  it("requires a fresh daylight-saving decision for a different date even on an inactive option", () => {
    const day = "2027-11-06";
    const repeat = "2027-11-07";
    const entry = itemForCreate("place", day, {
      id: "visit",
      title: "Visit",
      startTime: "01:15",
      timeChoice: "earlier",
    });
    const original = createInitialSnapshot("dst", {
      startDate: day,
      endDate: repeat,
      destination: { placeId: "nyc" },
      timeZone: "America/New_York",
    });
    const snapshot = apply(
      saveSchedule(original, entry),
      {
        kind: "create",
        id: "route",
        dayId: day,
        optionId: "first",
        name: "Route",
        optionName: "First",
        itemIds: [entry.id],
      },
      add("route", "second"),
    );
    const link = { kind: "assign", itemId: entry.id, optionId: "second", dayId: repeat } as const;
    expect(() => apply(snapshot, link)).toThrow(/ambiguous/);
    const saved = apply(snapshot, { ...link, timeChoice: "later" });
    expect(projectTrip(saved, { route: "second" }).items.visit?.timeChoice).toBe("later");
    expect(projectTrip(saved).items.visit?.timeChoice).toBe("earlier");
  });
  it("rejects unknown entries and new items past the trip limit, but still allows a link", () => {
    const snapshot = apply(
      trip(...Array.from({ length: 500 }, (_, i) => visit(`stop${i}`))),
      create("road", "one", ["stop0"]),
      add("road", "two"),
    );
    expect(() =>
      apply(snapshot, { kind: "assign", optionId: "two", itemId: "constructor", dayId: first }),
    ).toThrow();
    expect(() =>
      apply(snapshot, { kind: "assign", optionId: "two", itemId: "stop0", newId: "copy" }),
    ).toThrow(RangeError);
    expect(
      projectTrip(apply(snapshot, { kind: "assign", optionId: "two", itemId: "stop0" }), {
        road: "two",
      }).items.stop0?.dayId,
    ).toBe(first);
  });
  it("uses saved nested schedules instead of previews when comparing main routes", () => {
    const snapshot = apply(winterTrip(), { kind: "select", optionId: "long" });
    const paths = alternativePaths(snapshot.choices ?? [], { length: "short" }, "morning");
    expect(
      [...paths].map((path) => projectTrip(snapshot, path).items.Kakunodate?.durationMinutes),
    ).toEqual([135, 60, 60]);
  });
});
