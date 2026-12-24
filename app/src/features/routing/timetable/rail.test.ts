import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { pack, rows, unzip } from "./archives";
import { enrichRail } from "./rail";
import type { Point } from "./rail-geometry";

let source: string;
let mlit: string;
let output: string;

beforeEach(async () => {
  const root = await mkdtemp(join(tmpdir(), "pacenotes-rail-"));
  source = join(root, "source.zip");
  mlit = join(root, "mlit.zip");
  output = join(root, "output.zip");
  return () => rm(root, { recursive: true, force: true });
});

function feed({ offset = 0, provider = false, matching = 1, missing = false } = {}) {
  const trips = [`route_id,service_id,trip_id${provider ? ",shape_id" : ""}`];
  const times = ["trip_id,arrival_time,departure_time,stop_id,stop_sequence"];
  function trip(route: string, id: string, end = "end", shape = "") {
    trips.push(`${route},weekday,${id}${provider ? `,${shape}` : ""}`);
    times.push(`${id},10:10:00,10:10:00,${end},10`, `${id},10:00:00,10:00:00,start,2`);
  }
  for (let i = 0; i < matching; i++) trip("fast", `fast-${i}`);
  if (missing) trip("fast", "missing", "unknown");
  if (provider) trip("fast", "provided", "end", "provider_shape");
  trip("local", "local");
  const files: Record<string, Uint8Array> = {
    "agency.txt": Buffer.from(
      "agency_id,agency_name,agency_url,agency_timezone\na,Test,https://example.com,Asia/Tokyo\n",
    ),
    "calendar_dates.txt": Buffer.from("service_id,date,exception_type\nweekday,20260101,1\n"),
    "routes.txt": Buffer.from(
      "route_id,route_type,route_long_name\nfast,101,Test Shinkansen\nlocal,2,Local\n",
    ),
    "stops.txt": Buffer.from(
      `stop_id,stop_name,stop_lat,stop_lon\nstart,Start,${35 + offset},135\nend,End,${35 + offset},135.03\n`,
    ),
    "stop_times.txt": Buffer.from(`\uFEFF${times.join("\r\n")}\r\n`),
    "trips.txt": Buffer.from(`${trips.join("\n")}\n`),
  };
  if (provider)
    files["shapes.txt"] = Buffer.from(
      "shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\nprovider_shape,35.0,135.0,1\nprovider_shape,35.0,135.03,2\n",
    );
  return pack(files);
}

function feature(line: string, coordinates: Point[], name = "") {
  return {
    type: "Feature",
    properties: { N02_003: line, N02_004: "Test Railway", N02_005: name },
    geometry: { type: "LineString", coordinates },
  };
}

function railway({ split = false, transfer = false, parallel = 0 } = {}) {
  const first = "テスト新幹線";
  const last = split ? "接続新幹線" : first;
  const tracks = [
    feature(first, [
      [135, 35],
      [135.01, 35.001],
      [135.02, 35],
    ]),
    feature(last, [
      [135.021, 35],
      [135.03, 35],
    ]),
    feature("Local", [
      [135, 35],
      [135.03, 35],
    ]),
  ];
  const stations = [
    feature(
      first,
      [
        [135, 35],
        [135.0001, 35],
      ],
      "Start",
    ),
    feature(
      last,
      [
        [135.0299, 35],
        [135.03, 35],
      ],
      "End",
    ),
  ];
  if (transfer)
    stations.push(
      feature(
        first,
        [
          [135.0199, 35],
          [135.02, 35],
        ],
        "Ｊunction 駅",
      ),
      feature(
        last,
        [
          [135.021, 35],
          [135.0211, 35],
        ],
        "Junction",
      ),
    );
  if (parallel) {
    const line = "競合新幹線";
    const lat = 35 + parallel;
    tracks.push(
      feature(line, [
        [135, lat],
        [135.01, lat + 0.001],
        [135.02, lat],
        [135.03, lat],
      ]),
    );
    stations.push(
      feature(
        line,
        [
          [135, lat],
          [135.0001, lat],
        ],
        "Start",
      ),
      feature(
        line,
        [
          [135.0299, lat],
          [135.03, lat],
        ],
        "End",
      ),
    );
  }
  return pack({
    "N02/UTF-8/N02_RailroadSection.geojson": Buffer.from(
      JSON.stringify({ type: "FeatureCollection", features: tracks }),
    ),
    "N02/UTF-8/N02_Station.geojson": Buffer.from(
      JSON.stringify({ type: "FeatureCollection", features: stations }),
    ),
    "N02/Shift_JIS/N02_Station.geojson": Buffer.from("ignored"),
  });
}

async function run(gtfs: Uint8Array, geometry: Uint8Array) {
  await Promise.all([writeFile(source, gtfs), writeFile(mlit, geometry)]);
  await enrichRail(source, mlit, output);
  return unzip(await readFile(output));
}

describe("rail shape enrichment", () => {
  it("adds a simplified track with cumulative distances only to high-speed trips", async () => {
    const original = feed();
    const result = await run(original, railway());
    const [fast, local] = rows(result["trips.txt"]);
    expect(fast?.shape_id).toMatch(/^pn_n02_[0-9a-f]{20}$/);
    expect(local?.shape_id).toBe("");
    const shapes = rows(result["shapes.txt"]);
    expect(new Set(shapes.map((row) => row.shape_id))).toEqual(new Set([fast?.shape_id]));
    expect(shapes.length).toBeGreaterThan(2);
    expect(shapes.length).toBeLessThan(5);
    expect(shapes[0]).toMatchObject({
      shape_pt_lat: "35",
      shape_pt_lon: "135",
      shape_pt_sequence: "1",
      shape_dist_traveled: "0.0",
    });
    expect(shapes.at(-1)).toMatchObject({ shape_pt_lat: "35", shape_pt_lon: "135.03" });
    expect(Number(shapes.at(-1)?.shape_dist_traveled)).toBeGreaterThan(2000);
    expect(result["stop_times.txt"]).toEqual(unzip(original)["stop_times.txt"]);
  });

  it("reuses a shape for matching sequences and leaves unmatched trips blank at 95% coverage", async () => {
    const result = await run(feed({ matching: 19, missing: true, provider: true }), railway());
    const trips = rows(result["trips.txt"]);
    const ids = new Set(
      trips.filter((trip) => trip.trip_id?.startsWith("fast-")).map((trip) => trip.shape_id),
    );
    expect(ids.size).toBe(1);
    expect(trips.find((trip) => trip.trip_id === "missing")?.shape_id).toBe("");
    expect(trips.find((trip) => trip.trip_id === "provided")?.shape_id).toBe("provider_shape");
    const shapes = rows(result["shapes.txt"]);
    expect(shapes.filter((shape) => shape.shape_id === "provider_shape")).toHaveLength(2);
    expect(new Set(shapes.map((shape) => shape.shape_id))).toEqual(
      new Set([...ids, "provider_shape"]),
    );
  });

  it("keeps the entire archive unchanged when the provider supplies all shapes", async () => {
    const original = feed({ matching: 0, provider: true });
    await writeFile(source, original);
    await enrichRail(source, mlit, output);
    expect(await readFile(output)).toEqual(Buffer.from(original));
  });

  it("connects separate lines only through a shared station", async () => {
    const result = await run(feed(), railway({ split: true, transfer: true }));
    expect(rows(result["trips.txt"])[0]?.shape_id).toMatch(/^pn_n02_/);
  });

  it("accepts close parallel tracks", async () => {
    const result = await run(feed(), railway({ parallel: 0.0002 }));
    expect(rows(result["trips.txt"])[0]?.shape_id).toMatch(/^pn_n02_/);
  });

  it.each([
    ["stations too far from GTFS stops", { offset: 2 }, {}],
    ["ambiguous parallel tracks", {}, { parallel: 0.002 }],
    ["nearby lines without a shared station", {}, { split: true }],
  ] as const)(
    "rejects insufficient coverage for %s without publishing a partial result",
    async (_, options, tracks) => {
      const original = feed(options);
      await expect(run(original, railway(tracks))).rejects.toThrow(/coverage 0.0% is below 95%/);
      expect(await readFile(source)).toEqual(Buffer.from(original));
      await expect(readFile(output)).rejects.toMatchObject({ code: "ENOENT" });
    },
  );
});
