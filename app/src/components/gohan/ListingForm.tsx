import { Icon } from "@iconify/react";
import mapPinIcon from "@iconify-icons/lucide/map-pin";
import { useEffect, useState } from "react";
import { addRestaurant } from "~/features/gohan/gohan.functions";
import { failureText } from "~/features/gohan/messages";
import {
  type Catalog,
  type GohanFailure,
  type Listing,
  listingSchema,
  type RestaurantDetail,
} from "~/features/gohan/model";
import { loadPlacesLibrary } from "~/features/google/google";
import { useTripLanguage, useTripText } from "~/features/trip/language";
import styles from "./Panel.module.css";
import { loadVenue, type Venue } from "./venue";

export type ListingDraft = { venue: Venue; listing: Listing };

export function ListingForm({
  placeId,
  countryHint,
  user,
  draft,
  onDraft,
  onListed,
  onFailure,
}: {
  placeId: string;
  countryHint: string | null;
  user: Catalog["user"];
  draft: ListingDraft | null;
  onDraft: (draft: ListingDraft | null) => void;
  onListed: (result: { restaurant: RestaurantDetail; created: boolean }) => void;
  onFailure: (failure: GohanFailure) => void;
}) {
  const text = useTripText();
  const language = useTripLanguage();
  const [venue, setVenue] = useState<Venue | "unavailable" | null>(draft?.venue ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<GohanFailure | null>(null);

  useEffect(() => {
    if (venue !== null) return;
    let closed = false;
    async function load() {
      try {
        const { Place } = await loadPlacesLibrary(language);
        if (closed) return;
        const result = await loadVenue(Place, placeId, countryHint);
        if (!closed) setVenue(result ?? "unavailable");
      } catch {
        if (!closed) setVenue("unavailable");
      }
    }
    void load();
    return () => {
      closed = true;
    };
  }, [countryHint, language, placeId, venue]);

  if (venue === null) {
    return <span className="spinner" role="status" aria-label={text("loadingPlaceDetails")} />;
  }
  if (venue === "unavailable") {
    return (
      <div className={styles.row}>
        <span className="field-error" role="alert">
          {text("placeDetailsUnavailable")}
        </span>
        <button type="button" className="text-button" onClick={() => setVenue(null)}>
          {text("retry")}
        </button>
      </div>
    );
  }

  return (
    <form
      className={styles.stack}
      aria-busy={busy}
      onReset={() => {
        onDraft(null);
        setError(null);
      }}
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy || error === "uncertain") return;
        const form = event.currentTarget;
        const fields = new FormData(form);
        const genre = String(fields.get("genre")).trim();
        const tabelogUrl = String(fields.get("tabelogUrl")).trim();
        const listing = listingSchema.safeParse({
          placeId,
          name: String(fields.get("name")).trim(),
          lat: venue.lat,
          lng: venue.lng,
          ...(genre ? { genre } : {}),
          ...(tabelogUrl ? { tabelogUrl } : {}),
        });
        if (!listing.success) {
          setError("invalid");
          return;
        }
        if (!user) {
          onDraft({ venue, listing: listing.data });
          window.open("/auth/gohan", "_blank", "noopener,noreferrer");
          return;
        }
        setBusy(true);
        setError(null);
        const result = await addRestaurant({ data: { ...listing.data, userId: user.id } }).catch(
          () => ({ ok: false, error: "uncertain" }) as const,
        );
        if (!form.isConnected) return;
        setBusy(false);
        if (result.ok) onListed(result.value);
        else {
          setError(result.error);
          onFailure(result.error);
        }
      }}
    >
      <fieldset
        key={draft ? "draft" : "venue"}
        disabled={busy || error === "uncertain"}
        className={styles.listing}
        aria-label={text("gohanListPlace")}
      >
        <div className={styles.venue}>
          <label className="field">
            <span>{text("gohanVenueName")}</span>
            <input
              name="name"
              defaultValue={draft?.listing.name ?? venue.name}
              dir="auto"
              required
              maxLength={120}
            />
          </label>
          <p className={styles.address}>
            <Icon icon={mapPinIcon} aria-hidden="true" />
            <bdi>{venue.address}</bdi>
          </p>
        </div>
        <div className={styles.fields}>
          <label className="field">
            <span>{text("gohanListingGenre")}</span>
            <input
              name="genre"
              defaultValue={draft ? (draft.listing.genre ?? "") : venue.genre}
              dir="auto"
              maxLength={60}
            />
          </label>
          <label className="field">
            <span>{text("gohanListingTabelog")}</span>
            <input
              type="url"
              name="tabelogUrl"
              defaultValue={draft?.listing.tabelogUrl}
              maxLength={2000}
            />
          </label>
        </div>
        <div className={`${styles.row} ${styles.actions}`}>
          <button type="reset" className="ghost-button">
            {text("cancel")}
          </button>
          <button
            type="submit"
            className="primary-button"
            aria-description={
              user ? `${text("grantGohanConnected")} ${user.name}` : text("gohanErrorConnect")
            }
          >
            {text("gohanListPlace")}
          </button>
        </div>
      </fieldset>
      {error ? (
        <span className="field-error" role="alert">
          {failureText(error, text)}
        </span>
      ) : null}
    </form>
  );
}
