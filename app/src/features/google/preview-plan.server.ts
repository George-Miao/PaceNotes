import { z } from "zod";
import { routeEntries } from "../trip/day-plan";
import {
  type ItineraryItem,
  LocalTimeError,
  lodgingLeaveTime,
  resolveLocalTime,
  tripLanguageSchema,
} from "../trip/model";
import type { TripPreview } from "../trip/preview.server";

const legSchema = z.object({
  day: z.number().int().min(0).max(29),
  places: z.array(z.string().min(1).max(255)).min(2).max(27),
  mode: z.enum(["WALK", "DRIVE", "TRANSIT", "BUS", "TRAIN"]),
  departure: z.iso.datetime().optional(),
});

export const previewMapSize = { width: 600, height: 630 };

// This snapshot contains itinerary inputs only. Provider geometry never enters storage.
export const mapPlanSchema = z.object({
  language: tripLanguageSchema,
  title: z.string().max(200),
  date: z.string().max(200),
  legs: z.array(legSchema).min(1).max(32),
});
export type MapPlan = z.infer<typeof mapPlanSchema>;
export type MapLeg = z.infer<typeof legSchema>;

function departure(item: ItineraryItem, date: string, leaving: boolean, zone: string) {
  const time = leaving && item.lodging ? lodgingLeaveTime(item.lodging, date) : item.startTime;
  if (!time) return;
  try {
    return resolveLocalTime(date, time, zone, item.timeChoice ?? "reject");
  } catch (error) {
    if (!(error instanceof LocalTimeError)) throw error;
    return;
  }
}

const modes = { DRIVING: "DRIVE", WALKING: "WALK", TRANSIT: "TRANSIT" } as const;

export function previewMapPlan(
  { plans, language, title, period, duration }: TripPreview,
  zone: string,
): MapPlan | null {
  const days: MapLeg[][] = [];
  for (const [day, plan] of plans.entries()) {
    const previous = plans[day - 1];
    const { entries, predecessor } = routeEntries(previous, plan);
    const legs: MapLeg[] = [];
    let from: string | undefined;
    let time: string | undefined;
    function visit(to: string, mode: MapLeg["mode"], next: string | undefined) {
      if (from && from !== to) {
        const last = legs.at(-1);
        // Google permits 25 intermediate stops, but none on transit requests.
        if (
          (mode === "WALK" || mode === "DRIVE") &&
          last?.mode === mode &&
          last.places.at(-1) === from &&
          last.places.length < 27
        ) {
          last.places.push(to);
        } else {
          legs.push({
            day,
            mode,
            places: [from, to],
            ...(mode !== "WALK" && time ? { departure: time } : {}),
          });
        }
      }
      from = to;
      time = next;
    }
    for (const { item, key } of entries) {
      if (!item.place && !item.transport) continue;
      const date = item === predecessor && previous ? previous.day.date : plan.day.date;
      const next = departure(item, date, key.endsWith(":start"), zone);
      if (item.type === "transport") {
        const transport = item.transport;
        if (transport?.from) visit(transport.from.placeId, modes[item.travelMode], next);
        else from = undefined;
        // Do not invent a road connection for a flight or a custom transfer.
        if (transport?.to && (transport.mode === "train" || transport.mode === "bus")) {
          visit(transport.to.placeId, transport.mode === "train" ? "TRAIN" : "BUS", undefined);
        } else {
          from = transport?.to?.placeId;
          time = undefined;
        }
      } else if (item.place) {
        visit(item.place.placeId, modes[item.travelMode], next);
      }
    }
    if (legs.length) days.push(legs);
  }
  if (!days.length) return null;
  // Bound paid calls. Sample contiguous legs across all days, never join across a gap.
  const legs: MapLeg[] = [];
  for (let round = 0; legs.length < 32; round++) {
    const before = legs.length;
    for (const day of days) {
      const leg = day[round];
      if (leg) legs.push(leg);
      if (legs.length === 32) break;
    }
    if (legs.length === before) break;
  }
  return { language, title, date: [period, duration].filter(Boolean).join(" · "), legs };
}
