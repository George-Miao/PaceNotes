import { z } from "zod";
import type { GooglePlaceView } from "../google/google";
import { placeReferenceSchema } from "../trip/model";
import { decryptBytes, encryptBytes } from "./records";

export const maxTiles = 256;
export const maxMapBytes = 24 * 1024 * 1024;
export type MapTile = { x: number; y: number; z: number; image: Blob };
export type OfflineMap = { places: GooglePlaceView[]; tiles: MapTile[]; attribution: string };

const place = z.object({
  placeId: placeReferenceSchema.shape.placeId,
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  displayName: z.string().max(1024).nullable(),
  countryCode: z.string().length(2).nullable(),
  primaryType: z.string().max(128).nullable(),
  types: z.array(z.string().max(128)).max(128),
});
const tile = z
  .object({
    x: z.int().nonnegative(),
    y: z.int().nonnegative(),
    z: z.int().min(0).max(22),
    type: z.enum(["image/png", "image/jpeg"]),
    size: z.int().positive().max(maxMapBytes),
  })
  .refine(({ x, y, z }) => x < 2 ** z && y < 2 ** z);
const manifest = z.object({
  places: z.array(place).min(1).max(1001),
  tiles: z.array(tile).min(1).max(maxTiles),
  attribution: z.string().min(1).max(16384),
});
const record = z.object({
  headerSize: z
    .int()
    .positive()
    .max(4 * 1024 * 1024),
  body: z.unknown(),
});

// A single authenticated payload binds the coordinates and labels to the images.
// Blob slices avoid base64 and duplicate tile buffers in the reader.
export async function encodeMap(map: OfflineMap, hash: string, key: CryptoKey | null) {
  const header = manifest.parse({
    places: map.places,
    attribution: map.attribution,
    tiles: map.tiles.map(({ x, y, z, image }) => ({ x, y, z, type: image.type, size: image.size })),
  });
  const metadata = new Blob([JSON.stringify(header)]);
  const headerSize = record.shape.headerSize.parse(metadata.size);
  const payload = new Blob([metadata, ...map.tiles.map(({ image }) => image)]);
  if (payload.size - headerSize > maxMapBytes) throw new Error("Map too large");
  const body = key
    ? await encryptBytes(await payload.arrayBuffer(), key, `map:${hash}:${headerSize}`)
    : payload;
  return { headerSize, body };
}

export async function decodeMap(
  value: unknown,
  hash: string,
  key: CryptoKey | null,
): Promise<OfflineMap> {
  const { headerSize, body } = record.parse(value);
  const payload = key
    ? new Blob([await decryptBytes(body, key, `map:${hash}:${headerSize}`)])
    : z.instanceof(Blob).parse(body);
  if (payload.size - headerSize > maxMapBytes) throw new Error("Map too large");
  const header = manifest.parse(JSON.parse(await payload.slice(0, headerSize).text()));
  let offset = headerSize;
  const tiles = header.tiles.map(({ x, y, z, size, type }) => {
    const image = payload.slice(offset, offset + size, type);
    offset += size;
    return { x, y, z, image };
  });
  if (offset !== payload.size) throw new Error("Incomplete map");
  return { tiles, places: header.places, attribution: header.attribution };
}
