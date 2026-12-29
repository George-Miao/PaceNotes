import { Icon } from "@iconify/react";
import calendarIcon from "@iconify-icons/lucide/calendar";
import cloudCheckIcon from "@iconify-icons/lucide/cloud-check";
import cloudOffIcon from "@iconify-icons/lucide/cloud-off";
import cloudSyncIcon from "@iconify-icons/lucide/cloud-sync";
import coinsIcon from "@iconify-icons/lucide/coins";
import eyeIcon from "@iconify-icons/lucide/eye";
import branchIcon from "@iconify-icons/lucide/git-fork";
import listIcon from "@iconify-icons/lucide/list";
import mapIcon from "@iconify-icons/lucide/map";
import redoIcon from "@iconify-icons/lucide/redo-2";
import retryIcon from "@iconify-icons/lucide/refresh-cw";
import settingsIcon from "@iconify-icons/lucide/settings-2";
import shareIcon from "@iconify-icons/lucide/share-2";
import undoIcon from "@iconify-icons/lucide/undo-2";
import { lazy, Suspense, useRef, useState } from "react";
import { VisitorSettings } from "~/components/gohan/LayerSetting";
import { Brand } from "~/components/ui/Brand";
import { WebAccountLinks } from "~/components/ui/WebAccountLinks";
import { setTripField } from "~/features/collaboration/document";
import { DateTabs } from "./DateTabs";
import { TitleField } from "./TitleField";
import type { PlanAlternatives } from "./usePlannerAlternatives";
import type { PlannerPlan } from "./usePlannerData";
import type { PlannerSession } from "./usePlannerSession";
import type { TripmateControls } from "./usePlannerTripmates";
import type { PlannerNavigation, PlannerView } from "./usePlannerView";
import { copyOrShare, type TripDialogControls } from "./useTripDialogs";

const PlannerHeaderActions = lazy(() => import("./HeaderActions"));
const ChoiceNotice = lazy(() =>
  import("~/components/alternatives/Controls").then(({ ChoiceNotice }) => ({
    default: ChoiceNotice,
  })),
);

function measureActions(actions: HTMLDivElement) {
  const header = actions.parentElement;
  const observer = new ResizeObserver(([entry]) => {
    if (entry) header?.style.setProperty("--actions-width", `${entry.contentRect.width}px`);
  });
  observer.observe(actions);
  return () => observer.disconnect();
}

const contentTabs = [
  ["itinerary", listIcon],
  ["calendar", calendarIcon],
  ["expenses", coinsIcon],
] as const;

type HeaderEditing = {
  session: PlannerSession;
  tripmates: TripmateControls;
  dialogs: TripDialogControls;
};

export function PlannerHeader({
  trip,
  title,
  navigation,
  display,
  editing,
  alternatives,
  hasMap = true,
}: {
  trip: PlannerPlan;
  hasMap?: boolean;
  title: string;
  navigation: PlannerNavigation;
  display: PlannerView["display"];
  editing: HeaderEditing | null;
  alternatives: PlanAlternatives;
}) {
  const { text, snapshot, choices, offline } = trip;
  const { plannerContent, changePlannerContent } = navigation;
  const { view, setView, stacked } = display;
  const availableTabs = editing || offline ? contentTabs : contentTabs.slice(0, 2);
  const session = editing?.session;
  const editable = session && !session.trip.paused;
  const openAlternatives = () => alternatives.actions.open({ kind: "list" });

  const tabs = (
    <div className="planner-tabs" key="tabs">
      <div className="planner-view-tools">
        <fieldset
          className="content-tabs"
          aria-label={availableTabs.map(([content]) => text(content)).join(" / ")}
        >
          <legend className="sr-only">{text("plannerView")}</legend>
          {availableTabs.map(([content, icon]) => (
            <button
              key={content}
              type="button"
              aria-label={text(content)}
              title={text(content)}
              aria-pressed={view !== "map" && plannerContent === content}
              onClick={() => {
                if (hasMap || content !== plannerContent) changePlannerContent(content);
              }}
            >
              <Icon icon={icon} />
            </button>
          ))}
        </fieldset>
        {hasMap && (
          <>
            <span className="planner-view-separator" aria-hidden="true" />
            <fieldset className="view-tabs">
              <legend className="sr-only">{text("plannerView")}</legend>
              <button
                type="button"
                aria-label={text("map")}
                title={text("map")}
                aria-pressed={view !== "list"}
                disabled={view === "map"}
                onClick={() => setView((current) => (current === "split" ? "list" : "split"))}
              >
                <Icon icon={mapIcon} />
              </button>
            </fieldset>
          </>
        )}
      </div>
      <DateTabs navigation={navigation} trip={trip} />
    </div>
  );
  const actions = (
    <div className="planner-header-actions" ref={measureActions} key="actions">
      {(editing || offline) && (
        <ConnectionStatus
          text={text}
          syncState={session?.history.syncState ?? "offline"}
          tripmates={editing?.tripmates}
        />
      )}
      {editing && editable ? (
        <EditorActions {...editing} openAlternatives={openAlternatives} />
      ) : choices.length ? (
        <button
          type="button"
          className="icon-button"
          aria-label={text("alternatives")}
          title={text("alternatives")}
          aria-haspopup="dialog"
          onClick={openAlternatives}
        >
          <Icon icon={branchIcon} aria-hidden="true" />
        </button>
      ) : null}
      {offline ? (
        <button
          type="button"
          className="icon-button"
          aria-label={text("retry")}
          title={text("retry")}
          onClick={() => location.reload()}
        >
          <Icon icon={retryIcon} />
        </button>
      ) : (
        <>
          {!editing && <VisitorSettings />}
          {session?.settings.signedIn && (
            <WebAccountLinks access="signed-in" returnTo={`/trips/${snapshot.id}`} />
          )}
          <button
            type="button"
            className="icon-button planner-share-button"
            aria-label={text("share")}
            disabled={session?.trip.paused}
            onClick={editing ? editing.dialogs.share : () => copyOrShare(title)}
          >
            <Icon icon={shareIcon} />
          </button>
          {!editing && <WebAccountLinks access="anonymous" returnTo={`/trips/${snapshot.id}`} />}
        </>
      )}
    </div>
  );

  return (
    <header className="planner-header" data-read-only={!editable || undefined}>
      <div className="planner-header-title">
        <Brand compact />
        {editable ? (
          <EditableTitle session={session} />
        ) : (
          <>
            <h1 title={title}>{title}</h1>
            <span className="planner-read-only" title={text("webReadOnly")}>
              <Icon icon={eyeIcon} aria-hidden="true" />
              <span>{text("webReadOnly")}</span>
            </span>
          </>
        )}
      </div>
      {stacked ? actions : tabs}
      {stacked ? tabs : actions}
      {alternatives.showSelected ? (
        <Suspense fallback={null}>
          <ChoiceNotice show={alternatives.showSelected} />
        </Suspense>
      ) : null}
    </header>
  );
}

function ConnectionStatus({
  text,
  syncState,
  tripmates,
}: {
  text: PlannerPlan["text"];
  syncState: PlannerSession["history"]["syncState"];
  tripmates: TripmateControls | undefined;
}) {
  const status = text(syncState === "synced" ? "connected" : syncState);
  const icon = { synced: cloudCheckIcon, connecting: cloudSyncIcon, offline: cloudOffIcon };
  const count = tripmates ? tripmates.others.length + (tripmates.current ? 1 : 0) : 0;
  return (
    <span className={`sync-state state-${syncState}`} role="status" title={status}>
      <Icon icon={icon[syncState]} aria-hidden="true" />
      <span className="sr-only">
        {status} ·{" "}
        {syncState === "synced" ? text("tripmatesOnline", { count }) : text("webReadOnly")}
      </span>
    </span>
  );
}

function EditorActions({
  session,
  tripmates,
  dialogs,
  openAlternatives,
}: HeaderEditing & { openAlternatives: () => void }) {
  const { text } = session.trip;
  const { undo, redo, canUndo, canRedo } = session.history;
  const { current, others } = tripmates;
  const identityLabel = current ? `${text("tripmates")}: ${current.name}` : text("tripmateGuest");
  return (
    <>
      <div className="presence-stack">
        <button
          type="button"
          className={current ? undefined : "guest-presence"}
          style={current ? ({ "--person-color": current.color } as React.CSSProperties) : undefined}
          aria-label={identityLabel}
          title={identityLabel}
          aria-haspopup="dialog"
          disabled={!tripmates.ready}
          onClick={tripmates.open}
        >
          {current ? initials(current.name) : identityLabel}
        </button>
        {others.slice(0, current ? 3 : 4).map((person) => (
          <span
            key={person.id}
            style={{ "--person-color": person.color } as React.CSSProperties}
            title={person.name}
          >
            {initials(person.name)}
          </span>
        ))}
      </div>
      <Suspense fallback={null}>
        <PlannerHeaderActions
          moreLabel={text("moreActions")}
          actions={[
            {
              label: text("undo"),
              icon: undoIcon,
              shortcuts: "Control+Z Meta+Z",
              disabled: !canUndo,
              onClick: undo,
            },
            {
              label: text("redo"),
              icon: redoIcon,
              shortcuts: "Control+Y Control+Shift+Z Meta+Shift+Z",
              disabled: !canRedo,
              onClick: redo,
            },
            {
              label: text("alternatives"),
              icon: branchIcon,
              separator: true,
              onClick: openAlternatives,
            },
            {
              label: text("tripSettings"),
              icon: settingsIcon,
              onClick: dialogs.openSettings,
            },
          ]}
        />
      </Suspense>
    </>
  );
}

function EditableTitle({ session }: { session: PlannerSession }) {
  const { document, text, pausedRef } = session.trip;
  const { title } = session.settings;
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const titleEdit = useRef({ initial: "", cancelled: false });
  return (
    <TitleField
      label={text("tripTitle")}
      value={titleDraft ?? title}
      maxLength={200}
      onFocus={() => {
        if (titleDraft !== null) return;
        titleEdit.current = { initial: title, cancelled: false };
        setTitleDraft(title);
      }}
      onChange={(event) => setTitleDraft(event.target.value)}
      onBlur={() => {
        if (pausedRef.current) return;
        if (
          titleDraft !== null &&
          !titleEdit.current.cancelled &&
          titleDraft.trim() !== titleEdit.current.initial
        ) {
          setTripField(document, "title", titleDraft.trim());
        }
        setTitleDraft(null);
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter" || event.key === "Escape") {
          event.preventDefault();
          titleEdit.current.cancelled = event.key === "Escape";
          event.currentTarget.blur();
        }
      }}
    />
  );
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}
