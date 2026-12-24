import { zipSync } from "fflate";
import { assert, describe, expect, it } from "vitest";
import { schedules, unzip } from "./archives";

const feed = {
  "agency.txt": Buffer.from('\ufeffagency_id,agency_name\r\n,大東市\r\n city ,Bus\r\n,"A\tB\nC"'),
  "trips.txt": Buffer.from("trip_headsign\n北条中学校"),
  "routes.txt": Buffer.from("route_id\nR"),
  "stop_times.txt": Buffer.from("trip_id,stop_id\nT,S"),
  "stops.txt": Buffer.from("stop_id\nS"),
  "calendar.txt": Buffer.from("service_id,start_date,end_date\nbase,20261201,20270115"),
};

const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

describe("GTFS schedules", () => {
  it("preserves the archive for deduplication and ignores unrelated non-UTF8 files", () => {
    const bytes = zipSync({ ...feed, "result.txt": Uint8Array.of(0x93, 0xfa) });
    const [result] = schedules(bytes, true);
    expect(result?.bytes).toBe(bytes);
    expect(result?.agencies).toBe("大東市; city; A B C");
  });

  it("repairs each bundled feed separately in name order and ignores temporary exports", () => {
    const wrapped = zipSync({
      "export/temp/agency.txt": Buffer.from("agency_name\nold"),
      "export/temp/stops.txt": Buffer.from("stop_id\nobsolete"),
      "export/gtfs/agency.txt": feed["agency.txt"],
      "export/gtfs/trips.txt": Buffer.concat([
        Buffer.from("trip_headsign\r\n"),
        Uint8Array.of(0x93, 0xfa, 0x96, 0x7b),
      ]),
      "export/gtfs/routes.txt": feed["routes.txt"],
      "export/gtfs/stops.txt": feed["stops.txt"],
      "export/gtfs/calendar.csv": feed["calendar.txt"],
      "export/gtfs/calendar_dates.csv": Buffer.from("service_id,date,exception_type"),
      "export/gtfs/stop_times.csv": feed["stop_times.txt"],
    });
    const flat = zipSync(feed);
    const [first, second] = schedules(
      zipSync({ "routes/b.zip": flat, "routes/a.zip": wrapped }),
      true,
    );
    assert.isDefined(first);
    assert.isDefined(second);
    expect(Buffer.from(second.bytes).equals(flat)).toBe(true);
    const files = unzip(first.bytes);
    expect(decoder.decode(files["agency.txt"])).toBe(feed["agency.txt"].toString());
    expect(decoder.decode(files["trips.txt"])).toBe("trip_headsign\r\n日本");
    expect(decoder.decode(files["calendar_dates.txt"])).toBe("service_id,date,exception_type");
    for (const name of ["calendar.txt", "stop_times.txt", "stops.txt"] as const) {
      expect(decoder.decode(files[name])).toBe(feed[name].toString());
    }
  });

  it("repairs a flat mixed-encoding table beyond the first 64 KiB", () => {
    const header = `trip_headsign\n${"A".repeat(65536)}`;
    const bytes = zipSync({
      ...feed,
      "trips.txt": Buffer.concat([Buffer.from(header), Uint8Array.of(0x93, 0xfa)]),
    });
    const [result] = schedules(bytes, true);
    assert.isDefined(result);
    expect(decoder.decode(unzip(result.bytes)["trips.txt"])).toBe(`${header}日`);
  });

  it("rejects nested traversal and a second level of bundling", () => {
    const inner = zipSync({ "../agency.txt": feed["agency.txt"] });
    expect(() => schedules(zipSync({ "bad.zip": inner }), true)).toThrow("unsafe ZIP member");
    const nested = zipSync({ "inner.zip": zipSync({ "feed.zip": zipSync(feed) }) });
    expect(() => schedules(nested, true)).toThrow("nested more than one level");
  });

  it("rejects a table collision after normalization", () => {
    expect(() =>
      schedules(zipSync({ ...feed, "calendar.csv": feed["calendar.txt"] }), true),
    ).toThrow("duplicate GTFS table");
  });

  it("requires the five core tables and a calendar for direct sources", () => {
    const { "calendar.txt": calendar, ...withoutCalendar } = feed;
    expect(() => schedules(zipSync(withoutCalendar), false)).toThrow("missing service calendar");
    expect(() => schedules(zipSync({ "calendar.txt": calendar }), false)).toThrow(
      "missing agency.txt, routes.txt, stop_times.txt, stops.txt, trips.txt",
    );
  });

  it("combines additions with regular dates then clips to the publisher's period", () => {
    const bytes = zipSync({
      ...feed,
      "calendar_dates.txt": Buffer.from(
        "service_id,date,exception_type\nextra,20261115,1\nextra,20270201,2",
      ),
      "feed_info.txt": Buffer.from("feed_start_date,feed_end_date\n20261116,20270131"),
    });
    expect(schedules(bytes, false)[0]?.period).toEqual(["20261116", "20270115"]);
    expect(
      schedules(
        zipSync({ ...feed, "feed_info.txt": Buffer.from("feed_end_date\n20261231") }),
        true,
      )[0]?.period,
    ).toEqual(["20261201", "20261231"]);
  });

  it("rejects empty trips and impossible dates on regional feeds", () => {
    expect(() =>
      schedules(zipSync({ ...feed, "trips.txt": Buffer.from("trip_id\n") }), true),
    ).toThrow("no scheduled service");
    expect(() =>
      schedules(
        zipSync({ ...feed, "calendar.txt": Buffer.from("start_date,end_date\n20260229,20260301") }),
        true,
      ),
    ).toThrow("invalid service date");
  });
});

describe("bounded ZIP extraction", () => {
  it("counts all expanded bytes, even when retaining only selected files", () => {
    const bytes = zipSync({ a: new Uint8Array(100), b: new Uint8Array(100) });
    expect(() => unzip(bytes, 199, (name) => name === "b")).toThrow("size limit");
    expect(Object.keys(unzip(bytes, 200, (name) => name === "b"))).toEqual(["b"]);
  });

  it("bounds inflation even when both headers understate the size", () => {
    const bytes = Buffer.from(zipSync({ a: new Uint8Array(1024) }));
    const directory = bytes.readUInt32LE(bytes.length - 6);
    bytes.writeUInt32LE(1, 22);
    bytes.writeUInt32LE(1, directory + 24);
    expect(() => unzip(bytes, 1)).toThrow();
  });

  it("checks CRCs of stored members", () => {
    const bytes = zipSync({ a: Uint8Array.of(1) }, { level: 0 });
    bytes[31] = 2;
    expect(() => unzip(bytes)).toThrow("corrupt ZIP member");
  });

  it("rejects duplicate entries and unsupported compression", () => {
    const bytes = Buffer.from(zipSync({ a: Uint8Array.of(1), b: Uint8Array.of(2) }));
    const directory = bytes.readUInt32LE(bytes.length - 6);
    bytes[directory + 47 + 46] = 97;
    expect(() => unzip(bytes)).toThrow("duplicate ZIP member");
    bytes.writeUInt16LE(12, directory + 10);
    expect(() => unzip(bytes)).toThrow("unsupported ZIP compression");
  });
});
