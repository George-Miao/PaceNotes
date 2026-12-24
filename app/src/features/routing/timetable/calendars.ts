import { stringify } from "csv-stringify/sync";
import { directLimit, pack, rows, serviceDate, unzip } from "./archives";

const day = 86_400_000;
function midnight(value: string | undefined) {
  const date = serviceDate(value);
  return Date.parse(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}T00:00:00Z`);
}

export function excludePeriod(bytes: Uint8Array, start: string, end: string): Uint8Array {
  const files = unzip(bytes, directLimit);
  const first = midnight(start);
  const last = midnight(end);
  const exceptions = [["service_id", "date", "exception_type"]];
  for (const row of rows(files["calendar_dates.txt"])) {
    const date = serviceDate(row.date);
    if (date >= start && date <= end) continue;
    if (!row.service_id || !row.exception_type) throw new Error("invalid service exception");
    exceptions.push([row.service_id, date, row.exception_type]);
  }
  // Cancel regular service only where both editions apply. Neither additions
  // nor cancellations in that interval should survive from the old edition.
  let remaining = 128 * 1024 * 1024;
  for (const row of rows(files["calendar.txt"])) {
    if (!row.service_id) throw new Error("missing service ID");
    const from = Math.max(first, midnight(row.start_date));
    const until = Math.min(last, midnight(row.end_date));
    if (from > until) continue;
    remaining -= ((until - from) / day + 1) * (Buffer.byteLength(row.service_id) + 13);
    if (remaining < 0) throw new Error("calendar revision exceeds size limit");
    for (let time = from; time <= until; time += day) {
      const date = new Date(time).toISOString().slice(0, 10).replaceAll("-", "");
      exceptions.push([row.service_id, date, "2"]);
    }
  }
  files["calendar_dates.txt"] = Buffer.from(stringify(exceptions, { record_delimiter: "windows" }));
  return pack(files);
}
