import { Dialog } from "@base-ui/react/dialog";
import { useLoaderData } from "@tanstack/react-router";
import { lazy, Suspense, useMemo } from "react";
import modalStyles from "~/components/ui/Modal.module.css";
import { MediaContext } from "~/features/media/context";
import { optionOwners, selectOption } from "~/features/trip/alternatives";
import { TripLanguageProvider, UiLanguageProvider } from "~/features/trip/language";
import { plannerCreation, useCreationDraft } from "./creation";
import { plannerEditor } from "./editor";
import { PlanLayout } from "./PlanLayout";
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
  const planner = usePlannerView(snapshot, draft.cancelCreation);
  const { navigation, selection, focusedExpenseId, setFocusedExpenseId } = planner;
  const { selected, selectItem } = selection;
  const { plannerContent, changePlannerContent, jumpToDay, jumpToInbox } = navigation;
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
        <MediaContext value={media}>
          <PlanLayout
            trip={trip}
            title={settings.title}
            data={data}
            planner={planner}
            alternatives={alternatives}
            editing={{
              session,
              trip,
              editor,
              additions,
              timing,
              tripmates: tripmates.controls,
              dialogs: dialogs.controls,
              settingsDialog: dialogs.settingsDialog,
              changeAlternative: alternatives.changeAlternative,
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
                      alternatives.actions.show(selectOption(choices, displayed, hidden.id));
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
          </PlanLayout>
        </MediaContext>
        {tripmates.dialogs}
        <TimePromptDialog time={timing} trip={trip} stacked={alternatives.panelOpen} />
        {dialogs.shareDialog}
        {paused ? (
          <Dialog.Root open disablePointerDismissal>
            <Dialog.Portal className={modalStyles.portal}>
              <Dialog.Backdrop
                className={modalStyles.backdrop}
                style={{ background: "var(--surface-raised)" }}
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
