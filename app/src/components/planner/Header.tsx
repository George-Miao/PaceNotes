import { Icon } from "@iconify/react";
import calendarIcon from "@iconify-icons/lucide/calendar";
import coinsIcon from "@iconify-icons/lucide/coins";
import branchIcon from "@iconify-icons/lucide/git-fork";
import listIcon from "@iconify-icons/lucide/list";
import mapIcon from "@iconify-icons/lucide/map";
import mapPinIcon from "@iconify-icons/lucide/map-pin";
import redoIcon from "@iconify-icons/lucide/redo-2";
import settingsIcon from "@iconify-icons/lucide/settings-2";
import shareIcon from "@iconify-icons/lucide/share-2";
import trashIcon from "@iconify-icons/lucide/trash-2";
import undoIcon from "@iconify-icons/lucide/undo-2";
import userIcon from "@iconify-icons/lucide/user";
import usersIcon from "@iconify-icons/lucide/users";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ChoiceNotice } from "~/components/alternatives/Controls";
import { Brand } from "~/components/ui/Brand";
import { WebAccountLinks } from "~/components/ui/WebAccountLinks";
import { setTripField } from "~/features/collaboration/document";
import { PlannerHeaderActions } from "./HeaderActions";
import { TitleField } from "./TitleField";
import type { PlannerAlternatives } from "./usePlannerAlternatives";
import type { PlannerSession } from "./usePlannerSession";
import type { TripmateControls } from "./usePlannerTripmates";
import type { PlannerNavigation, PlannerView } from "./usePlannerView";
import type { TripDialogControls } from "./useTripDialogs";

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
  const { onlineTripmates } = tripmates;
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const titleEdit = useRef({ initial: "", cancelled: false });

  return (
    <>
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
        <div className="planner-view-tools">
          <fieldset
            className="content-tabs"
            aria-label={`${text("itinerary")} / ${text("calendar")} / ${text("expenses")}`}
          >
            <legend>{text("plannerView")}</legend>
            <button
              type="button"
              aria-pressed={view !== "map" && plannerContent === "itinerary"}
              onClick={() => changePlannerContent("itinerary")}
            >
              <Icon icon={listIcon} />
              {text("itinerary")}
            </button>
            <button
              type="button"
              aria-pressed={view !== "map" && plannerContent === "calendar"}
              onClick={() => changePlannerContent("calendar")}
            >
              <Icon icon={calendarIcon} />
              {text("calendar")}
            </button>
            <button
              type="button"
              aria-pressed={view !== "map" && plannerContent === "expenses"}
              onClick={() => changePlannerContent("expenses")}
            >
              <Icon icon={coinsIcon} />
              {text("expenses")}
            </button>
          </fieldset>
          <span className="planner-view-separator" aria-hidden="true" />
          <fieldset className="view-tabs">
            <legend>{text("plannerView")}</legend>
            <button
              type="button"
              aria-label={text("map")}
              title={text("map")}
              aria-pressed={view !== "list"}
              disabled={view === "map"}
              onClick={() => setView((current) => (current === "split" ? "list" : "split"))}
            >
              <Icon icon={mapIcon} />
              <span className="map-view-label">{text("map")}</span>
            </button>
          </fieldset>
        </div>
        <div className="planner-header-actions">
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
            {tripmates.guest ? (
              <button
                type="button"
                className="guest-presence"
                aria-label={text("tripmateGuest")}
                title={text("tripmateGuest")}
                aria-haspopup="dialog"
                onClick={tripmates.join}
              >
                <Icon icon={userIcon} aria-hidden="true" />
              </button>
            ) : null}
            {onlineTripmates.slice(0, 4).map((person) => (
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
            {text("tripmatesOnline", { count: onlineTripmates.length })}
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
                label: text("tripmates"),
                icon: usersIcon,
                disabled: !tripmates.canManage,
                onClick: tripmates.manage,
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
          <button type="button" className="secondary-button" onClick={dialogs.share}>
            <Icon icon={shareIcon} />
            {text("share")}
          </button>
        </div>
      </header>

      <div className="planner-tabs">
        {alternatives.showSelected ? <ChoiceNotice show={alternatives.showSelected} /> : null}
        <DateTabs navigation={navigation} session={session} />
      </div>
    </>
  );
}

function DateTabs({
  navigation,
  session,
}: {
  navigation: PlannerNavigation;
  session: Pick<PlannerSession, "trip" | "settings">;
}) {
  const { cursor, navigationDay, jumpToDay, jumpToInbox } = navigation;
  const { day: activeDay, inboxActive } = useSyncExternalStore(
    cursor.subscribe,
    cursor.getSnapshot,
    cursor.getSnapshot,
  );
  const currentDay = navigationDay ?? activeDay;
  const { snapshot, text } = session.trip;
  const { uiLanguage } = session.settings;
  const weekdays = useMemo(() => {
    const format = new Intl.DateTimeFormat(uiLanguage, { weekday: "short", timeZone: "UTC" });
    return snapshot.days.map(({ date }) => format.format(new Date(`${date}T00:00:00Z`)));
  }, [snapshot.days, uiLanguage]);
  return (
    <nav className="date-tabs" aria-label={text("tripDates")}>
      {snapshot.days.map((day, index) => (
        <button
          key={day.id}
          type="button"
          data-day-tab
          className={!inboxActive && day.id === currentDay ? "active" : ""}
          aria-current={!inboxActive && day.id === currentDay ? "date" : undefined}
          onClick={() => jumpToDay(day.id)}
        >
          <span>{weekdays[index]}</span>
          <strong>{day.date.slice(-2)}</strong>
        </button>
      ))}
      <button
        type="button"
        className={`places-tab${inboxActive ? " active" : ""}`}
        aria-label={text("placesToVisit")}
        aria-controls="places-to-visit"
        title={text("placesToVisit")}
        aria-current={inboxActive ? "true" : undefined}
        onClick={jumpToInbox}
      >
        <Icon icon={mapPinIcon} />
      </button>
    </nav>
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
