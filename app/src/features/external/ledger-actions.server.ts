import type * as Y from "yjs";
import type { LiveConnection } from "../../sync/hocuspocus";
import {
  createTripmate,
  normalizeExpenseAttachment,
  readTripDocument,
  removeExpense,
  removeSettlement,
  removeTripmate,
  upsertExpense,
  upsertFriend,
  upsertSettlement,
} from "../collaboration/document";
import { conversionFor, paymentWithConversion } from "../expense/exchange.server";
import { type Expense, expenseSchema } from "../expense/model";
import { dateOfPayment, hasStaleConversions, validatePayment } from "../expense/money";
import { prepareCurrencyChange } from "../expense/rebase.server";
import type { OptionSelection } from "../trip/alternatives";
import type { TripSnapshot } from "../trip/model";
import { ExternalError } from "./contract";
import { idempotentRecord } from "./idempotency.server";
import { apply, type Input, type LiveActions } from "./live-actions.server";
import { financeRecord, recordResult, requireCurrency } from "./results.server";
import { assertNew, assertVersion, displayedOptions, tripRecord, version } from "./state.server";

function ledgerConflict(snapshot: TripSnapshot): never {
  const current = tripRecord(snapshot);
  throw new ExternalError("CONFLICT", "Financial records changed while converting currency", {
    current,
    version: version(current),
  });
}

// An API-only trip has no browser present to refresh an expense after an item move.
export async function currentLedger(
  connection: LiveConnection,
  live: Y.Doc,
): Promise<TripSnapshot> {
  const snapshot = readTripDocument(live);
  if (!hasStaleConversions(snapshot)) return snapshot;
  const refresh = await prepareCurrencyChange(snapshot, requireCurrency(snapshot));
  return apply(connection, (doc, saved) => {
    if (!refresh(doc, saved)) ledgerConflict(saved);
    return readTripDocument(doc);
  });
}

function normalizedExpense(
  snapshot: TripSnapshot,
  input: Input<"expense.create">["expense"],
  displayed?: OptionSelection,
): Omit<Expense, "conversion"> {
  if (input.itemId && !Object.hasOwn(snapshot.items, input.itemId))
    throw new ExternalError("INVALID_PARAMS", "Attached item no longer exists");
  if (input.followsItemDate && !input.itemId)
    throw new ExternalError("INVALID_PARAMS", "A dated attachment needs an item");
  return normalizeExpenseAttachment(snapshot, input, displayedOptions(snapshot, displayed));
}

async function expenseWithConversion(
  snapshot: TripSnapshot,
  input: Input<"expense.create">["expense"],
  displayed?: OptionSelection,
): Promise<Expense> {
  const base = normalizedExpense(snapshot, input, displayed);
  const currency = requireCurrency(snapshot);
  const previous = snapshot.expenses[base.id];
  const conversion =
    previous &&
    !previous.conversion.stale &&
    previous.amountMinor === base.amountMinor &&
    previous.currency === base.currency &&
    previous.date === base.date
      ? previous.conversion
      : await conversionFor(base.amountMinor, base.currency, currency, base.date);
  return expenseSchema.parse({ ...base, conversion });
}

function verifyExpenseQuote(
  snapshot: TripSnapshot,
  input: Input<"expense.create">["expense"],
  quoted: Expense,
  base: TripSnapshot,
  displayed?: OptionSelection,
): void {
  const attachment = normalizedExpense(snapshot, input, displayed);
  if (
    snapshot.currency !== base.currency ||
    attachment.date !== quoted.date ||
    attachment.followsItemDate !== quoted.followsItemDate
  ) {
    throw new ExternalError("CONFLICT", "Trip currency or attached item date changed", {
      current: snapshot.expenses[input.id] ?? null,
      version: snapshot.expenses[input.id] ? version(snapshot.expenses[input.id]) : null,
    });
  }
}

function verifyPaymentQuote(
  snapshot: TripSnapshot,
  base: TripSnapshot,
  input: Input<"payment.create">["payment"],
): void {
  if (
    snapshot.currency !== base.currency ||
    dateOfPayment(input.paidAt, snapshot.timeZone) !== dateOfPayment(input.paidAt, base.timeZone)
  ) {
    throw new ExternalError("CONFLICT", "Trip currency or time zone changed", {
      current: snapshot.settlements[input.id] ?? null,
      version: snapshot.settlements[input.id] ? version(snapshot.settlements[input.id]) : null,
    });
  }
}

export const ledgerActions = {
  async "trip.changeCurrency"(p, { connection, live }) {
    const before = readTripDocument(live);
    assertVersion(tripRecord(before), p.expected);
    if (before.currency === p.currency) return recordResult(before);
    const change = await prepareCurrencyChange(before, p.currency);
    return apply(connection, (doc, saved) => {
      assertVersion(tripRecord(saved), p.expected);
      if (!change(doc, saved)) ledgerConflict(saved);
      return recordResult(readTripDocument(doc));
    });
  },

  "tripmate.create"(p, { connection, tripId }) {
    return idempotentRecord(
      "tripmate.create",
      tripId,
      p.idempotencyKey,
      p,
      p.id,
      connection,
      async () => (doc) => {
        createTripmate(doc, { id: p.id, name: p.name, color: p.color, archived: false });
        return financeRecord(readTripDocument(doc).friends[p.id]);
      },
    );
  },

  "tripmate.update"(p, { connection }) {
    return apply(connection, (doc, saved) => {
      const current = saved.friends[p.id] ?? null;
      assertVersion(current, p.expected);
      upsertFriend(doc, {
        id: p.id,
        name: p.patch.name ?? current.name,
        color: p.patch.color ?? current.color,
        archived: p.patch.archived ?? current.archived,
      });
      return financeRecord(readTripDocument(doc).friends[p.id]);
    });
  },

  "tripmate.remove"(p, { connection }) {
    return apply(connection, (doc, saved) => {
      const current = saved.friends[p.id] ?? null;
      assertVersion(current, p.expected);
      const used =
        Object.values(saved.expenses).some(
          (expense) =>
            expense.payerId === p.id ||
            (expense.split.kind !== "payer" &&
              (expense.split.kind === "exact"
                ? Object.hasOwn(expense.split.shares, p.id)
                : expense.split.friendIds.includes(p.id))),
        ) ||
        Object.values(saved.settlements).some(
          (payment) => payment.fromId === p.id || payment.toId === p.id,
        );
      if (used)
        throw new ExternalError("CONFLICT", "Tripmate has financial records", {
          current,
          version: version(current),
        });
      removeTripmate(doc, p.id);
      return { removed: true as const };
    });
  },

  async "expense.create"(p, { connection, live, tripId }) {
    return idempotentRecord(
      "expense.create",
      tripId,
      p.idempotencyKey,
      p,
      p.expense.id,
      connection,
      async () => {
        const base = readTripDocument(live);
        assertNew(base.expenses[p.expense.id]);
        const quoted = await expenseWithConversion(base, p.expense, p.displayed);
        return (doc, saved) => {
          verifyExpenseQuote(saved, p.expense, quoted, base, p.displayed);
          upsertExpense(doc, quoted, undefined, p.displayed);
          return financeRecord(readTripDocument(doc).expenses[p.expense.id]);
        };
      },
    );
  },

  async "expense.update"(p, { connection, live }) {
    const base = readTripDocument(live);
    assertVersion(base.expenses[p.expense.id] ?? null, p.expected);
    const quoted = await expenseWithConversion(base, p.expense, p.displayed);
    return apply(connection, (doc, saved) => {
      assertVersion(saved.expenses[p.expense.id] ?? null, p.expected);
      verifyExpenseQuote(saved, p.expense, quoted, base, p.displayed);
      upsertExpense(doc, quoted, undefined, p.displayed);
      return financeRecord(readTripDocument(doc).expenses[p.expense.id]);
    });
  },

  "expense.remove"(p, { connection }) {
    return apply(connection, (doc, saved) => {
      assertVersion(saved.expenses[p.id] ?? null, p.expected);
      removeExpense(doc, p.id);
      return { removed: true as const };
    });
  },

  async "payment.create"(p, { connection, live, tripId }) {
    return idempotentRecord(
      "payment.create",
      tripId,
      p.idempotencyKey,
      p,
      p.payment.id,
      connection,
      async () => {
        const base = await currentLedger(connection, live);
        assertNew(base.settlements[p.payment.id]);
        const quoted = await paymentWithConversion(base, p.payment);
        return (doc, saved) => {
          verifyPaymentQuote(saved, base, p.payment);
          validatePayment(saved, quoted, p.acknowledgeOverpayment === true);
          upsertSettlement(doc, quoted);
          return financeRecord(readTripDocument(doc).settlements[p.payment.id]);
        };
      },
    );
  },

  async "payment.update"(p, { connection, live }) {
    const base = await currentLedger(connection, live);
    assertVersion(base.settlements[p.payment.id] ?? null, p.expected);
    const quoted = await paymentWithConversion(base, p.payment);
    return apply(connection, (doc, saved) => {
      assertVersion(saved.settlements[p.payment.id] ?? null, p.expected);
      verifyPaymentQuote(saved, base, p.payment);
      validatePayment(saved, quoted, p.acknowledgeOverpayment === true, p.payment.id);
      upsertSettlement(doc, quoted);
      return financeRecord(readTripDocument(doc).settlements[p.payment.id]);
    });
  },

  "payment.remove"(p, { connection }) {
    return apply(connection, (doc, saved) => {
      assertVersion(saved.settlements[p.id] ?? null, p.expected);
      removeSettlement(doc, p.id);
      return { removed: true as const };
    });
  },
} satisfies Partial<LiveActions>;
