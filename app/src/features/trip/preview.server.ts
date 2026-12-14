import { createHash } from "node:crypto";
import type { PublicItinerary } from "../collaboration/document";
import { projectItems } from "./alternatives";
import { buildDayPlans } from "./day-plan";
import { createTripText } from "./language";

// Bump when the artwork changes so an old cached image cannot mask the new design.
export const posterVersion = "p10";

function label(value: string) {
  return value
    .toWellFormed()
    .replace(/[\p{Cc}\s\uFFFE\uFFFF]+/gu, " ")
    .trim();
}

function dateRange(language: string, first: string, last: string) {
  const start = new Date(first);
  const end = new Date(last);
  const format = new Intl.DateTimeFormat(language, { dateStyle: "long", timeZone: "UTC" });
  if (first === last) return format.format(start);
  if (!/^(ja|zh)/.test(language)) return format.formatRange(start, end);

  // ICU repeats both numeric dates for CJK ranges, even within one month.
  const until = new Intl.DateTimeFormat(language, {
    timeZone: "UTC",
    ...(first.slice(0, 4) !== last.slice(0, 4) && { year: "numeric" }),
    ...(first.slice(0, 7) !== last.slice(0, 7) && { month: "long" }),
    day: "numeric",
  });
  return `${format.format(start)} - ${until.format(end)}`;
}

export function tripPreview(view: PublicItinerary) {
  const language = view.tripLanguage ?? "en";
  const text = createTripText(language);
  const title = label(view.title.slice(0, 200)) || text("itinerary");
  const dates = view.days.map(({ date }) => date);
  const first = dates[0];
  const last = dates.at(-1);
  const period = first && last ? dateRange(language, first, last) : "";
  const dayCount = new Intl.NumberFormat(language, {
    style: "unit",
    unit: "day",
    unitDisplay: "long",
  }).format(dates.length);
  const duration = /^(ja|zh)/.test(language) ? dayCount.replace(/\s/g, "") : dayCount;
  const plans = buildDayPlans(
    projectItems(view.items, view.choices ?? []),
    view.days,
    view.calendarStartHour,
  );
  const hash = createHash("sha256").update(
    JSON.stringify([title, language, dates, view.timeZone, view.destinationPlaceId]),
  );
  const stops: string[] = [];
  for (const [day, plan] of plans.entries()) {
    for (const item of [...plan.start, ...plan.items, ...plan.end]) {
      if (item.type === "note") continue;
      // Only user-written place labels appear on the card. Never fetch provider content.
      const name = item.type === "place" ? label(item.title) : "";
      hash.update(
        JSON.stringify([
          day,
          item.type,
          name,
          item.place,
          item.transport,
          item.travelMode,
          item.startTime,
          item.timeChoice,
          item.durationMinutes,
          item.lodging,
        ]),
      );
      if (name) stops.push(name);
    }
  }
  const summary = stops
    .filter(
      (_, index) =>
        index === 0 || index === Math.floor(stops.length / 2) || index === stops.length - 1,
    )
    .map((name) => Array.from(name).slice(0, 32).join(""))
    .join(" → ");
  const description = [period, duration, summary].filter(Boolean).join(" | ");
  return {
    title,
    language,
    period,
    duration,
    plans,
    summary,
    description,
    version: (posterVersion + hash.digest("hex")).slice(0, 24),
  };
}

export type TripPreview = ReturnType<typeof tripPreview>;
