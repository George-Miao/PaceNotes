import { isUtf8 } from "node:buffer";
import { crc32, inflateRawSync } from "node:zlib";
import { parse } from "csv-parse/sync";
import { zipSync } from "fflate";
import { z } from "zod";

const regionalLimit = 128 * 1024 * 1024;
export const directLimit = 2 * 1024 * 1024 * 1024;
type Files = Record<string, Uint8Array>;
type Schedule = { bytes: Uint8Array; agencies: string; period?: [string, string] };

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const cp932 = new TextDecoder("shift_jis", { fatal: true });

// Read single-disk ZIPs from the central directory: local sizes may be omitted
// when the publisher writes a data descriptor. Never trust either size alone.
function extract(
  bytes: Uint8Array,
  budget: { remaining: number },
  include?: (name: string) => boolean,
): Files {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (data.length < 22) throw new Error("invalid ZIP directory");
  const end = data.lastIndexOf("PK\x05\x06", data.length - 22);
  if (
    end < 0 ||
    end + 22 + data.readUInt16LE(end + 20) !== data.length ||
    data.readUInt32LE(end + 4) !== 0
  ) {
    throw new Error("invalid ZIP directory");
  }
  const count = data.readUInt16LE(end + 10);
  if (count > 256) throw new Error("too many ZIP members");
  const directory = data.readUInt32LE(end + 16);
  if (count !== data.readUInt16LE(end + 8) || directory + data.readUInt32LE(end + 12) !== end) {
    throw new Error("invalid ZIP directory");
  }

  const names = new Set<string>();
  const files: Files = Object.create(null);
  let offset = directory;
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || data.readUInt32LE(offset) !== 0x02014b50)
      throw new Error("invalid ZIP entry");
    const flags = data.readUInt16LE(offset + 8);
    const method = data.readUInt16LE(offset + 10);
    const checksum = data.readUInt32LE(offset + 16);
    const compressed = data.readUInt32LE(offset + 20);
    const size = data.readUInt32LE(offset + 24);
    const length = data.readUInt16LE(offset + 28);
    const local = data.readUInt32LE(offset + 42);
    const raw = data.subarray(offset + 46, offset + 46 + length);
    offset += 46 + length + data.readUInt16LE(offset + 30) + data.readUInt16LE(offset + 32);
    if (offset > end || local + 30 > directory || data.readUInt32LE(local) !== 0x04034b50)
      throw new Error("invalid ZIP entry");
    if (flags & 1 || (method !== 0 && method !== 8)) throw new Error("unsupported ZIP compression");
    const name = flags & 0x800 || isUtf8(raw) ? utf8.decode(raw) : cp932.decode(raw);
    if (
      !name ||
      name.includes("\0") ||
      /[\\:]/.test(name) ||
      name
        .replace(/\/$/, "")
        .split("/")
        .some((part) => !part || part === "." || part === ".." || part === "__proto__")
    ) {
      throw new Error("unsafe ZIP member path");
    }
    if (names.has(name)) throw new Error("duplicate ZIP member");
    names.add(name);
    const start = local + 30 + length + data.readUInt16LE(local + 28);
    if (
      start + compressed > directory ||
      data.readUInt16LE(local + 6) !== flags ||
      data.readUInt16LE(local + 8) !== method ||
      data.readUInt16LE(local + 26) !== length ||
      !raw.equals(data.subarray(local + 30, local + 30 + length))
    ) {
      throw new Error("invalid ZIP local header");
    }
    if (
      !(flags & 8) &&
      (data.readUInt32LE(local + 14) !== checksum ||
        data.readUInt32LE(local + 18) !== compressed ||
        data.readUInt32LE(local + 22) !== size)
    ) {
      throw new Error("inconsistent ZIP sizes or CRC");
    }
    budget.remaining -= size;
    if (budget.remaining < 0) throw new Error("GTFS download expands beyond size limit");
    const input = data.subarray(start, start + compressed);
    const output =
      method === 0 ? input : inflateRawSync(input, { maxOutputLength: Math.max(1, size) });
    if (output.length !== size || crc32(output) !== checksum) throw new Error("corrupt ZIP member");
    if (!include || include(name)) files[name] = output;
  }
  if (offset !== end) throw new Error("invalid ZIP directory");
  return files;
}

export function unzip(
  bytes: Uint8Array,
  limit = regionalLimit,
  include?: (name: string) => boolean,
): Files {
  return extract(bytes, { remaining: limit }, include);
}

export function pack(files: Files) {
  // Repaired mirrors must hash identically regardless of input order or build date.
  const sorted: Files = Object.create(null);
  for (const name of Object.keys(files).sort()) {
    const file = files[name];
    if (file) sorted[name] = file;
  }
  return zipSync(sorted, { mtime: new Date(1980, 0, 1) });
}

const tables = [
  "agency",
  "agency_jp",
  "attributions",
  "calendar",
  "calendar_dates",
  "fare_attributes",
  "fare_rules",
  "feed_info",
  "frequencies",
  "office_jp",
  "pattern_jp",
  "routes",
  "routes_jp",
  "shapes",
  "stop_times",
  "stops",
  "transfers",
  "translations",
  "trips",
  "trips_jp",
];

function normalize(bytes: Uint8Array, files: Files): Schedule {
  const roots = new Set(
    Object.keys(files)
      .filter((name) => /(?:^|\/)agency\.(txt|csv)$/.test(name))
      .map((name) => name.slice(0, name.lastIndexOf("/") + 1)),
  );
  // Some exports include temporary copies alongside the finished gtfs/.
  const candidates = roots.has("")
    ? [""]
    : [...roots].filter((root) => roots.size === 1 || /(?:^|\/)gtfs\/$/i.test(root));
  const [root] = candidates;
  if (!roots.size) throw new Error("missing agency.txt");
  if (candidates.length !== 1 || root === undefined) throw new Error("ambiguous GTFS directories");
  const flat: Files = Object.create(null);
  let changed = false;
  for (const [path, contents] of Object.entries(files)) {
    if (!path.startsWith(root) || path.lastIndexOf("/") + 1 !== root.length) continue;
    let name = path.slice(root.length);
    let value = contents;
    const table = /^(\w+)\.(txt|csv)$/.exec(name)?.[1];
    if (table && tables.includes(table)) {
      name = `${table}.txt`;
      if (!isUtf8(value)) value = Buffer.from(cp932.decode(value));
    }
    if (name in flat) throw new Error("duplicate GTFS table");
    flat[name] = value;
    changed ||= path !== name || contents !== value;
  }
  return validate(changed ? pack(flat) : bytes, flat, true);
}

export function rows(bytes: Uint8Array | undefined, firstOnly = false): Record<string, string>[] {
  if (!bytes) return [];
  try {
    return parse(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), {
      bom: true,
      columns: true,
      skip_empty_lines: true,
      relax_column_count: true,
      ...(firstOnly && { to: 1 }),
    });
  } catch {
    throw new Error("invalid GTFS CSV");
  }
}

const isoDate = z.iso.date();
export function serviceDate(value: string | undefined): string {
  if (
    !value ||
    !/^\d{8}$/.test(value) ||
    !isoDate.safeParse(`${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}`).success
  ) {
    throw new Error("invalid service date");
  }
  return value;
}

function period(files: Files): [string, string] {
  let start = "99991231";
  let end = "00010101";
  for (const row of rows(files["calendar.txt"])) {
    const from = serviceDate(row.start_date);
    const until = serviceDate(row.end_date);
    if (from < start) start = from;
    if (until > end) end = until;
  }
  for (const row of rows(files["calendar_dates.txt"])) {
    if (row.exception_type !== "1") continue;
    const day = serviceDate(row.date);
    if (day < start) start = day;
    if (day > end) end = day;
  }
  const [info] = rows(files["feed_info.txt"], true);
  if (info?.feed_start_date && serviceDate(info.feed_start_date) > start)
    start = info.feed_start_date;
  if (info?.feed_end_date && serviceDate(info.feed_end_date) < end) end = info.feed_end_date;
  if (end < start || !rows(files["trips.txt"], true).length)
    throw new Error("no scheduled service");
  return [start, end];
}

const required = ["agency.txt", "routes.txt", "stop_times.txt", "stops.txt", "trips.txt"];
function validate(
  bytes: Uint8Array,
  files: Files,
  regional: boolean,
  names?: Set<string>,
): Schedule {
  const missing = required.filter((name) => !(names ? names.has(name) : name in files));
  if (missing.length) throw new Error(`missing ${missing.join(", ")}`);
  if (!("calendar.txt" in files || "calendar_dates.txt" in files))
    throw new Error("missing service calendar");
  const agency = files["agency.txt"];
  if (!agency || !isUtf8(agency)) throw new Error("invalid agency encoding");
  const agencies = rows(agency)
    .map((row) => row.agency_id?.trim() || row.agency_name?.trim())
    .filter(Boolean)
    .join("; ")
    .replace(/[\t\r\n]/g, " ");
  try {
    return { bytes, agencies, period: period(files) };
  } catch (error) {
    // Direct sources outside the repository don't require revision dates.
    if (regional) throw error;
    return { bytes, agencies };
  }
}

const bundleExtension = /\.zip$/i;
const metadata = ["agency.txt", "trips.txt", "calendar.txt", "calendar_dates.txt", "feed_info.txt"];

export function schedules(bytes: Uint8Array, regional: boolean): Schedule[] {
  if (!regional) {
    // Validate all CRCs but don't retain the national rail stop times or shapes.
    const names = new Set<string>();
    const files = unzip(bytes, directLimit, (name) => {
      names.add(name);
      return metadata.includes(name);
    });
    return [validate(bytes, files, false, names)];
  }
  const budget = { remaining: regionalLimit };
  const files = extract(bytes, budget);
  const nested = Object.keys(files)
    .filter((name) => bundleExtension.test(name))
    .sort();
  if (!nested.length || "agency.txt" in files) return [normalize(bytes, files)];
  if (nested.length > 32) throw new Error("too many bundled GTFS archives");
  return nested.map((name) => {
    const child = files[name];
    if (!child) throw new Error("missing bundled archive");
    const feed = extract(child, budget);
    if (Object.keys(feed).some((path) => bundleExtension.test(path)))
      throw new Error("GTFS bundle nested more than one level");
    return normalize(child, feed);
  });
}
