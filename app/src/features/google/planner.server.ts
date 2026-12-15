import { z } from "zod";
import { sql } from "../../db/client";
import { hocuspocus } from "../../sync/hocuspocus";
import { decodePublicItinerary, readPublicItinerary } from "../collaboration/document";
import type { WebAccess } from "../trip/web-access.server";
import { googleServerKey } from "./key.server";
import { grantPhoto } from "./photo.server";
import type { plannerPlaceRequest, plannerRouteRequest } from "./planner-model";
import { plannerPlaces } from "./planner-places.server";
import { plannerRoutes } from "./planner-routes.server";

// Never turn a browser key or a shared link into a general-purpose Google proxy.
// Editors can see edits before the next save. Visitors get only the saved projection.
async function references(tripId: string, access: WebAccess) {
  const editor = access !== "anonymous";
  const live = editor ? hocuspocus.documents.get(tripId) : undefined;
  const [row] = await sql`
    SELECT CASE WHEN ${!live} THEN d.data END AS data
    FROM trips t JOIN documents d ON d.name = t.id
    WHERE t.id = ${tripId} AND t.state = 'active' AND (t.public_itinerary OR ${editor})
  `;
  if (!row) return null;
  const view = live
    ? readPublicItinerary(live)
    : decodePublicItinerary(z.instanceof(Uint8Array).parse(row.data));
  const ids = new Set([view.destinationPlaceId]);
  for (const item of view.items) {
    if (item.place) ids.add(item.place.placeId);
    if (item.transport?.from) ids.add(item.transport.from.placeId);
    if (item.transport?.to) ids.add(item.transport.to.placeId);
  }
  return ids;
}

async function stillVisible(tripId: string, access: WebAccess) {
  const rows = await sql`SELECT 1 FROM trips WHERE id = ${tripId} AND state = 'active'
    AND (public_itinerary OR ${access !== "anonymous"})`;
  return rows.count === 1;
}

export async function tripPlaces(
  { tripId, language, ids }: z.infer<typeof plannerPlaceRequest>,
  access: WebAccess,
) {
  const key = googleServerKey();
  if (!key) return null;
  const allowed = await references(tripId, access);
  if (!allowed) return null;
  const places = await plannerPlaces(
    key,
    tripId,
    language,
    ids.filter((id) => allowed.has(id)),
  );
  if (!(await stillVisible(tripId, access))) return null;
  return places.flatMap((place) =>
    place
      ? [
          {
            ...place,
            photos:
              access === "anonymous"
                ? []
                : place.photos.map(({ name, authorAttributions }) => ({
                    url: grantPhoto(key, tripId, name),
                    authorAttributions,
                  })),
          },
        ]
      : [],
  );
}

export async function tripRoutes(
  { tripId, language, legs }: z.infer<typeof plannerRouteRequest>,
  access: WebAccess,
) {
  const key = googleServerKey();
  if (!key) return null;
  const allowed = await references(tripId, access);
  if (!allowed) return null;
  const eligible = legs.filter(({ from, to }) => allowed.has(from) && allowed.has(to));
  const results = await plannerRoutes(key, tripId, language, eligible);
  if (!(await stillVisible(tripId, access))) return null;
  if (eligible.length === legs.length) return results;
  let index = 0;
  return legs.map((leg) => (leg === eligible[index] ? (results[index++] ?? null) : null));
}
