import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  applyTripCurrencyChange,
  createTripSnapshotStore,
  createTripUndoManager,
  normalizeTripDocument,
  readTripDocument,
} from "~/features/collaboration/document";
import type { Collaborator, SyncState } from "~/features/collaboration/use-trip-document";
import { dateOfPayment } from "~/features/expense/money";
import { createPaymentHistory } from "~/features/expense/payment-history";
import { financialFingerprint } from "~/features/expense/revision";
import type { TripSettings } from "~/features/trip/model";
import { quote, readPaymentDocument, registerPaymentDocument } from "../expenses/payment";
import { mountMedia } from "../media/client";
import { createDocument, editorId } from "./fixtures";

export const Scenario = createContext("Populated");

function openSession(scenario: string) {
  const document = createDocument(scenario);
  const snapshots = createTripSnapshotStore(document);
  const history = createPaymentHistory(document, createTripUndoManager(document));
  document.on("destroy", snapshots.destroy);
  document.on("destroy", history.destroy);
  return { document, snapshots, history };
}

// Vite replaces only the connection hook. All edits still use the app's document and history.
export function useTripDocument(tripId: string) {
  const scenario = useContext(Scenario);
  const [{ document, snapshots, history }] = useState(() => openSession(scenario));
  const [identity, setPresenceIdentity] = useState<Omit<Collaborator, "clientId"> | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    const unregister = registerPaymentDocument(tripId, document);
    const unmountMedia = mountMedia(tripId, document);
    const normalize = (_update: Uint8Array, origin: unknown) => {
      if (origin !== "normalize-document") {
        queueMicrotask(() => {
          if (mounted.current) normalizeTripDocument(document);
        });
      }
    };
    document.on("update", normalize);
    return () => {
      mounted.current = false;
      document.off("update", normalize);
      unregister();
      unmountMedia();
      // Strict Mode may restart this effect without replacing the document.
      queueMicrotask(() => {
        if (!mounted.current) document.destroy();
      });
    };
  }, [tripId, document]);
  const snapshot = useSyncExternalStore(snapshots.subscribe, snapshots.getSnapshot);
  const state = useSyncExternalStore(history.subscribe, history.getSnapshot);
  const syncState: SyncState =
    scenario === "Loading" || scenario === "Reconnecting"
      ? "connecting"
      : scenario === "Unavailable" || scenario === "Offline"
        ? "offline"
        : "synced";
  const collaborators: Collaborator[] = [];
  if (syncState === "synced") {
    if (identity) collaborators.push({ clientId: document.clientID, ...identity });
    for (const friend of Object.values(snapshot.friends)) {
      if (friend.id !== editorId && friend.id !== identity?.tripmateId && !friend.archived) {
        collaborators.push({
          clientId: collaborators.length + 1,
          tripmateId: friend.id,
          name: friend.name,
          color: friend.color,
        });
      }
    }
  }
  return {
    document,
    snapshot,
    collaborators,
    setPresenceIdentity,
    syncState,
    hasSynced: scenario !== "Loading" && scenario !== "Unavailable",
    undo: history.undo,
    redo: history.redo,
    canUndo: Boolean(state & 1),
    canRedo: Boolean(state & 2),
  };
}

export async function rebaseTripCurrency({
  data: { tripId, currency, settings, expected },
}: {
  data: { tripId: string; currency: string; settings: TripSettings; expected: string };
}) {
  const document = readPaymentDocument(tripId);
  if (!document) throw new Error("Trip not found");
  const current = readTripDocument(document);
  if (financialFingerprint(current) !== expected) return { changed: false };
  const expenses = Object.values(current.expenses).map((cost) => ({
    id: cost.id,
    conversion: quote(cost.amountMinor, cost.currency, currency, cost.date),
  }));
  const payments = Object.values(current.settlements).map((payment) => ({
    id: payment.id,
    conversion: quote(
      payment.amountMinor,
      payment.currency,
      currency,
      dateOfPayment(payment.paidAt, settings.timeZone ?? current.timeZone),
    ),
  }));
  applyTripCurrencyChange(document, current, currency, expenses, payments, settings);
  return { changed: true };
}
