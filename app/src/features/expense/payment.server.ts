import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type * as Y from "yjs";
import { readTripDocument, removeSettlement, upsertSettlement } from "../collaboration/document";
import type { TripSnapshot } from "../trip/model";
import { paymentWithConversion } from "./exchange.server";
import type { Settlement } from "./model";
import { hasStaleConversions, OverpaymentError, validatePayment } from "./money";
import type { PaymentReceipt, PaymentRequest, PaymentResult } from "./payment.functions";

// Only the server can authorize a history entry that restores an exact quote and timestamp.
const historyKey = randomBytes(32);

function proof(request: PaymentRequest, before: Settlement | null, after: Settlement): Buffer {
  return createHmac("sha256", historyKey)
    .update(JSON.stringify([request.tripId, request.tripCurrency, before, after]))
    .digest();
}

type Commit = (document: Y.Doc) => PaymentResult;

export async function preparePayment(
  snapshot: TripSnapshot,
  request: PaymentRequest,
): Promise<Commit | PaymentResult> {
  const { tripCurrency, action } = request;
  if (snapshot.currency !== tripCurrency) return { status: "conflict" };
  let receipt: PaymentReceipt;
  if (action.kind === "save") {
    const { expected, payment } = action;
    const before = snapshot.settlements[payment.id] ?? null;
    if (!isDeepStrictEqual(before, expected)) return { status: "conflict" };
    if (hasStaleConversions(snapshot)) return { status: "stale" };
    const after = await paymentWithConversion(snapshot, {
      ...payment,
      paidAt: before?.paidAt ?? new Date().toISOString(),
    });
    receipt = { before, after, proof: proof(request, before, after).toString("hex") };
  } else {
    receipt = action.receipt;
    const expectedProof = proof(request, receipt.before, receipt.after);
    if (!timingSafeEqual(expectedProof, Buffer.from(receipt.proof, "hex"))) {
      return { status: "conflict" };
    }
  }
  const expected = action.kind === "undo" ? receipt.after : receipt.before;
  const next = action.kind === "undo" ? receipt.before : receipt.after;
  const id = receipt.after.id;
  return (document) => {
    const live = readTripDocument(document);
    if (
      live.currency !== tripCurrency ||
      live.timeZone !== snapshot.timeZone ||
      !isDeepStrictEqual(live.settlements[id] ?? null, expected)
    ) {
      return { status: "conflict" };
    }
    if (next) {
      if (hasStaleConversions(live)) return { status: "stale" };
      try {
        validatePayment(live, next, request.acknowledgeOverpayment, expected?.id);
      } catch (error) {
        if (error instanceof OverpaymentError) {
          return { status: "overpayment", outstanding: error.outstanding };
        }
        throw error;
      }
      upsertSettlement(document, next, tripCurrency);
    } else {
      removeSettlement(document, id);
    }
    return { status: "saved", receipt };
  };
}
