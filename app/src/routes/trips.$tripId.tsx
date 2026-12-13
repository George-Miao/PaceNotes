import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { useTripText } from "~/features/trip/language";
import { requireTripMetadata, TripLoadError, TripNotFound } from "~/features/trip/route-state";
import { getTripMetadata } from "~/features/trip/trip.functions";

const Planner = lazy(() =>
  import("~/components/planner/Planner").then((m) => ({ default: m.Planner })),
);
const PublicTrip = lazy(() =>
  import("~/components/planner/PublicTrip").then((m) => ({ default: m.PublicTrip })),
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
  head: ({ loaderData }) => ({
    meta: [
      { title: `${loaderData?.title || "Trip"} - PaceNotes` },
      { name: "robots", content: "noindex,nofollow,noarchive" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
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
      {access === "anonymous" ? (
        <PublicTrip key={tripId} tripId={tripId} />
      ) : (
        <Planner key={tripId} tripId={tripId} signedIn={access === "signed-in"} />
      )}
    </Suspense>
  );
}
