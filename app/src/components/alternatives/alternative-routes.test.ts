import { describe, expect, it } from "vitest";
import { alternativeLines, comparisonLines } from "~/components/places/route-lines";
import { buildRoutePlans } from "~/components/planner/planner-routes";
import type { GooglePlaceView } from "~/features/google/google";
import { type RouteLeg, routePairs } from "~/features/routing/route-legs";
import { placement, type TripChoice } from "~/features/trip/alternatives";
import { alternativeDayColor, dayColor } from "~/features/trip/day-colors";
import { buildDayPlans } from "~/features/trip/day-plan";
import { itemForCreate, type TripItem } from "~/features/trip/model";
import { alternativePlans, comparisonStops } from "./alternative-routes";

const first = "2027-11-07";
const second = "2027-11-08";
const days = [first, second].map((date) => ({ id: date, date }));

function place(placeId: string, latitude: number): GooglePlaceView {
  return {
    placeId,
    latitude,
    longitude: 139,
    countryCode: "JP",
    displayName: placeId,
    primaryType: null,
    types: [],
  };
}

function item(id: string, day = first) {
  return itemForCreate("place", day, { id, place: { placeId: id } });
}

function views(...ids: string[]) {
  return new Map(ids.map((id, index) => [id, place(id, 35 + index / 10)]));
}

describe("alternative map paths", () => {
  it("connects nested and empty options to the next morning without changing unrelated choices", () => {
    const train = itemForCreate("transport", first, {
      id: "train",
      travelMode: "WALKING",
      transport: {
        mode: "train",
        customMode: "",
        from: { placeId: "platform" },
        to: { placeId: "coast" },
      },
    });
    const early = item("early");
    const late = item("late");
    const short = item("short");
    const long = item("long");
    const finish = item("finish", second);
    const other = item("other", second);
    const managed = [early, late, short, train, long, finish, other];
    const option = (id: string, ...entries: TripItem[]) => ({
      id,
      name: id,
      note: "",
      placements: entries.map((entry) => placement(entry, managed.indexOf(entry) + 1)),
    });
    const choices: TripChoice[] = [
      {
        id: "time",
        name: "Time",
        dayId: first,
        parentOptionId: null,
        selectedId: "a",
        options: [option("a", early), option("b", late), option("skip")],
      },
      {
        id: "stay",
        name: "Stay",
        dayId: first,
        parentOptionId: "b",
        selectedId: "shorter",
        options: [option("shorter", short), option("longer", train, long)],
      },
      {
        id: "next",
        name: "Next",
        dayId: second,
        parentOptionId: null,
        selectedId: "usual",
        options: [option("usual", finish), option("changed", other)],
      },
    ];
    const variants = [
      ...alternativePlans(
        {
          items: [item("start"), ...managed.map((entry) => ({ ...entry, dayId: null }))],
          choices,
          displayed: {},
          previewed: new Set(["b", "skip", "longer", "changed"]),
          days,
          timeZone: "Asia/Tokyo",
          calendarStartHour: 6,
          places: views(
            "start",
            "early",
            "late",
            "short",
            "platform",
            "coast",
            "long",
            "finish",
            "other",
          ),
        },
        "en",
      ),
    ];
    const pairs = variants.flatMap((variant) => variant.pairs);
    expect(pairs.map(({ from, to }) => `${from.placeId}:${to.placeId}`).sort()).toEqual([
      "coast:long",
      "early:other",
      "late:platform",
      "late:short",
      "long:finish",
      "short:finish",
      "start:finish",
      "start:late",
    ]);
    expect(pairs.find(({ to }) => to.placeId === "finish")?.to.color).toBe(dayColor(1).background);
    expect(pairs.find(({ to }) => to.placeId === "platform")?.to).toMatchObject({
      travelMode: "WALKING",
      color: dayColor(0).background,
    });
    expect(variants.flatMap((variant) => variant.transports)).toMatchObject([
      { from: { placeId: "platform" }, to: { placeId: "coast" } },
    ]);
  });

  it("does not draw a shortcut for an unvisited skip or across an unresolved alternative", () => {
    const via = item("via");
    const missing = item("unresolved");
    const variants = alternativePlans(
      {
        items: [item("start"), via, missing, item("end")],
        choices: [
          {
            id: "detour",
            name: "Detour",
            dayId: first,
            parentOptionId: null,
            selectedId: "castle",
            options: [
              { id: "castle", name: "Castle", note: "", placements: [placement(via, 1)] },
              { id: "museum", name: "Museum", note: "", placements: [placement(missing, 2)] },
              { id: "skip", name: "Skip", note: "", placements: [] },
            ],
          },
        ],
        displayed: {},
        previewed: new Set(["castle", "museum"]),
        days,
        timeZone: "Asia/Tokyo",
        calendarStartHour: 6,
        places: views("start", "via", "end"),
      },
      "en",
    );
    expect([...variants].flatMap((variant) => variant.pairs)).toEqual([]);
  });

  it("marks a missing intermediate connection unknown without inventing a shortcut or exporting the previous day", () => {
    const places = views("start", "via", "end");
    const schedule = buildDayPlans(
      [item("start"), item("via", second), item("unresolved", second), item("end", second)],
      days,
    );
    const routes = buildRoutePlans(schedule, places, days, "Asia/Tokyo", "en", new Set([second]));
    expect([...routes.missing]).toEqual([second]);
    expect(routePairs(routes.plans)).toMatchObject([{ from: { id: "start" }, to: { id: "via" } }]);
    expect(routes.exportStops.get(second)?.map((stop) => stop.id)).toEqual(["via", "end"]);
  });

  it("never borrows the place before a terminal transport even when notes follow it", () => {
    const schedule = buildDayPlans(
      [
        item("start"),
        itemForCreate("transport", first, { id: "last-train" }),
        itemForCreate("note", first, { id: "note" }),
        item("end", second),
      ],
      days,
    );
    const routes = buildRoutePlans(
      schedule,
      views("start", "end"),
      days,
      "Asia/Tokyo",
      "en",
      new Set([second]),
    );
    expect(routes.plans[0]?.stops.map((stop) => stop.id)).toEqual(["end"]);
  });

  it("keeps opposite choices of the same repeated local departure distinct", () => {
    const schedule = buildDayPlans(
      [
        { ...item("a"), startTime: "01:30", timeChoice: "earlier" as const },
        { ...item("b"), startTime: "01:30", timeChoice: "later" as const },
      ],
      days,
    );
    const routes = buildRoutePlans(schedule, views("a", "b"), days, "America/New_York", "en");
    expect(routes.plans[0]?.stops.map((stop) => Date.parse(stop.departureTime ?? ""))).toEqual([
      Date.parse("2027-11-07T05:30:00Z"),
      Date.parse("2027-11-07T06:30:00Z"),
    ]);
  });
});

function leg(...points: number[]): RouteLeg {
  const from = place("start", points[0] ?? 0);
  const to = place("end", points.at(-1) ?? 0);
  return {
    from,
    to,
    fromId: from.placeId,
    toId: to.placeId,
    color: "blue",
    mode: "DRIVING",
    durationMinutes: 10,
    distanceMeters: 100,
    geometryQuality: "detailed",
    state: "ready",
    path: points.map((lat) => ({ lat, lng: 139, altitude: 0 })),
  };
}

function layer(color: string, ...legs: RouteLeg[]) {
  return { color, legs: new Map([[first, legs]]), transports: [] };
}

describe("coincident map lines", () => {
  it("draws shared portions once with current-route priority, matching only complete shapes in the legend", () => {
    const { lines, matches, colors } = comparisonLines(
      [
        layer("blue", leg(3, 3, 2), leg(2, 1)),
        layer("green", leg(1, 2, 3)),
        layer("red", leg(1, 2, 4, 3)),
        layer("orange"),
      ],
      1,
    );
    expect(matches).toEqual([[1], [0], [], []]);
    expect(colors).toEqual(["green", "green", "red", "orange"]);
    const visible = (hidden: number[], highlighted: number | null = null) => {
      const excluded = new Set(hidden);
      return lines.flatMap((part) => {
        const line = part.visible(excluded, highlighted);
        return line ? [[line.color, line.emphasis, line.path.map((point) => point.lat)]] : [];
      });
    };
    const normal = [
      ["green", "current", [1, 2]],
      ["green", "current", [2, 3]],
      ["red", "other", [2, 4, 3]],
    ];
    expect(visible([])).toEqual(normal);
    expect(visible([], 2)).toEqual([
      ["red", "highlighted", [1, 2]],
      ["green", "current", [2, 3]],
      ["red", "highlighted", [2, 4, 3]],
    ]);
    expect(visible([0, 1], 0)).toEqual([
      ["red", "other", [1, 2]],
      ["red", "other", [2, 4, 3]],
    ]);
    expect(visible([1, 2], 0)).toEqual([
      ["green", "highlighted", [1, 2]],
      ["green", "highlighted", [2, 3]],
    ]);
    expect(visible([0, 1, 2, 3], 2)).toEqual([]);
    expect(visible([])).toEqual(normal);
  });

  it("keeps the first color for a reversed duplicate when only the second route is visible", () => {
    const { lines } = comparisonLines(
      [layer("blue", leg(1, 2, 3)), layer("red", leg(3, 2), leg(2, 1, 2, 1))],
      0,
    );
    const hidden = new Set([0]);
    const visible = lines.map((line) => line.visible(hidden, 0));
    expect(visible).toMatchObject([{ color: "blue", emphasis: "other", path: leg(1, 2, 3).path }]);
    expect(lines[0]?.visible(hidden, 1)).toMatchObject({ color: "blue", emphasis: "highlighted" });
  });

  it("switches shared strokes to manual and approximate dashes only for the visible owner", () => {
    const { lines } = comparisonLines(
      [
        layer("blue", leg(1, 2, 3)),
        {
          ...layer("red", { ...leg(2, 3), geometryQuality: "approximate", path: [] }),
          transports: [
            {
              id: "train",
              label: "Train",
              color: "yellow",
              from: place("from", 2),
              to: place("to", 1),
            },
          ],
        },
      ],
      0,
    );
    const shown = new Set<number>();
    const normal = lines.map((line) => line.visible(shown, null));
    expect(normal).toMatchObject([
      { color: "blue", dashed: false, geodesic: false },
      { color: "blue", dashed: false, geodesic: false },
    ]);
    expect(lines.map((line) => line.visible(shown, 1))).toMatchObject([
      { color: "blue", emphasis: "highlighted", dashed: true, geodesic: true },
      { color: "blue", emphasis: "highlighted", dashed: true, geodesic: false },
    ]);
    const hidden = new Set([1]);
    for (const [index, line] of lines.entries()) {
      expect(line.visible(hidden, 1)).toBe(normal[index]);
    }
  });

  it("keeps shared markers and removes stops that belong only to hidden routes", () => {
    const places = views("a", "b", "c");
    const route = (color: string, ...ids: string[]) => ({
      color,
      plans: buildRoutePlans(
        buildDayPlans(
          ids.map((id) => item(id)),
          days,
        ),
        places,
        days,
        "Asia/Tokyo",
        "en",
      ).plans,
    });
    const routes = [route("blue", "a", "b"), route("red", "b", "c")];
    const markers = (hidden: number[]) =>
      comparisonStops(routes, 0, new Set(hidden)).map(({ placeId, color }) => [placeId, color]);
    expect(markers([])).toEqual([
      ["a", "blue"],
      ["b", "blue"],
      ["c", "red"],
    ]);
    expect(markers([0])).toEqual([
      ["b", "red"],
      ["c", "red"],
    ]);
    expect(markers([0, 1])).toEqual([]);
    expect(markers([1])).toEqual([
      ["a", "blue"],
      ["b", "blue"],
    ]);
  });

  it("uses each day's muted color for new dashes, including explicit train links", () => {
    const firstColor = dayColor(0).background;
    const secondColor = dayColor(1).background;
    const lines = alternativeLines(layer("unused", leg(1, 2, 3)), {
      legs: new Map([[first, [{ ...leg(4, 3, 2, 5), color: firstColor }]]]),
      transports: [
        {
          id: "train",
          label: "Train",
          color: secondColor,
          from: place("station", 5),
          to: place("destination", 6),
        },
      ],
    });
    expect(
      lines.map((line) => [
        line.color,
        line.emphasis,
        line.dashed,
        line.geodesic,
        line.path.map((point) => point.lat),
      ]),
    ).toEqual([
      [alternativeDayColor(firstColor), "muted", true, false, [4, 3]],
      [alternativeDayColor(firstColor), "muted", true, false, [2, 5]],
      [alternativeDayColor(secondColor), "muted", true, true, [5, 6]],
    ]);
  });
});
