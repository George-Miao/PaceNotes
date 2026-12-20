import type * as Y from "yjs";
import {
  readTripDocument,
  removeSettlement,
  upsertSettlement,
} from "~/features/collaboration/document";
import { type Conversion, settlementSchema } from "~/features/expense/model";
import {
  dateOfPayment,
  hasStaleConversions,
  OverpaymentError,
  revalueAtRate,
  validatePayment,
} from "~/features/expense/money";
import type {
  PaymentReceipt,
  PaymentRequest,
  PaymentResult,
} from "~/features/expense/payment.functions";

const documents = new Map<string, Y.Doc>();
const receipts = new WeakMap<PaymentReceipt, Y.Doc>();

export function registerPaymentDocument(tripId: string, document: Y.Doc) {
  documents.set(tripId, document);
  return () => {
    if (documents.get(tripId) === document) documents.delete(tripId);
  };
}

export function readPaymentDocument(tripId: string) {
  return documents.get(tripId);
}

// A fixed EUR quote sheet keeps previews, saves and rebases consistent offline.
const quotes: Record<string, number> = {
  EUR: 1,
  USD: 1.1,
  JPY: 165,
  CHF: 0.95,
  GBP: 0.86,
  CNY: 7.9,
  CAD: 1.57,
  AUD: 1.74,
  TWD: 35.6,
  NZD: 1.92,
  KRW: 1520,
  KWD: 0.34,
  INR: 97,
  THB: 37.5,
  SGD: 1.48,
  HKD: 8.56,
  SEK: 11.1,
  NOK: 11.6,
  DKK: 7.46,
  MXN: 21.2,
  BRL: 6.1,
};

export function quote(
  amountMinor: number,
  currency: string,
  tripCurrency: string,
  date: string | null,
): Conversion {
  const from = quotes[currency];
  const to = quotes[tripCurrency];
  const rate = currency === tripCurrency ? 1 : from && to ? to / from : null;
  if (!rate) throw new Error("Exchange rate unavailable");
  return {
    amountMinor: revalueAtRate(amountMinor, currency, tripCurrency, rate),
    rate,
    requestedDate: date,
    observedDate: date ?? "2026-09-18",
    source: currency === tripCurrency ? "identity" : "Storybook",
    stale: false,
  };
}

export async function convertExpense(
  amountMinor: number,
  currency: string,
  tripCurrency: string,
  date: string | null,
) {
  return quote(amountMinor, currency, tripCurrency, date);
}

export async function changePayment({ data }: { data: PaymentRequest }): Promise<PaymentResult> {
  const { action, tripCurrency } = data;
  const document = readPaymentDocument(data.tripId);
  if (!document) return { status: "conflict" };
  const trip = readTripDocument(document);
  if (tripCurrency !== trip.currency) return { status: "conflict" };
  let receipt: PaymentReceipt;
  if (action.kind === "save") {
    const { payment, expected } = action;
    const paidAt = expected?.paidAt ?? new Date().toISOString();
    const conversion =
      expected &&
      expected.amountMinor === payment.amountMinor &&
      expected.currency === payment.currency
        ? expected.conversion
        : quote(
            payment.amountMinor,
            payment.currency,
            tripCurrency,
            dateOfPayment(paidAt, trip.timeZone),
          );
    receipt = {
      before: expected,
      after: settlementSchema.parse({ ...payment, conversion, paidAt }),
      proof: Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join(""),
    };
  } else {
    receipt = action.receipt;
    if (receipts.get(receipt) !== document) return { status: "conflict" };
  }
  const expected = action.kind === "undo" ? receipt.after : receipt.before;
  const next = action.kind === "undo" ? receipt.before : receipt.after;
  const id = receipt.after.id;
  if (JSON.stringify(trip.settlements[id] ?? null) !== JSON.stringify(expected)) {
    return { status: "conflict" };
  }
  if (next) {
    if (hasStaleConversions(trip)) return { status: "stale" };
    try {
      validatePayment(trip, next, data.acknowledgeOverpayment, expected?.id);
    } catch (error) {
      if (error instanceof OverpaymentError) {
        return { status: "overpayment", outstanding: error.outstanding };
      }
      throw error;
    }
  }
  // Receipt-based history owns these edits, not the local document undo stack.
  document.transact(() => {
    if (next) upsertSettlement(document, next, tripCurrency);
    else removeSettlement(document, id);
  }, "story-payment");
  receipts.set(receipt, document);
  return { status: "saved", receipt };
}
