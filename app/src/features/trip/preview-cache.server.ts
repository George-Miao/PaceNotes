import { z } from "zod";
import { sql } from "../../db/client";
import { authConfig } from "../auth/config.server";
import { decodePublicItinerary } from "../collaboration/document";
import { previewMap, previewMapEnabled } from "../google/preview-map.server";
import { mapPlanSchema, previewMapPlan } from "../google/preview-plan.server";
import { posterVersion, tripPreview } from "./preview.server";
import { renderMapImage, renderTripImage } from "./preview-image.server";

const pending = z.object({
  id: z.string(),
  data: z.instanceof(Uint8Array),
  revision: z.string(),
  version: z.string().nullable(),
});

// The first fetch creates a card. Subsequent checks use the document revision to
// avoid decoding unchanged trips, then the route hash to ignore unrelated edits.
async function refresh(previewId: string) {
  await sql.begin(async (tx) => {
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${previewId}, 0))`;
    const [row] = await tx`
      SELECT t.id, d.data, d.updated_at::text AS revision, i.version
      FROM trips t JOIN documents d ON d.name = t.id
      LEFT JOIN trip_images i ON i.trip_id = t.id
      WHERE t.preview_id = ${previewId} AND t.state = 'active'
        AND (t.public_itinerary OR ${!authConfig()})
        AND (i.trip_id IS NULL OR NOT starts_with(i.version, ${posterVersion}) OR (i.revision <> d.updated_at
          AND i.generated_at < date_trunc('day', now(), 'UTC')))
      FOR SHARE OF t
    `;
    if (!row) return;
    const { id, data, revision, version } = pending.parse(row);
    const view = decodePublicItinerary(data);
    const card = tripPreview(view);
    if (version === card.version) {
      await tx`UPDATE trip_images SET revision = ${revision} WHERE trip_id = ${id}`;
      return;
    }
    const png = await renderTripImage(card);
    const plan = previewMapPlan(card, view.timeZone);
    await tx`
      INSERT INTO trip_images (trip_id, version, revision, png, route_plan)
      VALUES (${id}, ${card.version}, ${revision}, ${png}, ${JSON.stringify(plan)}::text::jsonb)
      ON CONFLICT (trip_id) DO UPDATE SET version = excluded.version,
        revision = excluded.revision, png = excluded.png, route_plan = excluded.route_plan,
        generated_at = now()
    `;
  });
}

const imageRow = z.object({
  png: z.instanceof(Buffer).nullable(),
  version: z.string().nullable(),
  route_plan: mapPlanSchema.nullable(),
});

async function readImage(previewId: string) {
  const [row] = await sql`
    SELECT CASE WHEN starts_with(i.version, ${posterVersion})
                     AND (i.revision = d.updated_at OR i.generated_at >= date_trunc('day', now(), 'UTC'))
                THEN i.png END AS png, i.version,
           CASE WHEN ${previewMapEnabled()} THEN i.route_plan END AS route_plan
    FROM trips t JOIN documents d ON d.name = t.id
    LEFT JOIN trip_images i ON i.trip_id = t.id
    WHERE t.preview_id = ${previewId} AND t.state = 'active'
      AND (t.public_itinerary OR ${!authConfig()})
  `;
  return row && imageRow.parse(row);
}

export async function tripImage(previewId: string, head = false) {
  let cached = await readImage(previewId);
  if (cached && !cached.png) {
    await refresh(previewId);
    cached = await readImage(previewId);
  }
  if (!cached?.png) return null;
  if (head || !cached.route_plan || !cached.version) return cached.png;

  // Recheck access after the network calls. A trip can become private while they run.
  const map = await previewMap(cached.version, cached.route_plan);
  const png = map ? await renderMapImage(cached.route_plan, map) : cached.png;
  const [active] = await sql`
    SELECT 1 FROM trips WHERE preview_id = ${previewId} AND state = 'active'
      AND (public_itinerary OR ${!authConfig()})
  `;
  return active ? png : null;
}

export async function refreshTripImages() {
  const rows = await sql`
    SELECT t.preview_id FROM trip_images i
    JOIN trips t ON t.id = i.trip_id JOIN documents d ON d.name = t.id
    WHERE t.state = 'active' AND (t.public_itinerary OR ${!authConfig()})
      AND i.revision <> d.updated_at AND i.generated_at < date_trunc('day', now(), 'UTC')
    ORDER BY i.generated_at LIMIT 50
  `;
  for (const row of rows) await refresh(z.uuid().parse(row.preview_id));
}
