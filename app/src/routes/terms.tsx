import { createFileRoute, useLoaderData } from "@tanstack/react-router";
import { StaticPage } from "~/components/pages/StaticPage";
import { useTripText } from "~/features/trip/language";

export const Route = createFileRoute("/terms")({ component: Terms });

function Terms() {
  const { authEnabled } = useLoaderData({ from: "__root__" });
  const text = useTripText();
  return (
    <StaticPage title="Terms" intro="PaceNotes is open source software supplied without warranty.">
      <h2>Shared links</h2>
      <p>
        {authEnabled
          ? text("webEditors")
          : "Anyone with a trip URL can view, edit, share, or delete that trip."}{" "}
        Do not put private or regulated information in a trip.
      </p>
      {authEnabled ? <p>{text("webPrivateSharing")}</p> : null}
      <h2>External services</h2>
      <p>
        Google Maps Platform supplies map, place, photo, review, time-zone, and default route
        content. Use is also subject to the Google Maps Platform Terms of Service and Google Privacy
        Policy. An operator can use MOTIS and open route data for eligible Japan public transport
        routes. The operator is responsible for the applicable data licenses and attribution.
      </p>
      <h2>No warranty</h2>
      <p>
        Routes, schedules, opening times, bookings, and place details can be wrong or out of date.
        Confirm critical travel information with the source.
      </p>
      <h2>Source</h2>
      <p>
        The application source is licensed under AGPL-3.0-or-later. Operators must provide the
        corresponding source for modified network deployments.
      </p>
    </StaticPage>
  );
}
