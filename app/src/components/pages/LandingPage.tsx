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
import { offlineKey } from "~/features/offline/key";
import {
  clearOfflineTrips,
  pruneOfflineTrips,
  removeOfflineTrip,
} from "~/features/offline/storage";
import { useTripText, useUiLanguage } from "~/features/trip/language";
import { newTripSchema } from "~/features/trip/model";
import {
  createTrip,
  deleteTrip,
  forgetRecentTrip,
  getRecentTrips,
} from "~/features/trip/trip.functions";
import type { WebAccess } from "~/features/trip/web-access.server";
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
  const [error, setError] = useState<
    "webInvalidDates" | "webCreateFailed" | "webCreateLimit" | null
  >(null);
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    if (access === "anonymous") void clearOfflineTrips();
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

  return (
    <SiteFrame account={<WebAccountLinks access={access} returnTo="/" />}>
      <main className="landing-content">
        <section className={access === "anonymous" ? "hero hero-signed-out" : "hero"}>
          <div className="hero-copy">
            <span className="eyebrow">{text("heroEyebrow")}</span>
            <h1>
              {text("heroHeading")}
              <br />
              <span>{text("heroHeadingAccent")}</span>
            </h1>
            <p>{text("heroDescription")}</p>
            <div className="hero-actions">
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

        {access !== "anonymous" && <RecentTrips signedIn={access === "signed-in"} />}
      </main>
    </SiteFrame>
  );
}

function RecentTrips({ signedIn }: { signedIn: boolean }) {
  const text = useTripText();
  const [recent, setRecent] = useState<RecentTrip[] | null>(null);
  const [recentError, setRecentError] = useState<
    "webDeleteFailed" | "webCopyFailed" | "webRecentFailed" | "webForgetFailed" | null
  >(null);
  useEffect(() => {
    let revision = 0;
    const refresh = async () => {
      const request = ++revision;
      const stored = readRecent();
      const key = offlineKey();
      try {
        const { ids, account } = await getRecentTrips({
          data: { ids: stored.map((trip) => trip.id) },
        });
        if (request !== revision) return;
        const existingIds = new Set(ids);
        const local = stored.filter((trip) => existingIds.has(trip.id));
        if (local.length !== stored.length) saveRecent(local);
        const combined = new Map(local.map((trip) => [trip.id, trip]));
        for (const trip of account) {
          const browser = combined.get(trip.id);
          combined.set(trip.id, {
            ...trip,
            href: browser?.href ?? new URL(`/trips/${trip.id}`, location.origin).href,
            openedAt:
              browser && Date.parse(browser.openedAt) > Date.parse(trip.openedAt)
                ? browser.openedAt
                : trip.openedAt,
          });
        }
        if (Boolean(key) === signedIn && key === offlineKey()) {
          void pruneOfflineTrips([...combined.keys()], key);
        }
        setRecent(
          [...combined.values()].sort((a, b) => Date.parse(b.openedAt) - Date.parse(a.openedAt)),
        );
        setRecentError(null);
      } catch {
        if (request !== revision) return;
        setRecent(signedIn ? null : stored);
        if (signedIn) setRecentError("webRecentFailed");
      }
    };
    void refresh();
    if (signedIn) window.addEventListener("focus", refresh);
    return () => {
      revision++;
      window.removeEventListener("focus", refresh);
    };
  }, [signedIn]);

  const dismiss = async (id: string) => {
    await removeOfflineTrip(id);
    const local = readRecent();
    if (local.some((trip) => trip.id === id)) saveRecent(local.filter((trip) => trip.id !== id));
    setRecent((current) => current?.filter((trip) => trip.id !== id) ?? null);
  };
  const forget = async (id: string) => {
    setRecentError(null);
    try {
      if (signedIn) await forgetRecentTrip({ data: { id } });
      await dismiss(id);
    } catch {
      setRecentError("webForgetFailed");
    }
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
      await dismiss(trip.id);
    } catch {
      setRecentError("webDeleteFailed");
    }
  };

  return (
    <section className="recent-section" aria-labelledby="recent-title">
      <div className="section-heading">
        <h2 id="recent-title">{text("webRecent")}</h2>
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
