import { Dialog } from "@base-ui/react/dialog";
import { useLoaderData } from "@tanstack/react-router";
import { lazy, Suspense, useMemo, useRef } from "react";
import modalStyles from "~/components/ui/Modal.module.css";
import { MediaContext } from "~/features/media/context";
import { optionOwners, selectOption } from "~/features/trip/alternatives";
import { TripLanguageProvider, UiLanguageProvider } from "~/features/trip/language";
import { PlannerCalendar } from "./Calendar";
import { plannerCreation, useCreationDraft } from "./creation";
import { plannerEditor } from "./editor";
import { PlannerHeader } from "./Header";
import { PlannerItinerary } from "./Itinerary";
import { PlannerMap } from "./Map";
import { PanelResizer, useSheetResize } from "./PanelResizer";
import { usePlannerAlternatives } from "./usePlannerAlternatives";
import { usePlannerData } from "./usePlannerData";
import { TimePromptDialog, usePlannerSchedule } from "./usePlannerSchedule";
import { usePlannerSession } from "./usePlannerSession";
import { usePlannerTripmates } from "./usePlannerTripmates";
import { usePlannerView } from "./usePlannerView";
import { useTripDialogs } from "./useTripDialogs";

// Expenses load only when the workspace opens, outside the initial planner bundle.
const ExpensesWorkspace = lazy(async () => {
  const module = await import("~/components/expenses/Workspace");
  return { default: module.ExpensesWorkspace };
});

export function Planner({ tripId, signedIn }: { tripId: string; signedIn: boolean }) {
  const { uploadsEnabled } = useLoaderData({ from: "__root__" });
  const session = usePlannerSession(tripId, signedIn);
  const { trip, history, presence, settings } = session;
  const { snapshot, document, choices, displayed, paused, tripLanguage, text } = trip;
  const { uiLanguage } = settings;
  const { syncState } = history;
  const { opened } = presence;
  const tripmates = usePlannerTripmates(trip, presence);
  const { selectedFriendId } = tripmates;
  const timing = usePlannerSchedule(trip);
  const draft = useCreationDraft(paused, timing.timePrompt);
  const {
    navigation,
    display,
    selection,
    map,
    focusDayRoute,
    focusedExpenseId,
    setFocusedExpenseId,
  } = usePlannerView(snapshot, draft.cancelCreation);
  const { view, setView } = display;
  const { selected, selectItem } = selection;
  const { mapPlaceId } = map;
  const {
    plannerContent,
    navigationDay,
    cancelDayJump,
    itineraryRef,
    trackVisibleDay,
    changePlannerContent,
    jumpToDay,
    jumpToInbox,
  } = navigation;
  const { sheetHeight, resizeSheet } = useSheetResize(setView);
  const plannerRef = useRef<HTMLElement>(null);
  const media = useMemo(
    () => ({ tripId, uploadsEnabled, entries: trip.canonicalSnapshot.media }),
    [tripId, uploadsEnabled, trip.canonicalSnapshot.media],
  );
  const data = usePlannerData(trip, selected);
  const { ledger, placeViews } = data;
  const additions = plannerCreation(
    trip,
    data,
    draft,
    navigation,
    selection.closeEditor,
    timing.schedule,
  );
  const alternatives = usePlannerAlternatives(
    trip,
    session.alternatives,
    data,
    selection,
    additions,
    timing.setTimePrompt,
  );
  const dialogs = useTripDialogs(trip, settings, navigation);

  if (!snapshot.id || (paused && !opened)) {
    return (
      <UiLanguageProvider language={uiLanguage}>
        <TripLanguageProvider language={tripLanguage}>
          <main className="planner-loading">
            <span className="spinner" aria-hidden="true" />
            <strong>{text("loadingTrip")}</strong>
            <span>
              {syncState === "offline" ? text("syncUnavailable") : text("connectingPlan")}
            </span>
          </main>
        </TripLanguageProvider>
      </UiLanguageProvider>
    );
  }

  const editor = plannerEditor(trip, data, selection, alternatives, selectedFriendId);
  return (
    <UiLanguageProvider language={uiLanguage}>
      <TripLanguageProvider language={tripLanguage}>
        <main
          ref={plannerRef}
          data-map-scope
          className="planner"
          inert={paused}
          style={{ "--sheet-height": `${sheetHeight}dvh` } as React.CSSProperties}
        >
          <PlannerHeader
            session={session}
            navigation={navigation}
            display={display}
            tripmates={tripmates.controls}
            dialogs={dialogs.controls}
            alternatives={alternatives}
          />

          <MediaContext value={media}>
            <div
              className={`planner-body view-${view}${mapPlaceId ? " has-map-details" : ""}${selected ? " has-item-editor" : ""}`}
            >
              <section
                id="planner-itinerary"
                className="planner-panel"
                aria-label={text("itinerary")}
                aria-busy={navigationDay !== null}
                onWheelCapture={cancelDayJump}
                onTouchMoveCapture={cancelDayJump}
                onKeyDownCapture={(event) => {
                  if (
                    ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(
                      event.key,
                    )
                  )
                    cancelDayJump();
                }}
              >
                <button
                  type="button"
                  className="mobile-sheet-handle"
                  aria-label={text("hideItinerary")}
                  aria-controls="planner-itinerary"
                  aria-expanded="true"
                  title={text("hideItinerary")}
                  onPointerDown={resizeSheet}
                  onClick={(event) => {
                    if (event.detail === 0) setView("map");
                  }}
                >
                  <span />
                </button>
                <Suspense
                  fallback={
                    <div className="planner-loading">
                      <span className="spinner" />
                    </div>
                  }
                >
                  <div
                    ref={itineraryRef}
                    className="planner-scroll"
                    onScroll={trackVisibleDay}
                    onPointerDownCapture={(event) => {
                      if (event.target === event.currentTarget) cancelDayJump();
                    }}
                  >
                    {plannerContent === "expenses" ? (
                      <Suspense
                        fallback={
                          <div className="planner-loading">
                            <span className="spinner" />
                          </div>
                        }
                      >
                        <ExpensesWorkspace
                          document={document}
                          snapshot={ledger}
                          places={placeViews}
                          selectedFriendId={selectedFriendId}
                          onOpenItem={(id) => {
                            changePlannerContent("itinerary");
                            const hidden = !snapshot.items[id] && optionOwners(choices, id)[0];
                            if (hidden)
                              alternatives.actions.show(
                                selectOption(choices, displayed, hidden.id),
                              );
                            const dayId = ledger.items[id]?.dayId;
                            if (dayId) jumpToDay(dayId, true);
                            else jumpToInbox();
                            selectItem(id, dayId ?? undefined);
                          }}
                          focusExpenseId={focusedExpenseId}
                          onFocusExpense={setFocusedExpenseId}
                        />
                      </Suspense>
                    ) : null}
                    {plannerContent === "calendar" ? (
                      <PlannerCalendar
                        trip={trip}
                        data={data}
                        navigation={navigation}
                        editor={editor}
                        additions={additions}
                        renderSelectors={alternatives.renderSelectors}
                        timing={timing}
                      />
                    ) : null}
                    {plannerContent === "itinerary" ? (
                      <PlannerItinerary
                        trip={trip}
                        data={data}
                        navigation={navigation}
                        editor={editor}
                        additions={additions}
                        alternatives={alternatives}
                        timing={timing}
                        focusDayRoute={focusDayRoute}
                      />
                    ) : null}
                  </div>
                </Suspense>
              </section>
              <PanelResizer
                plannerRef={plannerRef}
                view={view}
                onToggle={() => setView((current) => (current === "map" ? "split" : "map"))}
              />
              <PlannerMap
                tripId={tripId}
                trip={trip}
                data={data}
                map={map}
                selection={selection}
                additions={additions}
                changeAlternative={alternatives.actions.change}
              />
            </div>
          </MediaContext>
          {alternatives.dialogs}
          {dialogs.settingsDialog}
          {tripmates.dialogs}
          <TimePromptDialog time={timing} trip={trip} stacked={alternatives.panelOpen} />
          {dialogs.confirmations}
        </main>
        {paused ? (
          <Dialog.Root open disablePointerDismissal>
            <Dialog.Portal className={modalStyles.portal}>
              <Dialog.Backdrop
                className={modalStyles.backdrop}
                style={{ background: "var(--raised)" }}
              />
              <Dialog.Popup className={modalStyles.modal}>
                <Dialog.Title>{text("loadingTrip")}</Dialog.Title>
                <Dialog.Description role="status">
                  {syncState === "offline" ? text("syncUnavailable") : text("connectingPlan")}
                </Dialog.Description>
              </Dialog.Popup>
            </Dialog.Portal>
          </Dialog.Root>
        ) : null}
      </TripLanguageProvider>
    </UiLanguageProvider>
  );
}
