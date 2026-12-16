import { describe, expect, it } from "vitest";
import type { MapStop } from "~/features/routing/model";
import { googleMapsDayLinks } from "./route-export";

const stops: MapStop[] = [
  stop("a", "place-a", 35.1, 139.1, "DRIVING"),
  stop("b", "place-b", 35.2, 139.2, "DRIVING"),
  stop("c", "place-c", 35.3, 139.3, "DRIVING"),
];

it("opens a Google Maps route with place IDs and ordered waypoints", () => {
  const parsed = new URL(googleMapsDayLinks(stops)[0]?.url ?? "");
  expect(parsed.origin).toBe("https://www.google.com");
  expect(parsed.searchParams.get("origin_place_id")).toBe("place-a");
  expect(parsed.searchParams.get("destination_place_id")).toBe("place-c");
  expect(parsed.searchParams.get("waypoint_place_ids")).toBe("place-b");
  expect(parsed.searchParams.get("travelmode")).toBe("driving");
});

describe("whole-day route export", () => {
  const hotel = stop("hotel", "hotel", 35, 139, "DRIVING");
  const cafe = stop("cafe", "cafe", 35.1, 139.1, "WALKING");
  const park = stop("park", "park", 35.2, 139.2, "WALKING");

  it("uses the incoming modes without waiting for calculated routes", () => {
    const url = new URL(googleMapsDayLinks([hotel, cafe, park])[0]?.url ?? "");
    expect(url.searchParams.get("travelmode")).toBe("walking");
  });

  it.each([
    { ...park, breakBefore: true },
    { ...park, travelMode: "TRANSIT" as const },
  ])("lets Maps choose a mode without dropping stops across gaps or mode changes", (last) => {
    const url = new URL(googleMapsDayLinks([hotel, cafe, last])[0]?.url ?? "");
    expect(url.searchParams.has("travelmode")).toBe(false);
    expect(url.searchParams.get("origin_place_id")).toBe("hotel");
    expect(url.searchParams.get("waypoint_place_ids")).toBe("cafe");
    expect(url.searchParams.get("destination_place_id")).toBe("park");
  });

  it("skips consecutive duplicates but keeps a return to the starting place", () => {
    const url = new URL(googleMapsDayLinks([hotel, cafe, cafe, park, hotel])[0]?.url ?? "");
    expect(url.searchParams.get("origin_place_id")).toBe("hotel");
    expect(url.searchParams.get("waypoint_place_ids")).toBe("cafe|park");
    expect(url.searchParams.get("waypoints")).toBe("35.1,139.1|35.2,139.2");
    expect(url.searchParams.get("destination_place_id")).toBe("hotel");
  });

  it("requires two distinct places", () => {
    expect(googleMapsDayLinks([])).toEqual([]);
    expect(googleMapsDayLinks([hotel])).toEqual([]);
    expect(googleMapsDayLinks([hotel, { ...hotel, id: "checkout" }])).toEqual([]);
  });

  it("opens eleven stops together and starts the next link at the previous destination", () => {
    const visits = Array.from({ length: 12 }, (_, i) =>
      stop(`Stop ${i}`, `${i}`, 35, i, "DRIVING"),
    );
    const links = googleMapsDayLinks(visits);
    const sections = links.map(({ url }) => {
      const params = new URL(url).searchParams;
      return [
        params.get("origin_place_id"),
        ...(params.get("waypoint_place_ids")?.split("|") ?? []),
        params.get("destination_place_id"),
      ];
    });
    expect(sections).toEqual([
      ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10"],
      ["10", "11"],
    ]);
    expect(googleMapsDayLinks(visits.slice(0, 11))).toEqual(links.slice(0, 1));
  });

  it("keeps every stop in one URL when waypoint IDs would exceed the Maps URL limit", () => {
    const visits = Array.from({ length: 11 }, (_, i) =>
      stop(`Stop ${i}`, String(i).padStart(255, "a"), 35, i, "DRIVING"),
    );
    const links = googleMapsDayLinks(visits);
    expect(links).toHaveLength(1);
    const url = new URL(links[0]?.url ?? "");
    expect(url.href.length).toBeLessThanOrEqual(2048);
    expect(url.searchParams.get("origin")).toBe("35,0");
    expect(url.searchParams.get("waypoints")).toBe("35,1|35,2|35,3|35,4|35,5|35,6|35,7|35,8|35,9");
    expect(url.searchParams.get("destination")).toBe("35,10");
  });
});

function stop(
  id: string,
  placeId: string,
  latitude: number,
  longitude: number,
  travelMode: MapStop["travelMode"],
): MapStop {
  return {
    id,
    placeId,
    label: id,
    index: 1,
    latitude,
    longitude,
    countryCode: null,
    color: "#007bb8",
    textColor: "#fff",
    travelMode,
  };
}
