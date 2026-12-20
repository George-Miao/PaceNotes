import { Icon } from "@iconify/react";
import linkIcon from "@iconify-icons/lucide/link";
import plusIcon from "@iconify-icons/lucide/plus";
import unlinkIcon from "@iconify-icons/lucide/unlink";
import { type ReactNode, useMemo, useState, useSyncExternalStore } from "react";
import { PlaceDetails } from "~/components/places/Details";
import { GooglePlacePicker } from "~/components/places/GooglePlacePicker";
import { iconForItem } from "~/components/planner/item-icon";
import { FieldError } from "~/components/ui/FieldError";
import type { GohanState } from "~/features/gohan/context";
import { matchRestaurant } from "~/features/gohan/gohan.functions";
import { failureText } from "~/features/gohan/messages";
import type { GohanFailure, Restaurant } from "~/features/gohan/model";
import type { GooglePlaceSelection } from "~/features/google/google";
import { useTripText } from "~/features/trip/language";
import type { TripItem } from "~/features/trip/model";
import styles from "./Panel.module.css";
import type { RestaurantEditor } from "./useRestaurant";

export function Visits({
  gohan,
  restaurant,
  placeId,
  editable,
  editor,
}: {
  gohan: GohanState;
  restaurant: Restaurant;
  placeId: string | null;
  editable: boolean;
  editor: RestaurantEditor | null;
}) {
  const text = useTripText();
  const [choosing, setChoosing] = useState(false);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<GooglePlaceSelection | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [correction, setCorrection] = useState<GohanFailure | "saved" | null>(null);
  const location = useMemo(
    () => ({ latitude: restaurant.lat, longitude: restaurant.lng }),
    [restaurant.lat, restaurant.lng],
  );
  const googleId = restaurant.placeId ?? placeId;
  const candidate = googleId ? { reference: { placeId: googleId }, location } : picked;
  const selection = restaurant.placeId || confirmed ? candidate : null;
  const visitId = selection?.reference.placeId ?? placeId;
  const visits = useMemo(
    () =>
      gohan.items.filter(
        (item) =>
          (item.type === "place" || item.type === "reservation") &&
          (item.gohanUrl === restaurant.url || item.place?.placeId === visitId),
      ),
    [gohan.items, restaurant.url, visitId],
  );

  const another = visits.length > 0;
  const { pick } = gohan;
  return (
    <>
      {another ? (
        <VisitList
          gohan={gohan}
          visits={visits}
          link={selection ? restaurant.url : null}
          editable={editable}
        >
          {editable && selection && (
            <button
              type="button"
              className="text-button"
              aria-expanded={pick ? undefined : choosing}
              onClick={() => (pick ? pick(selection, restaurant.url) : setChoosing(!choosing))}
            >
              {choosing ? (
                text("cancel")
              ) : (
                <>
                  <Icon icon={plusIcon} /> {text("gohanAnotherVisit")}
                </>
              )}
            </button>
          )}
        </VisitList>
      ) : null}
      {editable && !restaurant.placeId ? (
        <div className={styles.stack}>
          {!candidate && !searching ? (
            <button type="button" className="secondary-button" onClick={() => setSearching(true)}>
              {text("gohanFindBranch")}
            </button>
          ) : null}
          {searching && !picked ? (
            <GooglePlacePicker
              autoFocus
              label={text("searchGooglePlaces")}
              bias={location}
              onSelect={setPicked}
            />
          ) : null}
          {candidate && !confirmed ? (
            <>
              <p>{text("gohanCheckBranch", { name: restaurant.name })}</p>
              <button type="button" className="secondary-button" onClick={() => setConfirmed(true)}>
                {text("gohanConfirmBranch")}
              </button>
            </>
          ) : null}
          {searching ? (
            <button
              type="button"
              className="text-button"
              disabled={editor?.busy}
              onClick={() => {
                setChoosing(false);
                setSearching(false);
                setPicked(null);
                setConfirmed(false);
                setCorrection(null);
              }}
            >
              {text(picked ? "gohanChangeBranch" : "cancel")}
            </button>
          ) : null}
        </div>
      ) : null}
      {editable && selection && (!another || choosing) ? (
        <VisitActions gohan={gohan} selection={selection} link={restaurant.url} />
      ) : null}
      {editor && confirmed && selection && !restaurant.placeId ? (
        <div className={styles.stack}>
          <button
            type="button"
            className="secondary-button"
            aria-description={`${text("grantGohanConnected")} ${editor.user.name}`}
            disabled={editor.busy || correction === "uncertain"}
            onClick={async () => {
              setCorrection(null);
              const error = await editor.save(() =>
                matchRestaurant({
                  data: {
                    id: restaurant.id,
                    placeId: selection.reference.placeId,
                    userId: editor.user.id,
                  },
                }),
              );
              setCorrection(error ?? "saved");
            }}
          >
            {text("gohanSaveBranch")}
          </button>
          {correction && correction !== "saved" ? (
            <FieldError>{failureText(correction, text)}</FieldError>
          ) : null}
        </div>
      ) : null}
      {correction === "saved" ? <p role="status">{text("gohanBranchSaved")}</p> : null}
      {picked && !restaurant.placeId ? <PlaceDetails placeId={picked.reference.placeId} /> : null}
    </>
  );
}

export function VisitList({
  gohan,
  visits,
  link,
  editable,
  children,
}: {
  gohan: GohanState;
  visits: TripItem[];
  link: string | null;
  editable: boolean;
  children?: ReactNode;
}) {
  const text = useTripText();
  return (
    <div className={styles.stack}>
      <div className={styles.sectionHeading}>
        <strong>{text("gohanVisits")}</strong>
        {children}
      </div>
      {visits.map((item) => (
        <div key={item.id} className={styles.visitRow}>
          <button type="button" className={styles.visit} onClick={() => gohan.showItem(item)}>
            <span className={styles.visitTitle}>
              {item.startTime} <Icon icon={iconForItem(item)} />
              <bdi>{item.title || text(item.type)}</bdi>
            </span>
            <span className={styles.muted}>{item.dayId ?? text("placesToVisit")}</span>
          </button>
          {item.gohanUrl && item.gohanUrl !== link ? (
            <a href={item.gohanUrl} rel="noreferrer" target="_blank">
              {new URL(item.gohanUrl).host}
            </a>
          ) : null}
          {editable && (item.gohanUrl || link) ? (
            <button
              type="button"
              className="icon-button"
              aria-label={text(item.gohanUrl ? "gohanVisitUnlink" : "gohanVisitLink")}
              onClick={() => gohan.link(item.id, item.gohanUrl ? null : link)}
            >
              <Icon icon={item.gohanUrl ? unlinkIcon : linkIcon} />
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function VisitActions({
  gohan,
  selection,
  link,
}: {
  gohan: GohanState;
  selection: GooglePlaceSelection;
  link: string;
}) {
  const text = useTripText();
  const { pick } = gohan;
  const day = useSyncExternalStore(gohan.subscribeDay, gohan.activeDay, gohan.activeDay);
  return (
    <div className={styles.row}>
      {pick ? (
        <button type="button" className="primary-button" onClick={() => pick(selection, link)}>
          {text("gohanUsePlace")}
        </button>
      ) : (
        <>
          {day ? (
            <button
              type="button"
              className="primary-button"
              onClick={() => gohan.add(selection, link, day)}
            >
              {text("gohanAddOn", { date: day })}
            </button>
          ) : null}
          <button
            type="button"
            className="secondary-button"
            onClick={() => gohan.add(selection, link, null)}
          >
            {text("gohanAddToInbox")}
          </button>
        </>
      )}
    </div>
  );
}
