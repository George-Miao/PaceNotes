import { definePlugin } from "nitro";
import { manageTimetable } from "../../src/features/routing/timetable/runtime.server";

// Nitro can initialize a replacement plugin before closing the old instance.
const shared = globalThis as typeof globalThis & {
  __paceNotesTimetable?: { controller: AbortController; done: Promise<void> };
};

export default definePlugin((nitro) => {
  const previous = shared.__paceNotesTimetable;
  previous?.controller.abort();
  const directory = process.env.MOTIS_DATA_DIR?.trim();
  if (!directory || process.env.MOTIS_URL?.trim()) return;

  const controller = new AbortController();
  const done = (async () => {
    await previous?.done;
    if (controller.signal.aborted) return;
    await manageTimetable(
      directory,
      process.env.ODPT_ACCESS_TOKEN?.trim() ?? "",
      controller.signal,
    );
  })().catch(() => {
    if (!controller.signal.aborted) console.error("MOTIS: timetable manager unavailable");
  });
  shared.__paceNotesTimetable = { controller, done };
  nitro.hooks.hook("close", async () => {
    controller.abort();
    await done;
    if (shared.__paceNotesTimetable?.controller === controller) delete shared.__paceNotesTimetable;
  });
});
