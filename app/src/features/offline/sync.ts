import type { HocuspocusProvider } from "@hocuspocus/provider";
import type { createTripSnapshotStore } from "~/features/collaboration/document";
import { offlineKey } from "./key";
import { saveOfflineTrip } from "./storage";

// The reader sees only the canonical projection, not Yjs updates, tombstones,
// transient place lookups, or an editor's locally previewed route.
export function trackOfflineTrip(
  id: string,
  signedIn: boolean,
  provider: HocuspocusProvider,
  snapshots: ReturnType<typeof createTripSnapshotStore>,
) {
  const key = offlineKey();
  if (Boolean(key) !== signedIn) return;
  let timer: number | undefined;
  let dirty = true;
  const save = () => {
    window.clearTimeout(timer);
    timer = undefined;
    if (!dirty || !provider.synced || provider.hasUnsyncedChanges || key !== offlineKey()) return;
    const snapshot = snapshots.getSnapshot();
    if (snapshot.id !== id) return;
    dirty = false;
    void saveOfflineTrip(snapshot, key);
  };
  const schedule = () => {
    if (dirty && timer === undefined) timer = window.setTimeout(save, 250);
  };
  const unsubscribe = snapshots.subscribe(() => {
    dirty = true;
    schedule();
  });
  provider.on("synced", save);
  // Persist a confirmed local edit immediately. A mobile browser can suspend
  // the page before a deferred write runs, even on visibilitychange.
  provider.on("unsyncedChanges", save);
  window.addEventListener("pagehide", save);
  document.addEventListener("visibilitychange", save);
  return () => {
    save();
    unsubscribe();
    provider.off("synced", save);
    provider.off("unsyncedChanges", save);
    window.removeEventListener("pagehide", save);
    document.removeEventListener("visibilitychange", save);
  };
}
