import { z } from "zod";
import { tripKey } from "../media/model";
import { placeReferenceSchema, travelModeSchema, tripLanguageSchema } from "../trip/model";

const placeId = placeReferenceSchema.shape.placeId.regex(/^[A-Za-z0-9_-]+$/);
export const photoName = z
  .string()
  .regex(/^places\/[A-Za-z0-9_-]{1,255}\/photos\/[A-Za-z0-9_-]{1,2048}$/);
const request = z.strictObject({ tripId: tripKey, language: tripLanguageSchema });
export const plannerPlaceRequest = request.extend({ ids: z.array(placeId).min(1).max(500) });
const leg = z
  .strictObject({
    from: placeId,
    to: placeId,
    mode: travelModeSchema,
    departureTime: z.iso.datetime({ precision: 3 }).optional(),
  })
  .refine(({ mode, departureTime }) => mode !== "WALKING" || !departureTime);
export const plannerRouteRequest = request.extend({ legs: z.array(leg).min(1).max(500) });
export type PlannerLeg = z.infer<typeof leg>;
export type PlannerPlace = {
  placeId: string;
  displayName: string | null;
  latitude: number;
  longitude: number;
  countryCode: string | null;
  primaryType: string | null;
  types: string[];
  photos: { name: string; authorAttributions: { displayName: string; uri: string | null }[] }[];
};
