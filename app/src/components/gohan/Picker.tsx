import { Tabs } from "@base-ui/react/tabs";
import { Icon } from "@iconify/react";
import refreshIcon from "@iconify-icons/lucide/refresh-cw";
import searchIcon from "@iconify-icons/lucide/search";
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Skeleton } from "~/components/ui/Skeleton";
import { type GohanState, restaurantForItem } from "~/features/gohan/context";
import { failureText } from "~/features/gohan/messages";
import { filterRestaurants, type RestaurantFilter } from "~/features/gohan/model";
import type { GooglePlaceSelection } from "~/features/google/google";
import { useTripText } from "~/features/trip/language";
import { Filters } from "./Filters";
import styles from "./Picker.module.css";
import { SourceTabs } from "./SourceTabs";
import { VerdictBadge } from "./Verdict";

const pageSize = 30;

export default function Picker({
  gohan,
  selected,
  children,
  onPick,
  onReset,
}: {
  gohan: GohanState;
  selected: { place: GooglePlaceSelection; link: string | undefined } | null;
  children: ReactNode;
  onPick: NonNullable<GohanState["pick"]>;
  onReset: () => void;
}) {
  const text = useTripText();
  const match =
    selected &&
    restaurantForItem(gohan, {
      place: selected.place.reference,
      gohanUrl: selected.link ?? null,
    });
  return (
    <Tabs.Root className={styles.picker} defaultValue="google" onValueChange={onReset}>
      <SourceTabs label={text("choosePlace")} />
      <Tabs.Panel value="google">
        {children}
        {match && (
          <div className={styles.match}>
            <strong>{match.name}</strong>
            <VerdictBadge verdict={match.verdict} />
          </div>
        )}
      </Tabs.Panel>
      <Tabs.Panel value="gohan">
        {match && selected?.link ? (
          <div className={styles.match}>
            <strong>{match.name}</strong>
            <VerdictBadge verdict={match.verdict} />
            <button type="button" className="text-button" onClick={onReset}>
              {text("changeField", { field: text("place") })}
            </button>
          </div>
        ) : (
          <Restaurants key={gohan.catalog?.user?.id} gohan={gohan} onPick={onPick} />
        )}
      </Tabs.Panel>
    </Tabs.Root>
  );
}

function Restaurants({
  gohan,
  onPick,
}: {
  gohan: GohanState;
  onPick: NonNullable<GohanState["pick"]>;
}) {
  const { catalog, loading, error, refresh, connectable } = gohan;
  const text = useTripText();
  const [filters, setFilters] = useState<RestaurantFilter>({});
  const [limit, setLimit] = useState(pageSize);
  const results = useMemo(
    () => catalog && filterRestaurants(catalog.places, filters),
    [catalog, filters],
  );
  // The details panel can stay open while collaborators change the surrounding schedule.
  const pick = useRef(onPick);
  useLayoutEffect(() => {
    pick.current = onPick;
  }, [onPick]);

  return (
    <div className={styles.browse} data-gohan-browse="">
      <div className={styles.actions}>
        {!loading && !catalog?.user && connectable && (
          <a href="/auth/gohan" target="_blank" rel="noreferrer">
            {text("gohanBrowseConnect")}
          </a>
        )}
        <button
          type="button"
          className="icon-button"
          aria-label={text("gohanBrowseRefresh")}
          aria-busy={loading}
          title={text("gohanBrowseRefresh")}
          disabled={loading}
          onClick={refresh}
        >
          <Icon icon={refreshIcon} />
        </button>
      </div>
      {error && (
        <p className="field-error" role="alert">
          {failureText(error, text)}
        </p>
      )}
      {loading && !results && (
        <div className={styles.browse} role="status" aria-label={text("gohanBrowseLoading")}>
          <Skeleton className={styles.query} />
          <div className={styles.results}>
            {[0, 1, 2].map((row) => (
              <div key={row} className={styles.placeholder}>
                <Skeleton className={styles.name} />
                <Skeleton className={styles.meta} />
              </div>
            ))}
          </div>
        </div>
      )}
      {results && (
        <>
          <Filters
            filters={filters}
            onChange={(next) => {
              setFilters(next);
              setLimit(pageSize);
            }}
          />
          {results.length ? (
            <div className={styles.results} inert={loading}>
              {(results.length > limit ? results.slice(0, limit) : results).map((restaurant) => (
                <button
                  type="button"
                  key={restaurant.id}
                  aria-haspopup="dialog"
                  onClick={() => gohan.open(restaurant, (place, url) => pick.current(place, url))}
                >
                  <span>
                    <strong>{restaurant.name}</strong>
                    <VerdictBadge verdict={restaurant.verdict} />
                    <small>
                      {[
                        restaurant.genre,
                        restaurant.area ?? restaurant.address ?? restaurant.prefecture,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  </span>
                </button>
              ))}
              {results.length > limit && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setLimit(limit + pageSize)}
                >
                  {text("gohanBrowseMore")}
                </button>
              )}
            </div>
          ) : (
            <div className={styles.empty} role="status">
              <Icon icon={searchIcon} aria-hidden="true" />
              {text("gohanBrowseEmpty")}
            </div>
          )}
        </>
      )}
    </div>
  );
}
