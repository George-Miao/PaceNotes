import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import { Icon } from "@iconify/react";
import calendarIcon from "@iconify-icons/lucide/calendar";
import coinsIcon from "@iconify-icons/lucide/coins";
import branchIcon from "@iconify-icons/lucide/git-fork";
import listIcon from "@iconify-icons/lucide/list";
import mapIcon from "@iconify-icons/lucide/map";
import redoIcon from "@iconify-icons/lucide/redo-2";
import settingsIcon from "@iconify-icons/lucide/settings-2";
import shareIcon from "@iconify-icons/lucide/share-2";
import trashIcon from "@iconify-icons/lucide/trash-2";
import undoIcon from "@iconify-icons/lucide/undo-2";
import userIcon from "@iconify-icons/lucide/user";
import { useRef, useState } from "react";
import { ChoiceNotice } from "~/components/alternatives/Controls";
import { Brand } from "~/components/ui/Brand";
import { WebAccountLinks } from "~/components/ui/WebAccountLinks";
import { setTripField } from "~/features/collaboration/document";
import { DateTabs } from "./DateTabs";
import { PlannerHeaderActions } from "./HeaderActions";
import { TitleField } from "./TitleField";
import type { PlannerAlternatives } from "./usePlannerAlternatives";
import type { PlannerSession } from "./usePlannerSession";
import type { TripmateControls } from "./usePlannerTripmates";
import type { PlannerNavigation, PlannerView } from "./usePlannerView";
import type { TripDialogControls } from "./useTripDialogs";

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

export function PlannerHeader({
  session,
  navigation,
  display,
  tripmates,
  dialogs,
  alternatives,
}: {
  session: Pick<PlannerSession, "trip" | "history" | "settings">;
  navigation: PlannerNavigation;
  display: PlannerView["display"];
  tripmates: TripmateControls;
  dialogs: TripDialogControls;
  alternatives: Pick<PlannerAlternatives, "actions" | "showSelected">;
}) {
  const { document, text, pausedRef } = session.trip;
  const { undo, redo, canUndo, canRedo, syncState } = session.history;
  const { tripId, signedIn, title } = session.settings;
  const { plannerContent, changePlannerContent } = navigation;
  const { view, setView } = display;
  const { current, others } = tripmates;
  const identityLabel = current ? `${text("tripmates")}: ${current.name}` : text("tripmateGuest");
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const titleEdit = useRef({ initial: "", cancelled: false });

  const stacked = useMediaQuery("(max-width: 48rem)", {});

  const tabs = (
    <div className="planner-tabs" key="tabs">
      <div className="planner-view-tools">
        <fieldset
          className="content-tabs"
          aria-label={`${text("itinerary")} / ${text("calendar")} / ${text("expenses")}`}
        >
          <legend className="sr-only">{text("plannerView")}</legend>
          {contentTabs.map(([content, icon]) => (
            <button
              key={content}
              type="button"
              aria-label={text(content)}
              title={text(content)}
              aria-pressed={view !== "map" && plannerContent === content}
              onClick={() => changePlannerContent(content)}
            >
              <Icon icon={icon} />
            </button>
          ))}
        </fieldset>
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
      </div>
      <DateTabs navigation={navigation} session={session} />
    </div>
  );
  const actions = (
    <div className="planner-header-actions" ref={measureActions} key="actions">
      <span className={`sync-state state-${syncState}`}>
        <i aria-hidden="true" />
        <span className="sync-state-label">
          {syncState === "synced"
            ? text("connected")
            : syncState === "connecting"
              ? text("connecting")
              : text("offline")}
        </span>
      </span>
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
          {current ? initials(current.name) : <Icon icon={userIcon} aria-hidden="true" />}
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
      <span className="sr-only" role="status">
        {text("tripmatesOnline", { count: others.length + (current ? 1 : 0) })}
      </span>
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
            onClick: () => alternatives.actions.open({ kind: "list" }),
          },
          {
            label: text("tripSettings"),
            icon: settingsIcon,
            onClick: dialogs.openSettings,
          },
          {
            label: text("deleteTrip"),
            icon: trashIcon,
            danger: true,
            onClick: dialogs.openDelete,
          },
        ]}
      />
      {signedIn ? <WebAccountLinks access="signed-in" returnTo={`/trips/${tripId}`} /> : null}
      <button
        type="button"
        className="icon-button planner-share-button"
        aria-label={text("share")}
        onClick={dialogs.share}
      >
        <Icon icon={shareIcon} />
      </button>
    </div>
  );

  return (
    <header className="planner-header">
      <div className="planner-header-title">
        <Brand compact />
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
      </div>
      {stacked ? actions : tabs}
      {stacked ? tabs : actions}
      {alternatives.showSelected ? <ChoiceNotice show={alternatives.showSelected} /> : null}
    </header>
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
