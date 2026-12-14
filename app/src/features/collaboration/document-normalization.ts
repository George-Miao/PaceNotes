import * as Y from "yjs";
import {
  calendarStartHourSchema,
  defaultCalendarStartHour,
  lodgingForDates,
  tripLanguageSchema,
} from "../trip/model";
import { writeChoices } from "./choice-records";
import { readPlan } from "./document-projection";
import { choicesKey, friendsKey, itemsKey, metadataKey } from "./document-records";
import { expenseCorrections, writeAttachment } from "./expense-attachments";
import { projectFriends } from "./ledger-records";
import { tripRange } from "./trip-range";

export function normalizeTripDocument(document: Y.Doc): void {
  const metadata = document.getMap<unknown>(metadataKey);
  const storedCalendarStartHour = calendarStartHourSchema.safeParse(
    metadata.get("calendarStartHour"),
  );
  const legacyCalendarHours = metadata.get("calendarHours");
  const calendarStartHour = storedCalendarStartHour.success
    ? storedCalendarStartHour.data
    : legacyCalendarHours === 24
      ? 0
      : legacyCalendarHours === 30
        ? 6
        : defaultCalendarStartHour;
  const migrateCalendarStartHour =
    !storedCalendarStartHour.success || metadata.has("calendarHours");
  const legacyLanguage = tripLanguageSchema.safeParse(metadata.get("language"));
  const storedTripLanguage = tripLanguageSchema.nullable().safeParse(metadata.get("tripLanguage"));
  const migrateLanguage =
    !storedTripLanguage.success || metadata.has("language") || metadata.has("uiLanguage");
  const tripLanguage = storedTripLanguage.success
    ? storedTripLanguage.data
    : legacyLanguage.success
      ? legacyLanguage.data
      : null;
  const items = Array.from(document.getMap<Y.Map<unknown>>(itemsKey).values()).filter(
    (item) => item instanceof Y.Map,
  );
  const notes = items.filter(
    (item) =>
      item.get("type") === "note" &&
      (item.get("startTime") !== null || item.get("durationMinutes") !== 0),
  );
  const lodgings = items.flatMap((item) => {
    if (item.get("type") !== "lodging") return [];
    const raw = item.get("lodging");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
    const value = raw as Record<string, unknown>;
    if (typeof value.startDate !== "string" || typeof value.endDate !== "string") return [];
    const previous =
      value.leaveTimes && typeof value.leaveTimes === "object" && !Array.isArray(value.leaveTimes)
        ? Object.fromEntries(
            Object.entries(value.leaveTimes).flatMap(([date, time]) =>
              typeof time === "string" ? [[date, time]] : [],
            ),
          )
        : {};
    const lodging = lodgingForDates(value.startDate, value.endDate, previous);
    return JSON.stringify(raw) === JSON.stringify(lodging) ? [] : [{ item, lodging }];
  });
  const plan = document.getMap(choicesKey).size ? readPlan(document, tripRange(metadata)) : null;
  const corrections = expenseCorrections(document, plan?.managed);
  const friendCorrections = projectFriends(document.getMap<Y.Map<unknown>>(friendsKey)).corrections;
  if (
    !migrateCalendarStartHour &&
    !migrateLanguage &&
    !plan &&
    notes.length === 0 &&
    lodgings.length === 0 &&
    corrections.length === 0 &&
    friendCorrections.length === 0
  )
    return;
  document.transact(() => {
    if (migrateCalendarStartHour) {
      metadata.set("calendarStartHour", calendarStartHour);
      metadata.delete("calendarHours");
    }
    if (migrateLanguage) {
      metadata.set("tripLanguage", tripLanguage);
      metadata.delete("language");
      metadata.delete("uiLanguage");
    }
    for (const note of notes) {
      note.set("startTime", null);
      note.set("durationMinutes", 0);
    }
    for (const { item, lodging } of lodgings) item.set("lodging", lodging);
    if (plan) {
      writeChoices(document, plan.choices);
      const records = document.getMap<Y.Map<unknown>>(itemsKey);
      if (plan.managed) {
        for (const id of plan.managed.keys()) {
          const record = records.get(id);
          if (record && record.get("dayId") !== null) record.set("dayId", null);
        }
      }
    }
    for (const { record, name } of friendCorrections) record.set("name", name);
    for (const { record, next } of corrections) writeAttachment(record, next);
  }, "normalize-document");
}
