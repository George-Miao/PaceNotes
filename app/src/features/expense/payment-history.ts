import type * as Y from "yjs";
import { observeTripCurrency } from "../collaboration/document";

type Direction = "undo" | "redo";
type PaymentAction = (direction: Direction) => Promise<"applied" | "discard" | "retry">;
type Step = { order: number; apply: PaymentAction };
type DocumentStep = Y.UndoManager["undoStack"][number];
const sessions = new WeakMap<Y.Doc, (apply: PaymentAction) => void>();

// Capture the session before sending the request. A currency change invalidates pending saves too.
export function beginPayment(document: Y.Doc) {
  const session = sessions.get(document);
  return (apply: PaymentAction) => {
    if (session && session === sessions.get(document)) session(apply);
  };
}

// A payment arrives over sync like any other editor's write. Never track the provider's origin.
// Order only this session's server receipts alongside the existing local Yjs stack items.
export function createPaymentHistory(document: Y.Doc, manager: Y.UndoManager) {
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const undo: Step[] = [];
  const redo: Step[] = [];
  const orders = new WeakMap<DocumentStep, number>();
  let order = 0;
  let busy = false;
  const trim = () => {
    while (undo.length + manager.undoStack.length > 100) {
      const first = manager.undoStack[0];
      if (!first || (undo[0] && undo[0].order < (orders.get(first) ?? 0))) undo.shift();
      else manager.undoStack.shift();
    }
  };
  const addDocumentStep = ({ stackItem }: { stackItem: DocumentStep }) => {
    orders.set(stackItem, ++order);
    if (!manager.undoing && !manager.redoing) redo.length = 0;
    trim();
    notify();
  };
  const addPayment = (apply: PaymentAction) => {
    manager.stopCapturing();
    manager.clear(false, true);
    redo.length = 0;
    undo.push({ order: ++order, apply });
    trim();
    notify();
  };
  const reset = () => {
    undo.length = 0;
    redo.length = 0;
    sessions.set(document, (apply) => addPayment(apply));
    notify();
  };
  const unsubscribeCurrency = observeTripCurrency(document, reset);
  sessions.set(document, addPayment);
  manager.on("stack-item-added", addDocumentStep);
  manager.on("stack-item-popped", notify);
  manager.on("stack-cleared", notify);

  const step = async (direction: Direction) => {
    if (busy) return;
    const from = direction === "undo" ? undo : redo;
    const to = direction === "undo" ? redo : undo;
    const local = (direction === "undo" ? manager.undoStack : manager.redoStack).at(-1);
    const payment = from.at(-1);
    if (!payment || (local && (orders.get(local) ?? 0) > payment.order)) {
      manager[direction]();
      notify();
      return;
    }
    const started = order;
    busy = true;
    notify();
    try {
      const result = await payment.apply(direction);
      const index = from.indexOf(payment);
      if (result === "retry" || index < 0) return;
      from.splice(index, 1);
      // New local edits during the server request invalidate the redo branch.
      if (result === "applied" && started === order) {
        manager.stopCapturing();
        to.push({ order: ++order, apply: payment.apply });
      }
    } finally {
      busy = false;
      notify();
    }
  };
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () =>
      busy
        ? 0
        : (undo.length || manager.canUndo() ? 1 : 0) | (redo.length || manager.canRedo() ? 2 : 0),
    undo: () => step("undo"),
    redo: () => step("redo"),
    destroy: () => {
      unsubscribeCurrency();
      manager.off("stack-item-added", addDocumentStep);
      manager.off("stack-item-popped", notify);
      manager.off("stack-cleared", notify);
      sessions.delete(document);
      listeners.clear();
      undo.length = 0;
      redo.length = 0;
    },
  };
}
