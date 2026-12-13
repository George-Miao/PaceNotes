import { createServerFn } from "@tanstack/react-start";
import {
  getRequest,
  getRequestIP,
  setResponseHeader,
  setResponseStatus,
} from "@tanstack/react-start/server";
import { and, eq, inArray } from "drizzle-orm";
import type { H3Event } from "nitro/h3";
import { z } from "zod";
import { db, sql } from "../../db/client";
import { trips } from "../../db/schema";
import { insertTrip } from "../../db/trip-creation";
import { deleteLiveTrip } from "../../sync/hocuspocus";
import { authConfig } from "../auth/config.server";
import { decodePublicItinerary } from "../collaboration/document";
import { newTripSchema } from "./model";
import { requireWebEditor, webAccess } from "./web-access.server";

const tripIdSchema = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{20,32}$/) });
const tripIdsSchema = z.object({
  ids: z.array(tripIdSchema.shape.id).max(12),
});

export const getWebAccess = createServerFn({ method: "GET" }).handler(() => webAccess());

export const createTrip = createServerFn({ method: "POST" })
  .validator(newTripSchema)
  .handler(async ({ data }) => {
    await requireWebEditor();
    const request: Request & { runtime?: H3Event["runtime"] } = getRequest();
    const address = request.runtime?.node?.req.socket?.remoteAddress ?? getRequestIP() ?? "unknown";
    const id = await sql.begin((tx) => insertTrip(tx, address, () => data));
    if (!id) return { error: "rateLimit" } as const;
    return { id };
  });

export const getTripMetadata = createServerFn({ method: "GET" })
  .validator(tripIdSchema)
  .handler(async ({ data }) => {
    const access = await webAccess();
    // Do not serialize even a private trip's existence or title in an anonymous loader.
    if (access === "anonymous") return { access, title: null } as const;
    const [trip] = await db
      .select({
        id: trips.id,
        title: trips.title,
        startDate: trips.startDate,
        endDate: trips.endDate,
        state: trips.state,
        publicItinerary: trips.publicItinerary,
      })
      .from(trips)
      .where(eq(trips.id, data.id))
      .limit(1);
    if (trip?.state !== "active") return null;
    return { ...trip, access };
  });
export const getExistingTripIds = createServerFn({ method: "GET" })
  .validator(tripIdsSchema)
  .handler(async ({ data }) => {
    await requireWebEditor();
    if (data.ids.length === 0) return { ids: [] };
    const existing = await db
      .select({ id: trips.id })
      .from(trips)
      .where(and(inArray(trips.id, data.ids), eq(trips.state, "active")));
    return { ids: existing.map((trip) => trip.id) };
  });

export const deleteTrip = createServerFn({ method: "POST" })
  .validator(tripIdSchema)
  .handler(async ({ data }) => {
    await requireWebEditor();
    return { deleted: await deleteLiveTrip(data.id) };
  });

export const setPublicItinerary = createServerFn({ method: "POST" })
  .validator(tripIdSchema.extend({ enabled: z.boolean() }))
  .handler(async ({ data }) => {
    await requireWebEditor();
    if (!authConfig()) {
      setResponseStatus(404);
      throw new Error("Not found");
    }
    const [trip] = await db
      .update(trips)
      .set({ publicItinerary: data.enabled, updatedAt: new Date() })
      .where(and(eq(trips.id, data.id), eq(trips.state, "active")))
      .returning({ enabled: trips.publicItinerary });
    if (!trip) {
      setResponseStatus(404);
      throw new Error("Trip not found");
    }
    return trip;
  });

export const getPublicItinerary = createServerFn({ method: "GET" })
  .validator(tripIdSchema.extend({ revision: z.string().max(64).optional() }))
  .handler(async ({ data }) => {
    setResponseHeader("Cache-Control", "private, no-store");
    if (!authConfig()) return null;
    // The privacy check and snapshot read must use the same database snapshot,
    // including when the previous revision is unchanged or the trip was deleted.
    const [row] = await sql<{ revision: string; data: Buffer | null }[]>`
      SELECT d.updated_at::text AS revision,
             CASE WHEN d.updated_at::text <> ${data.revision ?? ""} THEN d.data END AS data
      FROM trips t JOIN documents d ON d.name = t.id
      WHERE t.id = ${data.id} AND t.state = 'active' AND t.public_itinerary
    `;
    if (!row) return null;
    if (!row.data) return { revision: row.revision, itinerary: null };
    return { revision: row.revision, itinerary: decodePublicItinerary(row.data) };
  });
