import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";
import { z } from "zod";
import { directLimit, pack, rows, unzip } from "./archives";
import { loadMlit } from "./mlit";
import { distance, type Point } from "./rail-geometry";
import type { Stop } from "./rail-network";

const minimumCoverage = 0.95;
const table = z.instanceof(Uint8Array);
const railTables = z.object({
  "trips.txt": table,
  "routes.txt": table,
  "stops.txt": table,
  "stop_times.txt": table,
});
const identifier = z.string().min(1);
const stopTime = z.object({
  stop_id: identifier,
  stop_sequence: z.string().regex(/^\d+$/).pipe(z.coerce.number<string>().int()),
});
const stopSchema = z.object({
  stop_name: z.string().default(""),
  stop_lon: z.string().trim().min(1).pipe(z.coerce.number<string>().min(-180).max(180)),
  stop_lat: z.string().trim().min(1).pipe(z.coerce.number<string>().min(-90).max(90)),
});
type Row = Record<string, string>;
type Sequence = { stops: string[]; trips: string[] };

// The national stop times and provider shapes can contain millions of rows.
// Returning null keeps csv-parse from accumulating a second copy of either table.
function visitRows(bytes: Uint8Array, visit: (row: Row) => void) {
  try {
    parse<Row>(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), {
      bom: true,
      columns: true,
      skip_empty_lines: true,
      on_record(row) {
        visit(row);
        return null;
      },
    });
  } catch {
    throw new Error("Invalid rail GTFS table");
  }
}

function stopSequences(times: Uint8Array, candidates: Set<string>) {
  const ordered = new Map<string, z.infer<typeof stopTime>[]>();
  visitRows(times, (row) => {
    if (!row.trip_id || !candidates.has(row.trip_id)) return;
    const time = stopTime.parse(row);
    const trip = ordered.get(row.trip_id);
    if (trip) trip.push(time);
    else ordered.set(row.trip_id, [time]);
  });
  const sequences = new Map<string, Sequence>();
  const required = new Set<string>();
  for (const [trip, times] of ordered) {
    if (times.length < 2) continue;
    times.sort(
      (a, b) =>
        a.stop_sequence - b.stop_sequence ||
        (a.stop_id < b.stop_id ? -1 : a.stop_id > b.stop_id ? 1 : 0),
    );
    const stops = times.map((time) => time.stop_id);
    const key = stops.join("\0");
    const existing = sequences.get(key);
    if (existing) existing.trips.push(trip);
    else {
      sequences.set(key, { stops, trips: [trip] });
      for (const stop of stops) required.add(stop);
    }
  }
  return { sequences, required };
}

function writeShapes(original: Uint8Array | undefined, generated: Map<string, Point[]>) {
  const columns = [
    "shape_id",
    "shape_pt_lat",
    "shape_pt_lon",
    "shape_pt_sequence",
    "shape_dist_traveled",
  ];
  const chunks: Buffer[] = [];
  const batch: Row[] = [];
  function flush() {
    chunks.push(Buffer.from(stringify(batch, { columns, header: !chunks.length })));
    batch.length = 0;
  }
  function append(row: Row) {
    batch.push(row);
    if (batch.length === 8192) flush();
  }
  if (original) visitRows(original, append);
  for (const [shape, points] of [...generated].sort(([a], [b]) => a.localeCompare(b))) {
    let meters = 0;
    let previous: Point | undefined;
    for (const [index, point] of points.entries()) {
      if (previous) meters += distance(previous, point);
      append({
        shape_id: shape,
        shape_pt_lat: String(Number(point[1].toFixed(6))),
        shape_pt_lon: String(Number(point[0].toFixed(6))),
        shape_pt_sequence: String(index + 1),
        shape_dist_traveled: meters.toFixed(1),
      });
      previous = point;
    }
  }
  if (batch.length) flush();
  return Buffer.concat(chunks);
}

export async function enrichRail(source: string, mlit: string, output: string): Promise<void> {
  const bytes = await readFile(source);
  const files = unzip(bytes, directLimit);
  const tables = railTables.parse(files);
  const routes = new Set<string>();
  for (const row of rows(tables["routes.txt"])) {
    if (row.route_type === "101") routes.add(identifier.parse(row.route_id));
  }
  const trips = rows(tables["trips.txt"]);
  const candidates = new Set<string>();
  for (const trip of trips) {
    if (trip.route_id && routes.has(trip.route_id) && !trip.shape_id?.trim()) {
      candidates.add(identifier.parse(trip.trip_id));
    }
  }
  if (!candidates.size) return writeFile(output, bytes);

  const { sequences, required } = stopSequences(tables["stop_times.txt"], candidates);
  const stops = new Map<string, Stop>();
  visitRows(tables["stops.txt"], (row) => {
    if (!row.stop_id || !required.has(row.stop_id)) return;
    const stop = stopSchema.parse(row);
    stops.set(row.stop_id, { name: stop.stop_name, point: [stop.stop_lon, stop.stop_lat] });
  });
  const generated = new Map<string, Point[]>();
  const assignments = new Map<string, string>();
  if (sequences.size) {
    const network = await loadMlit(mlit);
    for (const [key, sequence] of sequences) {
      const path = network.matchSequence(sequence.stops, stops);
      if (!path) continue;
      const id = `pn_n02_${createHash("sha256").update(key).digest("hex").slice(0, 20)}`;
      generated.set(id, path);
      for (const trip of sequence.trips) assignments.set(trip, id);
    }
  }
  const coverage = assignments.size / candidates.size;
  if (coverage < minimumCoverage) {
    throw new Error(
      `Rail shape coverage ${(coverage * 100).toFixed(1)}% is below ${minimumCoverage * 100}%`,
    );
  }
  const columns = Object.keys(trips[0] ?? {});
  if (!columns.includes("shape_id")) columns.push("shape_id");
  for (const trip of trips) {
    const assigned = trip.trip_id && assignments.get(trip.trip_id);
    if (assigned) trip.shape_id = assigned;
  }
  files["trips.txt"] = Buffer.from(stringify(trips, { header: true, columns }));
  files["shapes.txt"] = writeShapes(files["shapes.txt"], generated);
  await writeFile(output, pack(files));
}
