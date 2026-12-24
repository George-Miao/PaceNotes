import { zipSync } from "fflate";
import { expect, it } from "vitest";
import { unzip } from "./archives";
import { excludePeriod } from "./calendars";

const decoder = new TextDecoder();

it("preserves base exceptions on both sides of a replacement across New Year", () => {
  const trips = "service_id,trip_id\nbase,bus\n";
  const bytes = zipSync({
    "calendar_dates.txt": Buffer.from(
      "service_id,date,exception_type\nextra,20261229,1\nextra,20261231,1\nbase,20270104,2\n",
    ),
    "calendar.txt": Buffer.from("service_id,start_date,end_date\nbase,20261101,20270131\n"),
    "trips.txt": Buffer.from(trips),
  });
  const result = unzip(excludePeriod(bytes, "20261230", "20270103"));
  expect(decoder.decode(result["trips.txt"])).toBe(trips);
  expect(decoder.decode(result["calendar_dates.txt"]).trimEnd().split(/\r?\n/)).toEqual([
    "service_id,date,exception_type",
    "extra,20261229,1",
    "base,20270104,2",
    "base,20261230,2",
    "base,20261231,2",
    "base,20270101,2",
    "base,20270102,2",
    "base,20270103,2",
  ]);
});

it("adds a new exception table clipped to each service's own dates", () => {
  const bytes = zipSync({
    "calendar.txt": Buffer.from(
      'service_id,start_date,end_date\n"a,b",20280229,20280229\nc,20280302,20280401\n',
    ),
  });
  const result = unzip(excludePeriod(bytes, "20280228", "20280301"));
  expect(decoder.decode(result["calendar_dates.txt"]).trimEnd().split(/\r?\n/)).toEqual([
    "service_id,date,exception_type",
    '"a,b",20280229,2',
  ]);
});
