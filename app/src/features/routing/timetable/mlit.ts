import { readFile } from "node:fs/promises";
import { z } from "zod";
import { directLimit, unzip } from "./archives";
import type { Point } from "./rail-geometry";
import { RailNetwork, type Section } from "./rail-network";

const tracks = "RailroadSection.geojson";
const stations = "Station.geojson";
const collection = z.object({ features: z.array(z.unknown()) });
const feature = z.object({
  properties: z
    .object({
      N02_003: z.string().nullish(),
      N02_004: z.string().nullish(),
      N02_005: z.string().nullish(),
    })
    .nullish(),
  geometry: z.object({ type: z.string(), coordinates: z.unknown() }).nullish(),
});
const lineString = z.array(
  z
    .tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)], z.unknown())
    .transform(([lon, lat]): Point => [lon, lat]),
);

function* sections(files: Record<string, Uint8Array>, suffix: string): Generator<Section> {
  const matches = Object.keys(files).filter((name) => name.endsWith(suffix));
  const data = matches[0] && files[matches[0]];
  if (matches.length !== 1 || !data)
    throw new Error(`MLIT archive must contain one UTF-8 ${suffix}`);
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(data));
  } catch {
    throw new Error(`Invalid MLIT ${suffix}`);
  }
  // Parse coordinates only for eligible lines, not the entire national dataset.
  for (const item of collection.parse(json).features) {
    const { properties, geometry } = feature.parse(item);
    const route = properties?.N02_003?.normalize("NFKC").trim();
    if (
      !geometry ||
      !route ||
      !(route.includes("新幹線") || ["奥羽線", "田沢湖線", "上越線"].includes(route))
    )
      continue;
    const line = JSON.stringify([route, properties?.N02_004?.normalize("NFKC").trim() ?? ""]);
    const name = properties?.N02_005 ?? "";
    const { type, coordinates } = geometry;
    const lines =
      type === "LineString"
        ? [coordinates]
        : type === "MultiLineString"
          ? z.array(z.unknown()).parse(coordinates)
          : [];
    for (const coordinates of lines) {
      const points = lineString.parse(coordinates);
      // Only the Gala Yuzawa spur of the Joetsu conventional line carries these trains.
      if (
        route === "上越線" &&
        !points.every(
          ([lon, lat]) => lon >= 138.79 && lon <= 138.82 && lat >= 36.93 && lat <= 36.96,
        )
      )
        continue;
      yield { line, name, points };
    }
  }
}

export async function loadMlit(path: string) {
  const files = unzip(
    await readFile(path),
    directLimit,
    (name) => name.includes("/UTF-8/") && (name.endsWith(tracks) || name.endsWith(stations)),
  );
  return new RailNetwork(sections(files, tracks), sections(files, stations));
}
