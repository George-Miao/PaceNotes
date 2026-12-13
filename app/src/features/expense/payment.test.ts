import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  createTripUndoManager,
  initializeTripDocument,
  readTripDocument,
  removeSettlement,
  setTripCurrency,
  setTripField,
  upsertExpense,
  upsertSettlement,
} from "../collaboration/document";
import { createInitialSnapshot } from "../trip/model";
import type { Settlement } from "./model";
import { dateOfPayment } from "./money";
import type { PaymentRequest, PaymentResult } from "./payment.functions";
import { preparePayment } from "./payment.server";
import { beginPayment, createPaymentHistory } from "./payment-history";

const fromId = "00000000-0000-4000-8000-000000000001";
const toId = "00000000-0000-4000-8000-000000000002";
const payment = {
  id: "00000000-0000-4000-8000-000000000003",
  fromId,
  toId,
  currency: "EUR",
  amountMinor: 250,
  note: "",
};
const tripId = "financial-test-document";
const request: PaymentRequest = {
  tripId,
  tripCurrency: "EUR",
  acknowledgeOverpayment: true,
  action: { kind: "save", expected: null, payment },
};
const original: Settlement = {
  ...payment,
  paidAt: "2026-09-02T00:15:00Z",
  conversion: {
    amountMinor: 250,
    source: "identity",
    rate: 1,
    requestedDate: null,
    observedDate: "2026-09-02",
    stale: false,
  },
};

function trip() {
  const snapshot = createInitialSnapshot(tripId, {
    title: "Trip",
    startDate: "2026-09-01",
    endDate: "2026-09-03",
    destination: { placeId: "destination" },
    timeZone: "America/New_York",
  });
  snapshot.currency = "EUR";
  snapshot.friends = {
    [fromId]: { id: fromId, name: "A", color: "#002244", archived: true },
    [toId]: { id: toId, name: "B", color: "#112233", archived: false },
  };
  const document = new Y.Doc();
  initializeTripDocument(document, snapshot);
  const read = () => readTripDocument(document);
  const submit = async (input: PaymentRequest): Promise<PaymentResult> => {
    const commit = await preparePayment(read(), input);
    return typeof commit === "function"
      ? document.transact(() => commit(document), "server")
      : commit;
  };
  return { document, read, submit };
}

describe("browser payments", () => {
  it("rechecks the debt and stale quotes when simultaneous payments commit", async () => {
    const { document, read, submit } = trip();
    const expense = {
      id: "00000000-0000-4000-8000-000000000004",
      description: "Lunch",
      category: "food",
      amountMinor: 250,
      currency: "EUR",
      payerId: toId,
      split: { kind: "exact", shares: { [fromId]: 250 } },
      itemId: null,
      date: null,
      followsItemDate: false,
      conversion: original.conversion,
    } as const;
    initializeTripDocument(document, { ...read(), expenses: { [expense.id]: expense } });
    const first = { ...request, acknowledgeOverpayment: false };
    const second = { ...payment, id: "00000000-0000-4000-8000-000000000005" };
    const commit = await preparePayment(read(), {
      ...first,
      action: { kind: "save", payment: second, expected: null },
    });
    if (typeof commit !== "function") throw new Error("Missing prepared payment");
    const result = await submit(first);
    if (result.status !== "saved") throw new Error("Missing saved payment");
    const { after } = result.receipt;
    expect(after.conversion.requestedDate).toBe(dateOfPayment(after.paidAt, read().timeZone));
    expect(commit(document)).toEqual({ status: "overpayment", outstanding: 0 });
    upsertExpense(document, { ...expense, conversion: { ...expense.conversion, stale: true } });
    expect(commit(document)).toEqual({ status: "stale" });
    expect(read().settlements[second.id]).toBeUndefined();
  });

  it("keeps a note edit's quote but prices an amount edit on the original local date", async () => {
    const { document, read, submit } = trip();
    upsertSettlement(document, original);
    const noted = { ...payment, note: "Cash" };
    await submit({ ...request, action: { kind: "save", expected: original, payment: noted } });
    const expected = { ...original, ...noted };
    expect(read().settlements[payment.id]).toEqual(expected);
    await submit({
      ...request,
      action: { kind: "save", expected, payment: { ...noted, amountMinor: 500 } },
    });
    expect(read().settlements[payment.id]).toMatchObject({
      paidAt: original.paidAt,
      conversion: { amountMinor: 500, requestedDate: "2026-09-01" },
    });
  });

  it("does not overwrite a collaborator, recreate a removed payment, or mix quote targets", async () => {
    const { document, read } = trip();
    upsertSettlement(document, original);
    const edit = await preparePayment(read(), {
      ...request,
      action: { kind: "save", expected: original, payment: { ...payment, note: "Local" } },
    });
    if (typeof edit !== "function") throw new Error("Missing edit");
    upsertSettlement(document, { ...original, note: "Other" });
    expect(edit(document)).toEqual({ status: "conflict" });
    expect(read().settlements[payment.id]?.note).toBe("Other");
    removeSettlement(document, payment.id);
    expect(edit(document)).toEqual({ status: "conflict" });
    const create = await preparePayment(read(), request);
    if (typeof create !== "function") throw new Error("Missing new payment");
    setTripCurrency(document, "JPY");
    expect(create(document)).toEqual({ status: "conflict" });
    expect(read().settlements[payment.id]).toBeUndefined();
  });

  it("orders payment undo with local edits and refuses changed and forged receipts", async () => {
    const { document, read, submit } = trip();
    const history = createPaymentHistory(document, createTripUndoManager(document));
    setTripField(document, "title", "First");
    const record = beginPayment(document);
    const result = await submit(request);
    if (result.status !== "saved") throw new Error("Missing saved payment");
    const { receipt } = result;
    record(async (kind) => {
      const response = await submit({ ...request, action: { kind, receipt } });
      return response.status === "saved" ? "applied" : "discard";
    });
    setTripField(document, "title", "Last");
    await history.undo();
    expect(read().title).toBe("First");
    expect(read().settlements[payment.id]).toEqual(receipt.after);
    await history.undo();
    expect(read().settlements[payment.id]).toBeUndefined();
    const altered = { ...receipt, after: { ...receipt.after, note: "Forged" } };
    expect(await submit({ ...request, action: { kind: "redo", receipt: altered } })).toEqual({
      status: "conflict",
    });
    await history.redo();
    expect(read().settlements[payment.id]).toEqual(receipt.after);
    document.transact(
      () => upsertSettlement(document, { ...receipt.after, note: "Other" }),
      "server",
    );
    await history.undo();
    expect(read().settlements[payment.id]?.note).toBe("Other");
    await history.undo();
    expect(read().title).toBe("Trip");
    history.destroy();
    document.destroy();
  });
});
