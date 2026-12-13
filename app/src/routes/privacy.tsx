import { createFileRoute, useLoaderData } from "@tanstack/react-router";
import { StaticPage } from "~/components/pages/StaticPage";
import { useTripText } from "~/features/trip/language";

export const Route = createFileRoute("/privacy")({ component: Privacy });

function Privacy() {
  const { authEnabled } = useLoaderData({ from: "__root__" });
  const text = useTripText();
  return (
    <StaticPage
      title="Privacy"
      intro={
        authEnabled
          ? text("webAccountPrivacy")
          : "PaceNotes has no user accounts. A random trip URL gives full edit access."
      }
    >
      <h2>Trip data</h2>
      <p>
        The server stores trip content, live collaboration data, Google Place IDs, and route
        settings. Editors can permanently delete a trip. A browser that already received data can
        keep its own copy.
      </p>
      {authEnabled ? <p>{text("webPrivateSharing")}</p> : null}
      <h2>Browser data</h2>
      <p>
        This browser stores recent trip links, the local display name, share-warning state, and
        application shell files. PaceNotes does not promise offline access to trip data.
      </p>
      <h2>Google Maps Platform</h2>
      <p>
        Place search, maps, place details, photos, reviews, time zones, and routes send requests to
        Google. The operator must publish its own Google privacy notices and configure restricted
        keys.
      </p>
      <h2>Optional MOTIS routing</h2>
      <p>
        When the operator enables MOTIS, the PaceNotes server can send transient coordinates to
        MOTIS for a public transport route with both endpoints in Japan. PaceNotes does not store
        these coordinates in Yjs or PostgreSQL. Google handles the route when MOTIS cannot.
      </p>
      <h2>Logs</h2>
      <p>
        Production logs do not contain full trip URLs, Google query text, notes, coordinates, or
        provider request parameters.
      </p>
    </StaticPage>
  );
}
