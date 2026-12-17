import { Icon } from "@iconify/react";
import externalLinkIcon from "@iconify-icons/lucide/external-link";
import heartIcon from "@iconify-icons/lucide/heart";
import { type ReactNode, useState } from "react";
import { type GohanState, restaurantForItem } from "~/features/gohan/context";
import { setWanted } from "~/features/gohan/gohan.functions";
import { failureText } from "~/features/gohan/messages";
import type { GohanFailure, Restaurant, RestaurantDetail } from "~/features/gohan/model";
import { useTripText, useUiLanguage } from "~/features/trip/language";
import { type ListingDraft, ListingForm } from "./ListingForm";
import styles from "./Panel.module.css";
import { Reviews } from "./Reviews";
import { type RestaurantEditor, useRestaurant } from "./useRestaurant";
import { VerdictBadge } from "./Verdict";
import { VisitList, Visits } from "./Visits";

function match(gohan: GohanState, placeId: string | null) {
  if (!placeId) return gohan.selected;
  const exact = gohan.byPlace.get(placeId);
  if (exact) return exact;
  // A trip can have a confirmed branch even when nobody has edited the Gohan listing.
  for (const item of gohan.items) {
    if (!item.gohanUrl || item.place?.placeId !== placeId) continue;
    const linked = restaurantForItem(gohan, item);
    if (linked && !linked.placeId) return linked;
  }
  return null;
}

export default function Panel({
  gohan,
  placeId,
  countryHint,
  editable,
  draft,
  onDraft,
  children: render,
}: {
  gohan: GohanState;
  placeId: string | null;
  countryHint: string | null;
  editable: boolean;
  draft: ListingDraft | null;
  onDraft: (draft: ListingDraft | null) => void;
  children: (panel: ReactNode, matched: boolean) => ReactNode;
}) {
  const text = useTripText();
  const [listing, setListing] = useState<{ restaurant: RestaurantDetail; created: boolean } | null>(
    null,
  );
  const { catalog, error } = gohan;
  const restaurant = catalog && match(gohan, placeId);
  const user = catalog?.user ?? null;
  const canList =
    editable && placeId && (user || gohan.connectable) && (!error || error === "connect");
  const saved =
    !restaurant && placeId
      ? gohan.items.filter((item) => item.gohanUrl && item.place?.placeId === placeId)
      : [];
  if (!restaurant && !error && !canList && !saved.length) return render(null, false);

  const panel = (
    <section className={styles.panel} aria-label={text("grantGohan")}>
      {error && !(canList && error === "connect") ? (
        <div className={styles.row}>
          <span role="alert" className="field-error">
            {failureText(error, text)}
          </span>
          <button type="button" className="text-button" onClick={gohan.refresh}>
            {text("retry")}
          </button>
        </div>
      ) : null}
      {saved.length ? (
        <VisitList gohan={gohan} visits={saved} link={null} editable={editable} />
      ) : null}
      {listing ? (
        <div className={styles.row} role="status">
          {text(listing.created ? "gohanListingCreated" : "gohanListingExists")}
          {listing.restaurant.placeId !== placeId ? (
            <button
              type="button"
              className="text-button"
              onClick={() => gohan.open(listing.restaurant)}
            >
              {listing.restaurant.name}
            </button>
          ) : null}
        </div>
      ) : null}
      {restaurant ? (
        <RestaurantView
          key={restaurant.id}
          gohan={gohan}
          summary={restaurant}
          initial={listing?.restaurant.id === restaurant.id ? listing.restaurant : null}
          placeId={placeId}
          editable={editable}
        />
      ) : canList && !listing ? (
        <ListingForm
          placeId={placeId}
          countryHint={countryHint}
          user={user}
          draft={draft}
          onDraft={onDraft}
          onFailure={gohan.fail}
          onListed={(result) => {
            onDraft(null);
            setListing(result);
            gohan.update(result.restaurant);
          }}
        />
      ) : null}
    </section>
  );
  return render(panel, !!restaurant);
}

function RestaurantView({
  gohan,
  summary,
  initial,
  placeId,
  editable,
}: {
  gohan: GohanState;
  summary: Restaurant;
  initial: RestaurantDetail | null;
  placeId: string | null;
  editable: boolean;
}) {
  const text = useTripText();
  const { detail, error, retry, busy, save } = useRestaurant(gohan, summary.id, initial);
  const restaurant = detail ?? summary;
  const user = gohan.catalog?.user;
  const editor = editable && user && detail ? { user, busy, save } : null;
  const address =
    restaurant.address || [restaurant.area, restaurant.prefecture].filter(Boolean).join(", ");

  return (
    <>
      <header className={styles.summary}>
        <div className={styles.heading}>
          <h3 dir="auto">{restaurant.name}</h3>
          <VerdictBadge verdict={restaurant.verdict} />
        </div>
        {editor && <Wishlist restaurant={restaurant} editor={editor} />}
        <a
          className="icon-button"
          href={restaurant.url}
          target="_blank"
          rel="noreferrer"
          aria-label={text("gohanBrowseOpen")}
        >
          <Icon icon={externalLinkIcon} />
        </a>
        <div className={styles.metadata}>
          {restaurant.genre && <span dir="auto">{restaurant.genre}</span>}
          <Rating
            source="google"
            score={restaurant.googleRating}
            count={restaurant.googleReviewCount}
          />
          <Rating
            source="tabelog"
            score={restaurant.tabelogRating}
            count={restaurant.tabelogReviewCount}
            href={restaurant.tabelogUrl}
          />
        </div>
        {address && (
          <p dir="auto" className={styles.muted}>
            {address}
          </p>
        )}
      </header>
      <Visits
        gohan={gohan}
        restaurant={restaurant}
        placeId={placeId}
        editable={editable}
        editor={detail?.canEdit ? editor : null}
      />
      {detail ? (
        <Reviews restaurant={detail} />
      ) : error ? (
        <div className={styles.row}>
          <span className="field-error" role="alert">
            {failureText(error, text)}
          </span>
          <button type="button" className="text-button" onClick={retry}>
            {text("retry")}
          </button>
        </div>
      ) : (
        <p className={styles.muted} role="status">
          {text("loadingPlaceDetails")}
        </p>
      )}
    </>
  );
}

function Rating({
  source,
  score,
  count,
  href,
}: {
  source: "google" | "tabelog";
  score: number | null;
  count: number | null;
  href?: string | null;
}) {
  const text = useTripText();
  const language = useUiLanguage();
  if (score === null && count === null && !href) return null;
  const reviews = count?.toLocaleString(language);
  const content = (
    <>
      <img
        src={`/${source}.png`}
        width="16"
        height="16"
        alt={text(source === "google" ? "googlePlaces" : "tabelog")}
      />
      {score !== null && <strong>{score.toLocaleString(language)}</strong>}
      {reviews !== undefined && (
        <span>
          <span aria-hidden="true">({reviews})</span>
          <span className="sr-only">{text("sourceReviewCount", { count: reviews })}</span>
        </span>
      )}
    </>
  );
  return href ? (
    <a className={styles.rating} href={href} target="_blank" rel="noreferrer">
      {content}
    </a>
  ) : (
    <span className={styles.rating}>{content}</span>
  );
}

function Wishlist({ restaurant, editor }: { restaurant: Restaurant; editor: RestaurantEditor }) {
  const text = useTripText();
  const [error, setError] = useState<GohanFailure | null>(null);
  const { id, wanted } = restaurant;
  return (
    <>
      <button
        type="button"
        className={`icon-button ${styles.wishlist}`}
        aria-label={text(wanted ? "gohanUnwish" : "gohanWish")}
        aria-description={`${text("grantGohanConnected")} ${editor.user.name}`}
        aria-pressed={wanted}
        disabled={editor.busy || error === "uncertain"}
        onClick={async () => {
          setError(null);
          setError(
            await editor.save(() =>
              setWanted({ data: { id, wanted: !wanted, userId: editor.user.id } }),
            ),
          );
        }}
      >
        <Icon icon={heartIcon} />
      </button>
      {error ? (
        <span className="field-error" role="alert">
          {failureText(error, text)}
        </span>
      ) : null}
    </>
  );
}
