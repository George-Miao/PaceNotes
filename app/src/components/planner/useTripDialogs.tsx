import { lazy, Suspense, useState } from "react";
import { setTripSettings, validateTripSettings } from "~/features/collaboration/document";
import { rebaseTripCurrency } from "~/features/expense/rebase.functions";
import { financialFingerprint } from "~/features/expense/revision";
import { saveUiLanguage } from "~/features/trip/browser-language";
import type { PlannerSession, PlannerTrip } from "./usePlannerSession";
import type { PlannerNavigation } from "./usePlannerView";

const ShareDialog = lazy(() => import("./ShareDialog"));
const TripSettingsDialog = lazy(() =>
  import("./TripSettingsDialog").then(({ TripSettingsDialog }) => ({
    default: TripSettingsDialog,
  })),
);

export function useTripDialogs(
  { document, snapshot, canonicalSnapshot, paused }: PlannerTrip,
  { tripId, signedIn, title, uiLanguage, setUiLanguage }: PlannerSession["settings"],
  { currentDay, setNavigationDay, setActiveDay }: PlannerNavigation,
) {
  const [shareOpen, setShareOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const sharedKey = `pacenotes-shared-${tripId}`;
  const share = () => {
    if (signedIn || localStorage.getItem(sharedKey) !== "true") setShareOpen(true);
    else void copyOrShare(title);
  };

  return {
    controls: {
      share,
      openSettings: () => setSettingsOpen(true),
    },
    settingsDialog: settingsOpen ? (
      <Suspense fallback={null}>
        <TripSettingsDialog
          snapshot={canonicalSnapshot}
          title={title}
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
    shareDialog: shareOpen ? (
      <Suspense fallback={null}>
        <ShareDialog
          key={tripId}
          tripId={tripId}
          signedIn={signedIn}
          onClose={() => setShareOpen(false)}
          onShare={() => {
            if (!signedIn) localStorage.setItem(sharedKey, "true");
            void copyOrShare(title);
          }}
        />
      </Suspense>
    ) : null,
  };
}

export type TripDialogControls = ReturnType<typeof useTripDialogs>["controls"];

export async function copyOrShare(title: string): Promise<void> {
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
