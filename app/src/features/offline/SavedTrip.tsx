import { lazy, type ReactNode, Suspense, useEffect, useState } from "react";
import { MediaContext } from "~/features/media/context";
import { TripLanguageProvider, useUiLanguage } from "~/features/trip/language";
import { effectiveTripLanguage, type TripSnapshot } from "~/features/trip/model";
import { TripLoading } from "~/features/trip/route-state";
import { offlineKey } from "./key";
import { loadOfflineTrip } from "./storage";
import { useSavedMap } from "./use-saved-map";

const OfflinePlanner = lazy(() =>
  import("~/components/planner/OfflinePlanner").then((m) => ({ default: m.OfflinePlanner })),
);

export function SavedTrip({ snapshot }: { snapshot: TripSnapshot }) {
  const language = effectiveTripLanguage(useUiLanguage(), snapshot.tripLanguage);
  const map = useSavedMap(snapshot.id);
  return (
    <TripLanguageProvider language={language}>
      <MediaContext value={{ tripId: snapshot.id, uploadsEnabled: false, entries: undefined }}>
        <Suspense fallback={<TripLoading />}>
          <OfflinePlanner snapshot={snapshot} map={map} />
        </Suspense>
      </MediaContext>
    </TripLanguageProvider>
  );
}

// The document request may succeed even when the first WebSocket handshake stalls.
// The saved view is unmounted on first sync, never fed into the live document.
export function PendingTrip({
  id,
  signedIn,
  children,
}: {
  id: string;
  signedIn: boolean;
  children: ReactNode;
}) {
  const [copy, setCopy] = useState<TripSnapshot | null>(null);
  useEffect(() => {
    const key = offlineKey();
    if (signedIn !== Boolean(key)) return;
    let disposed = false;
    void loadOfflineTrip(id, key).then((trip) => {
      if (!disposed && key === offlineKey()) setCopy(trip);
    });
    return () => {
      disposed = true;
    };
  }, [id, signedIn]);
  return copy ? <SavedTrip snapshot={copy} /> : children;
}
