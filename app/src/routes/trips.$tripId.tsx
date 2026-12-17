import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { RouteCacheProvider } from "~/features/routing/context";
import { useTripText } from "~/features/trip/language";
import { requireTripMetadata } from "~/features/trip/require-trip";
import { TripLoadError, TripNotFound } from "~/features/trip/route-state";
import { getTripMetadata } from "~/features/trip/trip.functions";

const Planner = lazy(() =>
  import("~/components/planner/Workspace").then((m) => ({ default: m.Planner })),
);
const AnonymousSession = lazy(() =>
  import("~/components/planner/AnonymousSession").then((m) => ({ default: m.AnonymousSession })),
);

export const Route = createFileRoute("/trips/$tripId")({
  loader: ({ params }) =>
    requireTripMetadata(() => getTripMetadata({ data: { id: params.tripId } })),
  gcTime: 0,
  preloadStaleTime: 0,
  headers: () => ({
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex, nofollow, noarchive",
  }),
  head: ({ loaderData }) => {
    const preview = loaderData?.preview;
    const alt = preview ? `${preview.title} | ${preview.description}` : "";
    return {
      meta: [
        { title: preview ? `${preview.title} - PaceNotes` : "PaceNotes" },
        { name: "robots", content: "noindex,nofollow,noarchive" },
        { name: "referrer", content: "no-referrer" },
        ...(preview
          ? [
              { name: "description", content: preview.description },
              { property: "og:title", content: preview.title },
              { property: "og:description", content: preview.description },
              { property: "og:url", content: preview.url },
              { property: "og:image", content: preview.image },
              { property: "og:image:type", content: "image/png" },
              { property: "og:image:width", content: "1200" },
              { property: "og:image:height", content: "630" },
              { property: "og:image:alt", content: alt },
              { name: "twitter:title", content: preview.title },
              { name: "twitter:description", content: preview.description },
              { name: "twitter:image", content: preview.image },
              { name: "twitter:image:alt", content: alt },
            ]
          : []),
      ],
    };
  },
  notFoundComponent: TripNotFound,
  errorComponent: TripLoadError,
  component: TripRoute,
});

function TripRoute() {
  const { tripId } = Route.useParams();
  const { access } = Route.useLoaderData();
  const text = useTripText();
  return (
    <Suspense
      fallback={
        <main className="not-found" role="status">
          {text("loadingTrip")}
        </main>
      }
    >
      <RouteCacheProvider key={`${tripId}:${access}`}>
        {access === "anonymous" ? (
          <AnonymousSession tripId={tripId} />
        ) : (
          <Planner tripId={tripId} signedIn={access === "signed-in"} />
        )}
      </RouteCacheProvider>
    </Suspense>
  );
}
