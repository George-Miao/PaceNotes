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
import { PanelSkeleton } from "~/components/gohan/Loading";
import { SourceTabs } from "~/components/gohan/SourceTabs";
import { type GohanState, gohanDetails, useGohan } from "~/features/gohan/context";
import { useTripText } from "~/features/trip/language";
import { PlaceDetails } from "./Details";
import { DrawerGrip } from "./DrawerGrip";
import styles from "./MapPlaceDetails.module.css";

export type MapEditActions = {
  placement: { itemId: string; dayNumber: number } | null;
  add: (placeId: string) => Promise<void>;
  remove: (itemId: string) => void;
};

const GohanPanel = lazy(() => import("~/components/gohan/Panel"));
const DetailsDrawer = lazy(() => import("./DetailsDrawer"));

export type DrawerEditor = {
  key: string;
  render: (closing: boolean) => ReactNode;
};

type MapPlaceDetailsProps = {
  ref: Ref<HTMLDivElement>;
  stacked: boolean;
  editor: DrawerEditor | null;
  placeId: string | null;
  countryHint: string | null;
  editActions: MapEditActions | null;
  autoFocus: boolean;
  onClose: () => void;
};

export function MapPlaceDetails(props: MapPlaceDetailsProps) {
  const gohan = useGohan();
  const key = props.editor?.key ?? props.placeId ?? gohan?.selected?.url;
  // On desktop, paint the inline editor before mounting its companion details.
  const deferredKey = useDeferredValue(key);
  if (!key || (!props.autoFocus && deferredKey !== key)) return null;
  return <PlaceDialog key={key} gohan={gohan} {...props} />;
}

function PlaceDialog({ gohan, ...props }: MapPlaceDetailsProps & { gohan: GohanState | null }) {
  const { placeId, autoFocus, editor, stacked } = props;
  const editActions = editor ? null : props.editActions;
  const googleId = placeId ?? (editor ? null : gohan?.selected?.placeId);
  const editable = !!gohan?.editable && props.editActions !== null;
  const provider = placeId || !editor ? gohan : null;
  const details = provider && !provider.loading ? gohanDetails(provider, placeId, editable) : null;
  const google = googleId ? <PlaceDetails key={googleId} placeId={googleId} /> : null;
  const onClose = () => {
    if (!placeId) gohan?.close();
    props.onClose();
  };
  const text = useTripText();
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState(true);
  const gohanPanel = placeId || editor ? undefined : gohan?.pick ? "search" : "map";
  const drawerClose = useRef<HTMLButtonElement>(null);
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
        ref={stacked ? drawerClose : closeRef}
        type="button"
        className="icon-button"
        aria-label={text(editor ? "closeEditor" : "closePlaceDetails")}
        onClick={stacked ? () => setOpen(false) : onClose}
      >
        <Icon icon={xIcon} />
      </button>
    </div>
  );

  const compact = provider?.loading ? !!draft : !details?.restaurant;
  const content = (
    <PlaceSources
      google={google}
      gohan={
        provider?.loading ? (
          <PanelSkeleton listing={compact} />
        ) : provider && details ? (
          <Suspense fallback={<PanelSkeleton listing={compact && details.canList} />}>
            <GohanPanel
              key={`${provider.generation}:${placeId}`}
              gohan={provider}
              details={details}
              placeId={placeId}
              countryHint={props.countryHint}
              editable={editable}
              draft={draft}
              onDraft={setDraft}
            />
          </Suspense>
        ) : null
      }
      compact={compact}
      preferGohan={!!provider?.loading || !!details?.restaurant || !!draft}
      editor={editor?.render(!open)}
      dismissDrawer={stacked ? () => setOpen(false) : null}
      actions={actions}
    />
  );
  const label = text(editor && !google ? "edit" : "placeDetails");
  if (stacked) {
    return (
      <Suspense fallback={null}>
        <DetailsDrawer
          ref={props.ref}
          label={label}
          open={open}
          setOpen={setOpen}
          onClose={onClose}
          initialFocus={drawerClose}
          gohanPanel={gohanPanel}
        >
          {content}
        </DetailsDrawer>
      </Suspense>
    );
  }
  return (
    <div
      ref={props.ref}
      className={styles.panel}
      data-gohan-panel={gohanPanel}
      role="dialog"
      aria-label={label}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
    >
      {content}
    </div>
  );
}

function PlaceSources({
  google,
  gohan,
  compact,
  preferGohan,
  editor,
  dismissDrawer,
  actions,
}: {
  google: ReactNode;
  gohan: ReactNode;
  compact: boolean;
  preferGohan: boolean;
  editor: ReactNode;
  dismissDrawer: (() => void) | null;
  actions: ReactNode;
}) {
  const text = useTripText();
  const googleRef = useRef<HTMLButtonElement>(null);
  // Do not request provider details just to edit an entry. Once visited, keep
  // each panel mounted so switching tabs preserves drafts and scroll positions.
  const [source, setSource] = useState<"google" | "gohan" | "edit" | null>(null);
  const initial = editor ? "edit" : gohan && (preferGohan || !google) ? "gohan" : "google";
  const active =
    (source === "gohan" && !gohan) || (source === "google" && !google)
      ? initial
      : (source ?? initial);
  const [visited, setVisited] = useState({ google: false, gohan: false });
  const select = (next: "google" | "gohan" | "edit") => {
    if (active !== "edit" && !visited[active]) setVisited({ ...visited, [active]: true });
    setSource(next);
  };
  return (
    <Tabs.Root className={styles.sources} value={active} onValueChange={select}>
      <header className={styles.header}>
        <SourceTabs
          label={text("placeDetails")}
          sources={{ google: !!google, gohan: !!gohan, edit: !!editor, googleRef }}
        />
        {dismissDrawer && (active === "edit" || (active === "gohan" && compact)) && (
          <DrawerGrip dismiss={dismissDrawer} />
        )}
        {actions}
      </header>
      {google && (
        <Tabs.Panel className={styles.content} value="google" keepMounted={visited.google}>
          {google}
        </Tabs.Panel>
      )}
      {gohan && (
        <Tabs.Panel
          className={styles.content}
          value="gohan"
          data-unmatched={compact ? "" : undefined}
          keepMounted={visited.gohan}
          onReset={() => {
            select("google");
            googleRef.current?.focus({ preventScroll: true });
          }}
        >
          {gohan}
        </Tabs.Panel>
      )}
      {editor && (
        <Tabs.Panel
          className={styles.content}
          value="edit"
          keepMounted
          data-base-ui-swipe-ignore=""
        >
          <div className="item-editor">{editor}</div>
        </Tabs.Panel>
      )}
    </Tabs.Root>
  );
}
