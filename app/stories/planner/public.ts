import { readPublicItinerary } from "~/features/collaboration/document";
import { createDocument } from "./fixtures";

export async function getPublicItinerary({
  data: { id, revision },
}: {
  data: { id: string; revision?: string };
}) {
  if (id === "storybook-private-trip") return null;
  if (id === "storybook-unavailable-trip") throw new Error("Itinerary unavailable");
  if (revision) return { revision, itinerary: null };

  // Project the sample as the service would; never attach the visitor to an editing session.
  const document = createDocument(id === "storybook-empty-trip" ? "Empty" : "Populated");
  try {
    return { revision: "1", itinerary: readPublicItinerary(document) };
  } finally {
    document.destroy();
  }
}
