import { describe, expect, it } from "vitest";
import type { Restaurant } from "~/features/gohan/model";
import type { MapStop } from "~/features/routing/route-legs";
import { restaurantPins } from "./restaurant-pins";

const stop: MapStop = {
  id: "morning",
  placeId: "cafe-entrance",
  label: "Cafe",
  index: 1,
  latitude: 35,
  longitude: 139,
  countryCode: "JP",
  color: "blue",
  textColor: "white",
  travelMode: "WALKING",
};

const cafe: Restaurant = {
  id: "1",
  url: "https://gohan.example/p/1",
  name: "Cafe",
  lat: 35,
  lng: 139,
  placeId: null,
  area: null,
  prefecture: null,
  address: null,
  genre: null,
  googleRating: null,
  googleReviewCount: null,
  tabelogRating: null,
  tabelogReviewCount: null,
  tabelogUrl: null,
  reviewCount: 0,
  verdict: null,
  wanted: false,
};

describe("Gohan map pins", () => {
  it("uses the numbered stop on exact place identity, not on name or coordinates", () => {
    const exact = { ...cafe, id: "2", url: "https://gohan.example/p/2", placeId: stop.placeId };
    const pins = restaurantPins([exact, cafe], [stop], []);
    expect(pins.badges.get(stop)).toBe(exact);
    expect([...pins.discoveries]).toEqual([cafe]);
  });

  it("finds a confirmed link on another visit sharing the same pin, even without a Google ID", () => {
    const place = { placeId: stop.placeId };
    const pins = restaurantPins([cafe], [stop], [{ place }, { place, gohanUrl: cafe.url }]);
    expect(pins.badges.get(stop)).toBe(cafe);
    expect(pins.discoveries.has(cafe)).toBe(false);
  });

  it("does not match a reused restaurant ID on a different Gohan instance", () => {
    const item = { place: { placeId: stop.placeId }, gohanUrl: "https://old.example/p/1" };
    const pins = restaurantPins([cafe], [stop], [item]);
    expect(pins.badges.has(stop)).toBe(false);
    expect(pins.discoveries.has(cafe)).toBe(true);
  });

  it("keeps a restaurant discoverable while its itinerary pin lacks a Google position", () => {
    const linked = { ...cafe, placeId: stop.placeId };
    const item = { place: { placeId: stop.placeId }, gohanUrl: linked.url };
    expect(restaurantPins([linked], [], [item]).discoveries.has(linked)).toBe(true);
  });
});
