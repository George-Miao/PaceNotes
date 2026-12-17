import { Popover } from "@base-ui/react/popover";
import { Icon } from "@iconify/react";
import refreshIcon from "@iconify-icons/lucide/refresh-cw";
import slidersIcon from "@iconify-icons/lucide/sliders-horizontal";
import errorIcon from "@iconify-icons/lucide/triangle-alert";
import closeIcon from "@iconify-icons/lucide/x";
import { failureText } from "~/features/gohan/messages";
import { useTripText } from "~/features/trip/language";
import { Filters } from "./Filters";
import type { LayerState } from "./Layer";
import styles from "./Layer.module.css";
import { useRestaurantMarkers } from "./useRestaurantMarkers";

export default function LayerTools({ runtime, gohan, pins, filters, setFilters }: LayerState) {
  const text = useTripText();
  const { loading, error, refresh, catalog, connectable } = gohan;
  const count = useRestaurantMarkers(runtime, pins, gohan.open);
  const message = error ? failureText(error, text) : null;
  const status = loading
    ? text("gohanBrowseLoading")
    : (message ?? (count ? text("gohanLayerCount", { count }) : text("gohanLayerEmpty")));
  const refreshLabel = error ? text("retry") : text("gohanBrowseRefresh");

  return (
    <Popover.Root>
      <Popover.Trigger
        className={`secondary-button ${styles.filter}`}
        aria-label={text("gohanLayerFilters")}
        aria-description={status}
        title={`${text("gohanLayerFilters")} · ${status}`}
      >
        {loading ? (
          <span className="spinner" />
        ) : error ? (
          <Icon icon={errorIcon} className={styles.error} />
        ) : (
          <>
            <Icon icon={slidersIcon} />
            {count}
          </>
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          className={styles.positioner}
          align="end"
          sideOffset={8}
          collisionPadding={8}
        >
          <Popover.Popup className={styles.panel}>
            <header className={styles.header}>
              <Popover.Title className={styles.heading}>{text("gohanLayerFilters")}</Popover.Title>
              <button
                type="button"
                className="icon-button"
                aria-label={refreshLabel}
                disabled={loading}
                onClick={refresh}
              >
                <Icon icon={refreshIcon} />
              </button>
              <Popover.Close className="icon-button" aria-label={text("closeDialog")}>
                <Icon icon={closeIcon} />
              </Popover.Close>
            </header>
            {catalog ? <Filters filters={filters} onChange={setFilters} /> : null}
            <span role="status" className={message ? styles.error : styles.status}>
              {status}
            </span>
            {connectable && !catalog?.user ? (
              <a href="/auth/gohan" target="_blank" rel="noreferrer">
                {text("gohanBrowseConnect")}
              </a>
            ) : null}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
