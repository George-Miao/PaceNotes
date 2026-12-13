import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import {
  getRequestHeader,
  setResponseHeader,
  setResponseStatus,
} from "@tanstack/react-start/server";
import { and, count, eq, gte, inArray, lt } from "drizzle-orm";
import * as Y from "yjs";
import { z } from "zod";
import { db, sql } from "../../db/client";
import { creationEvents, documents, trips } from "../../db/schema";
import { authConfig } from "../auth/config.server";
import { initializeTripDocument, readPublicItinerary } from "../collaboration/document";
import { createInitialSnapshot, newTripSchema } from "./model";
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
    const cutoff = new Date(Date.now() - 60 * 60 * 1000);
    const forwarded = getRequestHeader("x-forwarded-for")?.split(",")[0]?.trim();
    const clientAddress = forwarded || getRequestHeader("x-real-ip") || "unknown";
    const clientHash = createHash("sha256")
      .update(`${process.env.RATE_LIMIT_SALT ?? "pacenotes-local"}:${clientAddress}`)
      .digest("hex");

    await db.delete(creationEvents).where(lt(creationEvents.createdAt, cutoff));
    const existing = await db
      .select({ value: count() })
      .from(creationEvents)
      .where(and(eq(creationEvents.clientHash, clientHash), gte(creationEvents.createdAt, cutoff)));
    if (Number(existing[0]?.value ?? 0) >= 10)
      throw new Error("Trip creation limit reached. Try again later.");

    const id = randomBytes(18).toString("base64url");
    const snapshot = createInitialSnapshot(id, data);
    const document = new Y.Doc();
    initializeTripDocument(document, snapshot);
    const encoded = Buffer.from(Y.encodeStateAsUpdate(document));

    await db.transaction(async (transaction) => {
      await transaction.insert(trips).values({
        id,
        title: data.title,
        startDate: data.startDate,
        endDate: data.endDate,
        destinationPlaceId: data.destination.placeId,
        timeZone: data.timeZone,
      });
      await transaction.insert(documents).values({ name: id, data: encoded });
      await transaction.insert(creationEvents).values({ id: randomUUID(), clientHash });
    });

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
    const [trip] = await db
      .update(trips)
      .set({ state: "deleting", updatedAt: new Date() })
      .where(and(eq(trips.id, data.id), eq(trips.state, "active")))
      .returning({ id: trips.id });
    if (!trip) return { deleted: false };

    await new Promise((resolve) => setTimeout(resolve, 1_500));
    await db.delete(trips).where(eq(trips.id, data.id));
    return { deleted: true };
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
    const document = new Y.Doc();
    try {
      Y.applyUpdate(document, row.data);
      return { revision: row.revision, itinerary: readPublicItinerary(document) };
    } finally {
      document.destroy();
    }
  });
