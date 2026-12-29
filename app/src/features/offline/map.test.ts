import { expect, it } from "vitest";
import { decodeMap, encodeMap, type OfflineMap } from "./map";
import { sessionKey } from "./records";

const map: OfflineMap = {
  places: [
    {
      placeId: "station",
      displayName: "Station",
      countryCode: "JP",
      primaryType: null,
      types: [],
      latitude: 35,
      longitude: 135,
      photos: [{ url: "https://example.org/temporary", authorAttributions: [] }],
    },
  ],
  attribution: "Map attribution",
  tiles: [
    { x: 3, y: 1, z: 2, image: new Blob([new Uint8Array([0, 1, 2, 255])], { type: "image/png" }) },
    { x: 7, y: 2, z: 3, image: new Blob([new Uint8Array([64, 0, 3])], { type: "image/jpeg" }) },
  ],
};

it.each([null, "aa".repeat(32)])(
  "preserves tile alignment and drops photo handles in a saved map (%#)",
  async (key) => {
    const secret = await sessionKey(key);
    const data = await encodeMap(map, "trip", secret);
    const saved = await decodeMap(structuredClone(data), "trip", secret);
    expect(saved.places[0]).not.toHaveProperty("photos");
    expect(saved.places[0]).toMatchObject({ placeId: "station", latitude: 35, longitude: 135 });
    expect(saved.attribution).toBe(map.attribution);
    expect(
      await Promise.all(
        saved.tiles.map(async ({ x, y, z, image }) => [
          x,
          y,
          z,
          image.type,
          [...new Uint8Array(await image.arrayBuffer())],
        ]),
      ),
    ).toEqual([
      [3, 1, 2, "image/png", [0, 1, 2, 255]],
      [7, 2, 3, "image/jpeg", [64, 0, 3]],
    ]);
  },
);

it("does not reveal encrypted tiles across sign-outs, sessions or trip IDs", async () => {
  const secret = await sessionKey("aa".repeat(32));
  const data = await encodeMap(map, "trip", secret);
  await expect(decodeMap(data, "trip", null)).rejects.toThrow();
  await expect(decodeMap(data, "trip", await sessionKey("bb".repeat(32)))).rejects.toThrow();
  await expect(decodeMap(data, "another", secret)).rejects.toThrow();
});

it("rejects invalid coordinates and truncated imagery instead of displaying partial data", async () => {
  const data = await encodeMap(map, "trip", null);
  if (!(data.body instanceof Blob)) throw new Error("Expected plaintext map");
  await expect(
    decodeMap({ ...data, body: data.body.slice(0, -1) }, "trip", null),
  ).rejects.toThrow();
  await expect(
    encodeMap({ ...map, places: map.places.map((p) => ({ ...p, latitude: 91 })) }, "trip", null),
  ).rejects.toThrow();
});
