import { Icon } from "@iconify/react";
import arrowIcon from "@iconify-icons/lucide/arrow-right";
import copyIcon from "@iconify-icons/lucide/copy";
import mapIcon from "@iconify-icons/lucide/map";
import routeIcon from "@iconify-icons/lucide/route";
import sparkIcon from "@iconify-icons/lucide/sparkles";
import trashIcon from "@iconify-icons/lucide/trash-2";
import usersIcon from "@iconify-icons/lucide/users";
import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { type RecentTrip, readRecent, saveRecent } from "~/components/pages/recent-trips";
import { DestinationPicker } from "~/components/places/DestinationPicker";
import { FieldError } from "~/components/ui/FieldError";
import { WebAccountLinks } from "~/components/ui/WebAccountLinks";
import type { GooglePlaceSelection } from "~/features/google/google";
import { useTripTitle } from "~/features/google/use-trip-title";
import { useTripText, useUiLanguage } from "~/features/trip/language";
import { newTripSchema } from "~/features/trip/model";
import { createTrip, deleteTrip, getExistingTripIds } from "~/features/trip/trip.functions";
import type { WebAccess } from "~/features/trip/web-access.server";
import styles from "./LandingPage.module.css";
import { SiteFrame } from "./SiteFrame";

export function LandingPage({ access }: { access: WebAccess }) {
  const text = useTripText();
  const navigate = useNavigate();
  const today = new Date();
  const [startDate, setStartDate] = useState(today.toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(
    new Date(today.getTime() + 4 * 86_400_000).toISOString().slice(0, 10),
  );
  const [destination, setDestination] = useState<GooglePlaceSelection | null>(null);
  const [recent, setRecent] = useState<RecentTrip[] | null>(null);
  const [error, setError] = useState<
    "webInvalidDates" | "webCreateFailed" | "webCreateLimit" | null
  >(null);
  const [recentError, setRecentError] = useState<
    "webDeleteFailed" | "webCopyFailed" | "webRecentFailed" | null
  >(null);
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    if (access === "anonymous") return;
    const stored = readRecent();
    let active = true;
    void getExistingTripIds({ data: { ids: stored.map((trip) => trip.id) } })
      .then(({ ids }) => {
        if (!active) return;
        const existingIds = new Set(ids);
        const next = stored.filter((trip) => existingIds.has(trip.id));
        if (next.length !== stored.length) saveRecent(next);
        setRecent(next);
      })
      .catch(() => {
        if (!active) return;
        if (access === "unconfigured") setRecent(stored);
        else setRecentError("webRecentFailed");
      });
    return () => {
      active = false;
    };
  }, [access]);
  const selectDestination = useCallback(
    (place: GooglePlaceSelection | null) => setDestination(place),
    [],
  );

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!destination) return;
    const input = newTripSchema.safeParse({
      startDate,
      endDate,
      destination: destination.reference,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    });
    if (!input.success) {
      const dateError = input.error.issues.some(
        ({ path }) => path[0] === "startDate" || path[0] === "endDate",
      );
      setError(dateError ? "webInvalidDates" : "webCreateFailed");
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const result = await createTrip({ data: input.data });
      if ("error" in result) {
        setError("webCreateLimit");
        return;
      }
      await navigate({ to: "/trips/$tripId", params: { tripId: result.id } });
    } catch {
      setError("webCreateFailed");
    } finally {
      setCreating(false);
    }
  };
  const forget = (id: string) => {
    const next = (recent ?? []).filter((trip) => trip.id !== id);
    saveRecent(next);
    setRecent(next);
  };
  const copy = async (href: string) => {
    setRecentError(null);
    try {
      await navigator.clipboard.writeText(href);
    } catch {
      setRecentError("webCopyFailed");
    }
  };
  const remove = async (trip: RecentTrip, displayTitle: string) => {
    if (!confirm(text("webConfirmDelete", { title: displayTitle }))) return;
    setRecentError(null);
    try {
      await deleteTrip({ data: { id: trip.id } });
      forget(trip.id);
    } catch {
      setRecentError("webDeleteFailed");
    }
  };

  return (
    <SiteFrame account={<WebAccountLinks access={access} returnTo="/" />}>
      <main className="landing-content">
        <section className={access === "anonymous" ? `hero ${styles.signedOutHero}` : "hero"}>
          <div className="hero-copy">
            <span className="eyebrow">{text("heroEyebrow")}</span>
            <h1>
              {text("heroHeading")}
              <br />
              <span>{text("heroHeadingAccent")}</span>
            </h1>
            <p>{text("heroDescription")}</p>
            <div className={styles.heroActions}>
              {access === "anonymous" && (
                <a className="primary-button" href="/auth/login?returnTo=%2F">
                  {text("webSignIn")}
                </a>
              )}
              <a
                className="text-link"
                href="https://github.com/George-Miao/PaceNotes"
                rel="noreferrer"
              >
                {text("heroGithub")} <Icon icon={arrowIcon} />
              </a>
            </div>
          </div>
          {access !== "anonymous" && (
            <div className="hero-create">
              <form id="create" className="create-card" onSubmit={submit}>
                <div className="section-heading">
                  <h2>{text("webCreateTitle")}</h2>
                  {access === "unconfigured" ? <span>{text("webNoAccount")}</span> : null}
                </div>
                <div className="date-field-row">
                  <label className="field">
                    <span>{text("webStartDate")}</span>
                    <input
                      required
                      type="date"
                      value={startDate}
                      onChange={(event) => {
                        setStartDate(event.target.value);
                        if (event.target.value > endDate) setEndDate(event.target.value);
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>{text("webEndDate")}</span>
                    <input
                      required
                      type="date"
                      min={startDate}
                      value={endDate}
                      onChange={(event) => setEndDate(event.target.value)}
                    />
                  </label>
                </div>
                <DestinationPicker label={text("webDestination")} onSelect={selectDestination} />
                {error ? <FieldError>{text(error)}</FieldError> : null}
                <button
                  type="submit"
                  className="primary-button large-button"
                  disabled={creating || !destination}
                >
                  {text(creating ? "webCreating" : "webCreate")}
                  <Icon icon={arrowIcon} />
                </button>
                <p className="form-note">
                  {text(access === "signed-in" ? "webEditors" : "webLinkEditors")}
                </p>
              </form>
            </div>
          )}
        </section>
        <section id="features" className="feature-grid" aria-label={text("featuresLabel")}>
          <article>
            <Icon icon={mapIcon} />
            <h2>{text("featureMapTitle")}</h2>
            <p>{text("featureMapDetail")}</p>
          </article>
          <article>
            <Icon icon={usersIcon} />
            <h2>{text("featureEditTitle")}</h2>
            <p>{text("featureEditDetail")}</p>
          </article>
          <article>
            <Icon icon={routeIcon} />
            <h2>{text("featureDayTitle")}</h2>
            <p>{text("featureDayDetail")}</p>
          </article>
          <article>
            <Icon icon={sparkIcon} />
            <h2>{text("featureScaleTitle")}</h2>
            <p>{text("featureScaleDetail")}</p>
          </article>
        </section>

        {access !== "anonymous" && (
          <section className="recent-section" aria-labelledby="recent-title">
            <div className="section-heading">
              <h2 id="recent-title">{text("webRecent")}</h2>
              <span>{text("webStoredHere")}</span>
            </div>
            {recentError ? <FieldError>{text(recentError)}</FieldError> : null}
            {recent === null ? null : recent.length ? (
              <div className="recent-list">
                {recent.map((trip) => (
                  <RecentTripCard
                    key={trip.id}
                    trip={trip}
                    onCopy={copy}
                    onForget={forget}
                    onDelete={remove}
                  />
                ))}
              </div>
            ) : (
              <div className="empty-state">
                <Icon icon={mapIcon} aria-hidden="true" />
                <strong>{text("webNoRecent")}</strong>
                <p>{text("webRecentHint")}</p>
              </div>
            )}
          </section>
        )}
      </main>
    </SiteFrame>
  );
}

function RecentTripCard({
  trip,
  onCopy,
  onForget,
  onDelete,
}: {
  trip: RecentTrip;
  onCopy: (href: string) => Promise<void>;
  onForget: (id: string) => void;
  onDelete: (trip: RecentTrip, displayTitle: string) => Promise<void>;
}) {
  const text = useTripText();
  const language = useUiLanguage();
  const [visible, setVisible] = useState(false);
  const observe = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      setVisible(true);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const title = useTripTitle(
    trip.title,
    visible ? (trip.destinationPlaceId ?? "") : "",
    language,
    trip.id,
  );
  return (
    <article ref={!trip.title && trip.destinationPlaceId && !visible ? observe : undefined}>
      <a href={trip.href}>
        <strong>{title}</strong>
        <span>
          {text("webOpened", {
            date: new Date(trip.openedAt).toLocaleDateString(language, { dateStyle: "medium" }),
          })}
        </span>
      </a>
      <button
        type="button"
        className="icon-button"
        aria-label={text("webCopyTrip", { title })}
        onClick={() => onCopy(trip.href)}
      >
        <Icon icon={copyIcon} />
      </button>
      <button type="button" className="ghost-button" onClick={() => onForget(trip.id)}>
        {text("webForget")}
      </button>
      <button
        type="button"
        className="icon-button danger-icon"
        aria-label={text("deleteItem", { title })}
        onClick={() => onDelete(trip, title)}
      >
        <Icon icon={trashIcon} />
      </button>
    </article>
  );
}
