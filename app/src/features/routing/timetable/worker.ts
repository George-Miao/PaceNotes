import { prepare } from "./prepare";

const [, , root, today] = process.argv;
if (!root || !today) throw new Error("Missing timetable directory or service day");

prepare(root, today, process.env.ODPT_ACCESS_TOKEN?.trim() ?? "").catch(() => {
  // Upstream errors may include signed redirect URLs.
  console.error("MOTIS: could not prepare schedules");
  process.exitCode = 1;
});
