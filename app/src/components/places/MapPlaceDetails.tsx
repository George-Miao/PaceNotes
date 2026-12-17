import { Tabs } from "@base-ui/react/tabs";
import { Icon } from "@iconify/react";
import xIcon from "@iconify-icons/lucide/x";
import {
  lazy,
  type ReactNode,
  type Ref,
  Suspense,
  useCallback,
  useDeferredValue,
  useRef,
  useState,
} from "react";
import type { ListingDraft } from "~/components/gohan/ListingForm";
import { SourceTabs } from "~/components/gohan/SourceTabs";
import { type GohanState, useGohan } from "~/features/gohan/context";
import { useTripText } from "~/features/trip/language";
import { PlaceDetails } from "./Details";
import styles from "./MapPlaceDetails.module.css";

export type MapEditActions = {
  placement: { itemId: string; dayNumber: number } | null;
  add: (placeId: string) => Promise<void>;
  remove: (itemId: string) => void;
};

const GohanPanel = lazy(() => import("~/components/gohan/Panel"));

type MapPlaceDetailsProps = {
  ref: Ref<HTMLElement>;
  placeId: string | null;
  countryHint: string | null;
  editActions: MapEditActions | null;
  autoFocus: boolean;
  onClose: () => void;
};

export function MapPlaceDetails(props: MapPlaceDetailsProps) {
  const gohan = useGohan();
  const key = props.placeId ?? gohan?.selected?.url;
  // An entry click opens two panels. Paint the editor before mounting provider
  // tabs, but keep direct marker clicks and their focus handling synchronous.
  const deferredKey = useDeferredValue(key);
  if (!key || (!props.autoFocus && deferredKey !== key)) return null;
  return <PlaceDialog key={key} gohan={gohan} {...props} />;
}

function PlaceDialog({ gohan, ...props }: MapPlaceDetailsProps & { gohan: GohanState | null }) {
  const { placeId, autoFocus, editActions } = props;
  const googleId = placeId ?? gohan?.selected?.placeId;
  const google = googleId ? <PlaceDetails key={googleId} placeId={googleId} /> : null;
  const onClose = () => {
    if (!placeId) gohan?.close();
    props.onClose();
  };
  const text = useTripText();
  const [adding, setAdding] = useState(false);
  // A connection change replaces the account-scoped panel, not the place being edited.
  const [draft, setDraft] = useState<ListingDraft | null>(null);
  const closeRef = useCallback(
    (button: HTMLButtonElement | null) => {
      if (!autoFocus || !button) return;
      const previous = document.activeElement;
      button.focus({ preventScroll: true });
      return () => {
        if (previous instanceof HTMLElement && previous.isConnected) {
          previous.focus({ preventScroll: true });
        }
      };
    },
    [autoFocus],
  );

  const actions = (
    <div className={styles.actions}>
      {placeId && editActions?.placement ? (
        <button
          type="button"
          className={`danger-button ${styles.add}`}
          onClick={() => editActions.placement && editActions.remove(editActions.placement.itemId)}
        >
          {text("removeFromDay", { day: editActions.placement.dayNumber })}
        </button>
      ) : placeId && editActions ? (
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
  );

  const sources = (panel: ReactNode, matched: boolean) => (
    <PlaceSources
      google={google}
      gohan={panel}
      matched={matched}
      resumeDraft={!!draft}
      actions={actions}
    />
  );
  const pending = (
    <header className={styles.header}>
      <span className="spinner" role="status" aria-label={text("loadingPlaceDetails")} />
      {actions}
    </header>
  );

  return (
    <section
      ref={props.ref}
      className={styles.panel}
      data-gohan-panel={placeId ? undefined : gohan?.pick ? "search" : "map"}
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
      {gohan?.loading ? (
        pending
      ) : gohan ? (
        <Suspense fallback={pending}>
          <GohanPanel
            key={gohan.generation}
            gohan={gohan}
            placeId={placeId}
            countryHint={props.countryHint}
            editable={gohan.editable && editActions !== null}
            draft={draft}
            onDraft={setDraft}
          >
            {sources}
          </GohanPanel>
        </Suspense>
      ) : (
        sources(null, false)
      )}
    </section>
  );
}

function PlaceSources({
  google,
  gohan,
  matched,
  resumeDraft,
  actions,
}: {
  google: ReactNode;
  gohan: ReactNode;
  matched: boolean;
  resumeDraft: boolean;
  actions: ReactNode;
}) {
  const text = useTripText();
  const googleRef = useRef<HTMLButtonElement>(null);
  // Mount the second provider on the first switch, then keep both drafts and scroll positions.
  const [source, setSource] = useState<"google" | "gohan" | null>(null);
  return (
    <Tabs.Root
      className={styles.sources}
      value={source ?? (matched || (resumeDraft && gohan) ? "gohan" : "google")}
      onValueChange={setSource}
    >
      <header className={styles.header}>
        <SourceTabs
          label={text("placeDetails")}
          sources={{ google: !!google, gohan: !!gohan, googleRef }}
        />
        {actions}
      </header>
      {google && (
        <Tabs.Panel className={styles.content} value="google" keepMounted={source !== null}>
          {google}
        </Tabs.Panel>
      )}
      {gohan && (
        <Tabs.Panel
          className={styles.content}
          value="gohan"
          data-unmatched={matched ? undefined : ""}
          keepMounted={source !== null}
          onReset={() => {
            setSource("google");
            googleRef.current?.focus({ preventScroll: true });
          }}
        >
          {gohan}
        </Tabs.Panel>
      )}
    </Tabs.Root>
  );
}
