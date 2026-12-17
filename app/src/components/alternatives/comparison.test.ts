import { describe, expect, it } from "vitest";
import type { RouteLeg } from "~/features/routing/route-legs";
import { resolveOptions, type TripChoice } from "~/features/trip/alternatives";
import { buildCalendarLayout } from "~/features/trip/calendar-layout";
import { buildDayPlans } from "~/features/trip/day-plan";
import { itemForCreate, lodgingForDates, type TripItem } from "~/features/trip/model";
import { branchStops, comparisonDayIds, comparisonPaths } from "./comparison-paths";
import { comparisonSchedule, sharedStops, splitTracks } from "./comparison-schedule";

const monday = "2027-05-03";
const tuesday = "2027-05-04";

function choice(
  id: string,
  names: [string, ...string[]],
  parentOptionId: string | null = null,
): TripChoice {
  return {
    id,
    name: id,
    parentOptionId,
    dayId: monday,
    selectedId: names[0],
    options: names.map((name) => ({ id: name, name, note: "", placements: [] })),
  };
}

describe("comparison groups", () => {
  const train = choice("train", ["early", "late", "direct"]);
  const visit = choice("visit", ["short", "long"], "late");
  const lunch = choice("lunch", ["station", "bus"], "direct");
  const unrelated = choice("evening", ["show", "dinner"]);
  const choices = [train, visit, lunch, unrelated];

  it("pins the displayed route and shows one column per option with its saved choices", () => {
    const displayed = resolveOptions(choices, { train: "direct", lunch: "bus", evening: "dinner" });
    const page = comparisonPaths(choices, displayed, train);
    expect(page.paths.map((path) => path.steps.map(({ option }) => option.name))).toEqual([
      ["direct", "station"],
      ["early"],
      ["late", "short"],
    ]);
    expect(page.paths.filter((path) => path.selected).map((path) => path.selection.train)).toEqual([
      "early",
    ]);
    expect(page.paths.every((path) => path.selection.evening === "dinner")).toBe(true);
    expect(page.more).toBe(false);
  });

  it("ignores skipped stops in unselected nested options when spanning columns", () => {
    const root = choice("root", ["train", "bus"]);
    const trains = choice("trainTime", ["first", "second"], "train");
    const visit = {
      itemId: "visit",
      dayId: monday,
      startTime: "10:00",
      timeChoice: null,
      durationMinutes: 30,
      travelMode: "WALKING" as const,
      position: 0,
      lodging: null,
    };
    trains.options[0]?.placements.push(visit);
    const bus = root.options.find((option) => option.id === "bus");
    if (!bus) throw new Error("Missing bus route");
    const choices = [root, trains];
    expect(branchStops(choices, "root").optional.has("visit")).toBe(true);
    bus.placements.push({ ...visit, startTime: "11:00" });
    const moved = branchStops(choices, "root");
    expect(moved.optional.has("visit")).toBe(false);
    expect(moved.varying.has("visit")).toBe(true);
    bus.placements[0] = visit;
    expect(branchStops(choices, "root").varying.has("visit")).toBe(false);
  });

  it("shows only the focused question when it is nested below an inactive option", () => {
    const page = comparisonPaths(choices, resolveOptions(choices), visit);
    expect(
      page.paths.map(({ steps, selection, selected }) => [
        selection.train,
        steps.map(({ option }) => option.id),
        selected,
      ]),
    ).toEqual([
      ["late", ["short"], false],
      ["late", ["long"], false],
    ]);
  });

  it("extends a continuous row without dropping earlier routes or duplicating the current route", () => {
    const root = choice("root", ["local", "express", "coach"]);
    const seats = choice("seat", ["a", "b", "c", "d"], "local");
    const meal = choice("meal", ["hot", "cold"], "local");
    const branches = [root, seats, meal];
    const displayed = resolveOptions(branches, { root: "coach" });
    const first = comparisonPaths(branches, displayed, root, 2);
    const all = comparisonPaths(branches, displayed, root);
    expect(first.more).toBe(true);
    expect(all.paths.slice(0, 2)).toEqual(first.paths);
    expect(all.paths.map(({ number, selection }) => [number, selection.root])).toEqual([
      [1, "coach"],
      [2, "local"],
      [3, "express"],
    ]);
    expect(all.more).toBe(false);
    expect(
      comparisonPaths(branches, displayed, seats).paths.map((path) => path.selection.seat),
    ).toEqual(["a", "b", "c", "d"]);
  });
});

function leg(fromId: string, toId: string, durationMinutes: number): RouteLeg {
  return {
    fromId,
    toId,
    durationMinutes,
    state: "ready",
    mode: "WALKING",
    color: "blue",
    from: { placeId: fromId, latitude: 35, longitude: 139 },
    to: { placeId: toId, latitude: 35.1, longitude: 139 },
    path: [],
    geometryQuality: "approximate",
    distanceMeters: null,
  };
}

function timings(
  items: TripItem[],
  dates: string[],
  legs: Map<string, RouteLeg[]>,
  missing = new Set<string>(),
) {
  const plans = buildDayPlans(
    items,
    dates.map((date) => ({ id: date, date })),
    6,
  );
  return comparisonSchedule(
    plans,
    dates,
    { legs, missing },
    {
      timeZone: "America/New_York",
      language: "en",
      places: new Map(),
      calendarStartHour: 6,
    },
  );
}

describe("comparison timing", () => {
  const train = itemForCreate("transport", monday, {
    id: "train",
    title: "Express",
    startTime: "08:00",
    durationMinutes: 60,
    transport: { from: null, to: { placeId: "station" }, mode: "train", customMode: "" },
  });
  const spa = itemForCreate("place", monday, {
    id: "spa",
    title: "Spa",
    place: { placeId: "spa" },
    durationMinutes: 45,
  });
  const transfer = leg("train:to", "spa", 20);

  it("spans matching stops but preserves different times and overlapping events", () => {
    const stop = { ...spa, startTime: "09:00" };
    const tracks = (items: TripItem[]) =>
      buildCalendarLayout([{ id: monday, date: monday }], items, new Map(), 6);
    const baseline = tracks([train, stop]);
    const linked = splitTracks([...baseline, ...tracks([stop])]);
    expect(linked.common?.segments.map((s) => s.item.id)).toEqual(["spa"]);
    expect(linked.individual.map((t) => t.segments.map((s) => s.item.id))).toEqual([["train"], []]);
    for (const variant of [
      [{ ...stop, startTime: "10:00" }],
      [{ ...stop, durationMinutes: 60 }],
      [stop, { ...train, startTime: "09:15" }],
    ]) {
      expect(splitTracks([...baseline, ...tracks(variant)]).common).toBeNull();
    }
  });

  it("shows one shared travel warning only when every route has the same connection", () => {
    const stop = { ...spa, startTime: "09:10" };
    const track = (minutes: number) =>
      buildCalendarLayout(
        [{ id: monday, date: monday }],
        [train, stop],
        new Map([[monday, [leg("train:to", "spa", minutes)]]]),
        6,
      );
    const same = splitTracks([...track(11), ...track(11), ...track(11)]);
    expect(same.common?.routeGaps).toMatchObject([{ conflict: true, totalDurationMinutes: 11 }]);
    expect(same.individual.flatMap((column) => column.routeGaps)).toEqual([]);
    const different = splitTracks([...track(7), ...track(11)]);
    expect(different.common?.routeGaps).toEqual([]);
    expect(different.individual.map((column) => column.routeGaps[0]?.conflict)).toEqual([
      false,
      true,
    ]);
  });

  it("includes the next day only when a shared first stop inherits a different connection", () => {
    const days = [monday, tuesday, "2027-05-05"].map((date) => ({ id: date, date }));
    const event = itemForCreate("place", tuesday, { id: "event", place: { placeId: "hall" } });
    const early = { ...spa, startTime: "22:30" };
    const late = { ...spa, startTime: "23:10" };
    const compare = (next: TripItem, final?: TripItem) =>
      comparisonDayIds(
        [early, late].map((item) =>
          buildDayPlans(final ? [item, final, next] : [item, next], days, 6),
        ),
        [monday],
      );
    expect(compare(event)).toEqual([monday, tuesday]);
    expect(compare({ ...train, dayId: tuesday })).toEqual([monday]);
    const common = itemForCreate("place", monday, {
      id: "last",
      place: { placeId: "last" },
      startTime: "23:50",
    });
    expect(compare(event, common)).toEqual([monday]);
  });

  it("carries a flexible stop's ETA to a shared hotel and starts the next day at its leave time", () => {
    const stay = itemForCreate("lodging", monday, {
      id: "stay",
      place: { placeId: "inn" },
      lodging: lodgingForDates(monday, tuesday, { [tuesday]: "07:50" }),
    });
    const market = itemForCreate("place", tuesday, { id: "market", place: { placeId: "market" } });
    const legs = new Map([
      [monday, [transfer, leg("spa", "stay:end", 15)]],
      [tuesday, [leg("stay:start", "market", 25)]],
    ]);
    const result = timings([train, spa, stay, market], [monday, tuesday], legs);
    expect(result.total).toBe(120);
    expect(result.days.map((day) => [day.departure, day.travelMinutes])).toEqual([
      ["08:00", 95],
      ["07:50", 25],
    ]);
    expect(result.days[0]?.entries.map((entry) => entry.arrival)).toEqual([
      "09:00",
      "09:20",
      "10:20",
    ]);
    expect(result.days[1]?.entries.at(-1)?.arrival).toBe("08:15");
    const other = timings([spa, stay], [monday], new Map([[monday, [leg("spa", "stay:end", 15)]]]));
    expect(sharedStops([...result.days.slice(0, 1), ...other.days])).toEqual(
      new Set(["spa", "stay:end"]),
    );
  });

  it.each([15, 45])(
    "keeps %i-minute visits between the fixed lodging boundaries",
    (durationMinutes) => {
      const hotel = itemForCreate("lodging", monday, {
        id: "hotel",
        title: "Hotel",
        place: { placeId: "inn" },
        startTime: "09:00",
        lodging: lodgingForDates(monday, tuesday, { [tuesday]: "09:00" }),
      });
      const visit = itemForCreate("place", monday, {
        id: "before",
        title: "Visit",
        startTime: "09:30",
        durationMinutes,
      });
      const next = { ...visit, id: "after", dayId: tuesday, startTime: "08:30" };
      const result = timings([visit, hotel, next], [monday, tuesday], new Map());
      const rows = result.days.map(({ entries }) =>
        entries.map(({ item, warnings }) => [item.id, warnings]),
      );
      expect(rows).toEqual([
        [
          ["before", undefined],
          ["hotel:end", ["Overlaps Visit."]],
        ],
        [
          ["hotel:start", undefined],
          ["after", ["Overlaps Hotel."]],
        ],
      ]);
    },
  );

  it("flags a missed connection without shifting a fixed visit or hiding earlier overlaps", () => {
    const morning = itemForCreate("place", monday, {
      id: "tour",
      title: "Tour",
      startTime: "07:00",
      durationMinutes: 180,
    });
    const result = timings(
      [morning, train, { ...spa, startTime: "09:05" }],
      [monday],
      new Map([[monday, [transfer]]]),
    );
    const stop = result.days[0]?.entries.at(-1);
    expect(stop?.arrival).toBe("09:20");
    expect(stop?.item.startTime).toBe("09:05");
    expect(stop?.warnings).toEqual([
      "Overlaps Tour.",
      "Travel from Express cannot finish before this start time.",
    ]);
  });

  it("never presents an uncomputed or stale connection as an on-time arrival", () => {
    const visit = { ...spa, startTime: "09:05" };
    const stale = timings(
      [train, visit],
      [monday],
      new Map<string, RouteLeg[]>([[monday, [{ ...transfer, state: "stale" }]]]),
    );
    const unresolved = timings([train, visit], [monday], new Map(), new Set([monday]));
    for (const comparison of [stale, unresolved]) {
      expect(comparison.total).toBeNull();
      expect(comparison.days[0]?.entries.at(-1)?.arrival).toBeNull();
      expect(comparison.days[0]?.entries.at(-1)?.warnings).toBeUndefined();
    }
  });

  it("uses elapsed minutes across a repeated hour and distinguishes a next-day arrival", () => {
    const date = "2027-11-07";
    const early = { ...train, dayId: date, startTime: "01:45", durationMinutes: 30 };
    const schedule = timings(
      [
        { ...early, timeChoice: "earlier" },
        { ...early, id: "late", timeChoice: "later" },
      ],
      [date],
      new Map(),
    );
    expect(schedule.days[0]?.entries.map(({ arrival }) => arrival)).toEqual(["01:15", "02:15"]);
    expect(schedule.total).toBe(60);
    const overnight = timings([{ ...train, startTime: "23:45" }], [monday], new Map());
    expect(overnight.days[0]?.entries[0]?.arrival).toBe("00:45 (+1d)");
  });
});
