import { Dialog } from "@base-ui/react/dialog";
import { useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useState } from "react";
import { Modal } from "~/components/ui/Modal";
import modalStyles from "~/components/ui/Modal.module.css";
import { setTripSettings, validateTripSettings } from "~/features/collaboration/document";
import { rebaseTripCurrency } from "~/features/expense/rebase.functions";
import { financialFingerprint } from "~/features/expense/revision";
import { saveUiLanguage } from "~/features/trip/browser-language";
import { deleteTrip } from "~/features/trip/trip.functions";
import type { PlannerSession, PlannerTrip } from "./usePlannerSession";
import type { PlannerNavigation } from "./usePlannerView";

const TripSettingsDialog = lazy(() =>
  import("./TripSettingsDialog").then(({ TripSettingsDialog }) => ({
    default: TripSettingsDialog,
  })),
);
const emphasizedTitleToken = "\uE000";

export function useTripDialogs(
  { document, snapshot, canonicalSnapshot, paused, text }: PlannerTrip,
  { tripId, signedIn, title, uiLanguage, setUiLanguage }: PlannerSession["settings"],
  { currentDay, setNavigationDay, setActiveDay }: PlannerNavigation,
) {
  const navigate = useNavigate();
  const [shareOpen, setShareOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [deleteText, setDeleteText] = useState("");
  const [deleteBodyBeforeTitle, deleteBodyAfterTitle] = text("deleteTripBody", {
    title: emphasizedTitleToken,
  }).split(emphasizedTitleToken);

  const share = async () => {
    const firstShare = localStorage.getItem(`pacenotes-shared-${tripId}`) !== "true";
    if (firstShare) {
      setShareOpen(true);
      return;
    }
    await copyOrShare(title);
  };
  const confirmShare = async () => {
    localStorage.setItem(`pacenotes-shared-${tripId}`, "true");
    await copyOrShare(title);
  };

  return {
    controls: {
      share,
      openDelete: () => setDeleteOpen(true),
      openSettings: () => setSettingsOpen(true),
    },
    settingsDialog: settingsOpen ? (
      <Suspense fallback={null}>
        <TripSettingsDialog
          snapshot={canonicalSnapshot}
          publicViewTripId={signedIn ? tripId : null}
          paused={paused}
          settings={{
            startDate: snapshot.startDate,
            endDate: snapshot.endDate,
            timeZone: snapshot.timeZone,
            uiLanguage,
            tripLanguage: snapshot.tripLanguage,
            distanceUnit: snapshot.distanceUnit,
            defaultTravelMode: snapshot.defaultTravelMode,
            calendarStartHour: snapshot.calendarStartHour,
          }}
          currency={snapshot.currency}
          onCurrencyChange={async (currency, settings) => {
            validateTripSettings(document, settings);
            const result = await rebaseTripCurrency({
              data: {
                tripId,
                currency,
                expected: financialFingerprint(canonicalSnapshot),
                settings,
              },
            });
            return result.changed;
          }}
          onClose={() => setSettingsOpen(false)}
          onSave={(settings, currencyChanged) => {
            const { uiLanguage: nextUiLanguage, ...documentSettings } = settings;
            if (!currencyChanged) setTripSettings(document, documentSettings);
            saveUiLanguage(nextUiLanguage);
            setUiLanguage(nextUiLanguage);
            const day = currentDay();
            if (!day || day < settings.startDate || day > settings.endDate) {
              setNavigationDay(null);
              setActiveDay(settings.startDate);
            }
          }}
        />
      </Suspense>
    ) : null,
    confirmations: (
      <>
        {shareOpen ? (
          <Modal
            title={text(signedIn ? "share" : "shareTitle")}
            onClose={() => setShareOpen(false)}
          >
            <p>{text(signedIn ? "webEditors" : "shareBody")}</p>
            <div className={modalStyles.actions}>
              <Dialog.Close className="ghost-button">{text("cancel")}</Dialog.Close>
              <Dialog.Close className="primary-button" onClick={confirmShare}>
                {text("copyLink")}
              </Dialog.Close>
            </div>
          </Modal>
        ) : null}
        {deleteOpen ? (
          <Modal
            title={text("deleteTripTitle")}
            onClose={() => {
              setDeleteOpen(false);
              setDeleteText("");
            }}
          >
            <p>
              {deleteBodyBeforeTitle}
              <strong>{title}</strong>
              {deleteBodyAfterTitle}
            </p>
            <input
              value={deleteText}
              onChange={(event) => setDeleteText(event.target.value)}
              aria-label={text("tripTitleConfirmation")}
            />
            <div className={modalStyles.actions}>
              <Dialog.Close className="ghost-button">{text("cancel")}</Dialog.Close>
              <button
                type="button"
                className="danger-button"
                disabled={deleteText !== title}
                onClick={async () => {
                  await deleteTrip({ data: { id: tripId } });
                  await navigate({ to: "/" });
                }}
              >
                {text("deleteTrip")}
              </button>
            </div>
          </Modal>
        ) : null}
      </>
    ),
  };
}

export type TripDialogControls = ReturnType<typeof useTripDialogs>["controls"];

async function copyOrShare(title: string): Promise<void> {
  if (navigator.share) {
    try {
      await navigator.share({ title, url: location.href });
      return;
    } catch (error) {
      if ((error as DOMException).name === "AbortError") return;
    }
  }
  await navigator.clipboard.writeText(location.href);
}
