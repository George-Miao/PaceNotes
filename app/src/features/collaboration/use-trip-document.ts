import { HocuspocusProvider } from "@hocuspocus/provider";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import * as Y from "yjs";
import { createPaymentHistory } from "../expense/payment-history";
import { offlineKey } from "../offline/key";
import { clearOfflineTrips, removeOfflineTrip } from "../offline/storage";
import { trackOfflineTrip } from "../offline/sync";
import { getWebAccess } from "../trip/trip.functions";
import { createTripSnapshotStore, createTripUndoManager, normalizeTripDocument } from "./document";

export type SyncState = "connecting" | "synced" | "offline";
export type Collaborator = { clientId: number; tripmateId: string; name: string; color: string };

function createSession() {
  const document = new Y.Doc();
  const snapshots = createTripSnapshotStore(document);
  const history = createPaymentHistory(document, createTripUndoManager(document));
  document.on("destroy", snapshots.destroy);
  document.on("destroy", history.destroy);
  return { document, snapshots, history };
}

export function useTripDocument(tripId: string, signedIn: boolean) {
  const [{ document, snapshots, history }] = useState(createSession);
  const [syncState, setSyncState] = useState<SyncState>("connecting");
  const [hasSynced, setHasSynced] = useState(false);
  const [collaborators, setCollaborators] = useState<Collaborator[]>([]);
  const providerRef = useRef<HocuspocusProvider | null>(null);

  useEffect(() => {
    let disposed = false;
    let checkingSession = false;
    const key = offlineKey();
    const checkSession = async () => {
      if (!signedIn || disposed || checkingSession) return;
      checkingSession = true;
      try {
        const access = await getWebAccess();
        if (disposed) return;
        const current = offlineKey();
        if (access === "signed-in" && current === key) return;
        if (access === "anonymous" && (!current || current === key)) await clearOfflineTrips();
        if (!disposed) window.location.reload();
      } catch {
        // A network interruption is not a logout. The server authenticates every reconnect.
      } finally {
        checkingSession = false;
      }
    };
    const syncUrl = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/sync`;
    const provider = new HocuspocusProvider({
      url: syncUrl,
      name: tripId,
      document,
      onAuthenticationFailed: checkSession,
      // The server can close a deleted document without closing the socket.
      onClose: ({ event }) => {
        if (disposed) return;
        setSyncState("offline");
        if (event.reason === "Trip deleted") void removeOfflineTrip(tripId);
      },
      // Even 4401 can mean the server couldn't reach the session database.
      onDisconnect: checkSession,
    });
    if (signedIn) window.addEventListener("pageshow", checkSession);
    providerRef.current = provider;
    provider.on("status", ({ status }: { status: string }) => {
      setSyncState(status === "connected" || status === "connecting" ? "connecting" : "offline");
    });
    provider.on("synced", () => {
      normalizeTripDocument(document);
      setSyncState("synced");
      setHasSynced(true);
    });
    const stopSaving = trackOfflineTrip(tripId, signedIn, provider, snapshots);
    let queuedNormalization = false;
    const onUpdate = (_update: Uint8Array, origin: unknown) => {
      if (origin === "normalize-document" || queuedNormalization) return;
      queuedNormalization = true;
      queueMicrotask(() => {
        queuedNormalization = false;
        if (!disposed) normalizeTripDocument(document);
      });
    };
    document.on("update", onUpdate);

    const readAwareness = () => {
      const people: Collaborator[] = [];
      provider.awareness?.getStates().forEach((state, clientId) => {
        const user = state.user as
          | { tripmateId?: unknown; name?: unknown; color?: unknown }
          | undefined;
        if (
          typeof user?.tripmateId === "string" &&
          typeof user.name === "string" &&
          typeof user.color === "string"
        ) {
          people.push({
            clientId,
            tripmateId: user.tripmateId,
            name: user.name,
            color: user.color,
          });
        }
      });
      setCollaborators(people);
    };
    provider.awareness?.on("change", readAwareness);
    readAwareness();

    return () => {
      disposed = true;
      if (signedIn) window.removeEventListener("pageshow", checkSession);
      document.off("update", onUpdate);
      provider.awareness?.off("change", readAwareness);
      stopSaving?.();
      provider.destroy();
      providerRef.current = null;
      // React can restart the effect immediately with the same editing session.
      queueMicrotask(() => {
        if (!providerRef.current) document.destroy();
      });
    };
  }, [document, signedIn, snapshots, tripId]);

  const historyState = useSyncExternalStore(
    history.subscribe,
    history.getSnapshot,
    history.getSnapshot,
  );
  const snapshot = useSyncExternalStore(
    snapshots.subscribe,
    snapshots.getSnapshot,
    snapshots.getSnapshot,
  );
  const setPresenceIdentity = useCallback(
    (identity: { tripmateId: string; name: string; color: string } | null) => {
      providerRef.current?.setAwarenessField("user", identity);
    },
    [],
  );

  return {
    hasSynced,
    document,
    snapshot,
    syncState,
    collaborators,
    undo: history.undo,
    redo: history.redo,
    canUndo: Boolean(historyState & 1),
    canRedo: Boolean(historyState & 2),
    setPresenceIdentity,
  };
}
