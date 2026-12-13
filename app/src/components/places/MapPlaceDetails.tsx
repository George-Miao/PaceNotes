import { Icon } from "@iconify/react";
import xIcon from "@iconify-icons/lucide/x";
import { useEffect, useRef, useState } from "react";
import { useTripText } from "~/features/trip/language";
import styles from "./MapPlaceDetails.module.css";
import { PlaceDetails } from "./PlaceDetails";

export type MapEditActions = {
  placement: { itemId: string; dayNumber: number } | null;
  add: (placeId: string) => Promise<void>;
  remove: (itemId: string) => void;
};

export function MapPlaceDetails({
  placeId,
  autoFocus,
  editActions,
  onClose,
}: {
  placeId: string;
  editActions: MapEditActions | null;
  autoFocus: boolean;
  onClose: () => void;
}) {
  const text = useTripText();
  const closeRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (!autoFocus) return;
    const previous = document.activeElement;
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [autoFocus]);

  useEffect(() => {
    if (placeId && contentRef.current) contentRef.current.scrollTop = 0;
  }, [placeId]);

  return (
    <section
      className={styles.panel}
      role="dialog"
      aria-label={text("placeDetails")}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <header className={styles.header}>
        <h2>{text("placeDetails")}</h2>
        <div className={styles.actions}>
          {editActions?.placement ? (
            <button
              type="button"
              className={`danger-button ${styles.add}`}
              onClick={() =>
                editActions.placement && editActions.remove(editActions.placement.itemId)
              }
            >
              {text("removeFromDay", { day: editActions.placement.dayNumber })}
            </button>
          ) : editActions ? (
            <button
              type="button"
              className={`primary-button ${styles.add}`}
              disabled={adding}
              aria-busy={adding}
              onClick={async () => {
                if (adding) return;
                setAdding(true);
                try {
                  await editActions.add(placeId);
                } finally {
                  setAdding(false);
                }
              }}
            >
              {text("addToTrip")}
            </button>
          ) : null}
          <button
            ref={closeRef}
            type="button"
            className="icon-button"
            aria-label={text("closePlaceDetails")}
            onClick={onClose}
          >
            <Icon icon={xIcon} />
          </button>
        </div>
      </header>
      <div ref={contentRef} className={styles.content}>
        <PlaceDetails key={placeId} placeId={placeId} />
      </div>
    </section>
  );
}
