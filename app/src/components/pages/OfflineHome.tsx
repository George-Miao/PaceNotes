import { Icon } from "@iconify/react";
import cloudOffIcon from "@iconify-icons/lucide/cloud-off";
import { Brand } from "~/components/ui/Brand";
import { useTripText, useUiLanguage } from "~/features/trip/language";
import type { TripSnapshot } from "~/features/trip/model";

type Summary = Pick<TripSnapshot, "id" | "title" | "startDate" | "endDate">;

export function OfflineHome({ trips, missing }: { trips: Summary[]; missing: boolean }) {
  const text = useTripText();
  const date = new Intl.DateTimeFormat(useUiLanguage(), { dateStyle: "medium", timeZone: "UTC" });
  return (
    <div className="landing">
      <header className="site-header">
        <Brand />
        <button type="button" className="ghost-button" onClick={() => location.reload()}>
          {text("retry")}
        </button>
      </header>
      <main className="landing-content">
        <section className="recent-section" aria-labelledby="recent-title">
          <div className="section-heading">
            <h1 id="recent-title">{text("offlineTrips")}</h1>
            <span>{text("webReadOnly")}</span>
          </div>
          {missing || !trips.length ? (
            <div className="empty-state" role="status">
              <Icon icon={cloudOffIcon} aria-hidden="true" />
              <strong>{text(missing ? "offlineUnavailable" : "offlineEmpty")}</strong>
            </div>
          ) : null}
          <div className="recent-list">
            {trips.map((trip) => (
              <article key={trip.id}>
                <a href={`/trips/${trip.id}`}>
                  <strong>{trip.title || text("itinerary")}</strong>
                  <span>{date.formatRange(new Date(trip.startDate), new Date(trip.endDate))}</span>
                </a>
              </article>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
