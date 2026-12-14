import * as Y from "yjs";
import {
  currencySchema,
  type Expense,
  expenseSchema,
  type Friend,
  financialIdSchema,
  friendSchema,
  type Settlement,
  settlementSchema,
} from "../expense/model";
import type { OptionSelection } from "../trip/alternatives";
import { readPlan } from "./document-projection";
import {
  choicesKey,
  expensesKey,
  friendsKey,
  itemsKey,
  metadataKey,
  settlementsKey,
  upsertRecord,
} from "./document-records";
import {
  datedExpense,
  detachedExpense,
  normalizeExpenseAttachment,
  validItemDate,
} from "./expense-attachments";
import {
  projectFriends,
  readExpense,
  saveExpense,
  splitParticipants,
  storedQuote,
} from "./ledger-records";
import { tripRange } from "./trip-range";

function writeFriends(document: Y.Doc, updates: readonly Friend[], origin: string): void {
  if (!updates.length) return;
  const parsed = updates.map((friend) => friendSchema.parse(friend));
  const friends = document.getMap<Y.Map<unknown>>(friendsKey);
  const names = new Map(
    Object.values(projectFriends(friends).friends).map((friend) => [
      friend.id,
      friend.name.toLowerCase(),
    ]),
  );
  for (const friend of parsed) names.set(friend.id, friend.name.toLowerCase());
  if (new Set(names.values()).size !== names.size) {
    throw new Error("A tripmate with this name already exists");
  }
  document.transact(() => {
    for (const friend of parsed) {
      upsertRecord(friends, friend);
      friends.get(friend.id)?.delete("removed");
    }
  }, origin);
}

export function upsertFriends(document: Y.Doc, updates: readonly Friend[]): void {
  writeFriends(document, updates, "upsert-friend");
}

export function upsertFriend(document: Y.Doc, friend: Friend): void {
  upsertFriends(document, [friend]);
}

export function createTripmate(document: Y.Doc, friend: Friend): void {
  writeFriends(document, [friend], "create-tripmate");
}

export function removeTripmate(document: Y.Doc, id: string): void {
  const parsed = financialIdSchema.parse(id);
  for (const record of document.getMap<Y.Map<unknown>>(expensesKey).values()) {
    if (!(record instanceof Y.Map)) continue;
    const expense = readExpense(record);
    if (
      expense.success &&
      (expense.data.payerId === parsed || splitParticipants(expense.data).has(parsed))
    ) {
      throw new Error("Tripmate has financial records");
    }
  }
  for (const record of document.getMap<Y.Map<unknown>>(settlementsKey).values()) {
    if (!(record instanceof Y.Map)) continue;
    const payment = settlementSchema.safeParse(record.toJSON());
    if (payment.success && (payment.data.fromId === parsed || payment.data.toId === parsed)) {
      throw new Error("Tripmate has financial records");
    }
  }
  // Keep the identity for concurrent expenses and for local undo. Hide it
  // until it is referenced, then show it as an archived tripmate.
  const friend = document.getMap<Y.Map<unknown>>(friendsKey).get(parsed);
  if (!friend) return;
  document.transact(() => {
    friend.set("archived", true);
    friend.set("removed", true);
  }, "remove-tripmate");
}

function quoteCurrency(document: Y.Doc, expected: string | undefined): string {
  const currency = currencySchema.safeParse(document.getMap(metadataKey).get("currency"));
  if (!currency.success) throw new Error("Choose a trip currency first");
  if (expected !== undefined && currency.data !== expected)
    throw new Error("Trip currency changed while converting");
  return currency.data;
}

function writeExpense(
  document: Y.Doc,
  expense: Expense,
  origin: string,
  expectedCurrency?: string,
  displayed?: OptionSelection,
): void {
  const parsed = expenseSchema.parse(expense);
  const target = quoteCurrency(document, expectedCurrency);
  const expenses = document.getMap<Y.Map<unknown>>(expensesKey);
  const stored = expenses.get(parsed.id);
  const previous = stored instanceof Y.Map ? readExpense(stored) : null;
  const prior = previous?.success ? previous.data : null;
  const friends = document.getMap<Y.Map<unknown>>(friendsKey);
  const oldSplit = prior ? splitParticipants(prior) : new Set<string>();
  const nextSplit = splitParticipants(parsed);
  const participants = new Set([parsed.payerId, ...nextSplit]);
  for (const id of participants) {
    const friend = friends.get(id);
    const valid = friend instanceof Y.Map ? friendSchema.safeParse(friend.toJSON()) : null;
    if (!valid?.success) throw new Error("Choose a tripmate on this trip");
    if (
      valid.data.archived &&
      ((id === parsed.payerId && prior?.payerId !== id) || (nextSplit.has(id) && !oldSplit.has(id)))
    ) {
      throw new Error("Archived tripmates cannot be added as payers or split participants");
    }
  }
  let next = parsed;
  if (parsed.itemId) {
    const item = document.getMap<Y.Map<unknown>>(itemsKey).get(parsed.itemId);
    if (!(item instanceof Y.Map)) throw new Error("Attached item no longer exists");
    for (const [id, record] of expenses) {
      if (id === parsed.id || !(record instanceof Y.Map)) continue;
      if (record.get("itemId") === parsed.itemId) {
        throw new Error("This item already has an expense");
      }
    }
    if (parsed.followsItemDate && document.getMap(choicesKey).size) {
      const plan = readPlan(document, tripRange(document.getMap(metadataKey)));
      const attachment = normalizeExpenseAttachment(plan, parsed, displayed);
      next = datedExpense(parsed, attachment.date);
      if (!attachment.followsItemDate) next = { ...next, followsItemDate: false };
    } else {
      const dayId = item.get("dayId");
      if (parsed.followsItemDate && validItemDate(dayId)) next = datedExpense(parsed, dayId);
    }
  } else if (
    parsed.followsItemDate ||
    (prior?.itemId && prior.followsItemDate && parsed.date === prior.date)
  ) {
    next = detachedExpense({ ...parsed, followsItemDate: true });
  }
  if (
    prior &&
    prior.date !== next.date &&
    next.conversion.source !== "identity" &&
    next.conversion.requestedDate !== next.date &&
    !next.conversion.stale
  ) {
    next = { ...next, conversion: { ...next.conversion, stale: true } };
  }
  document.transact(() => saveExpense(expenses, next, target), origin);
}

export function upsertExpense(
  document: Y.Doc,
  expense: Expense,
  expectedCurrency?: string,
  displayed?: OptionSelection,
): void {
  writeExpense(document, expense, "upsert-expense", expectedCurrency, displayed);
}

export function refreshExpenseConversion(
  document: Y.Doc,
  expense: Expense,
  expectedCurrency?: string,
): void {
  writeExpense(document, expense, "refresh-expense-conversion", expectedCurrency);
}

export function removeExpense(document: Y.Doc, id: string): void {
  const parsed = financialIdSchema.parse(id);
  document.transact(() => document.getMap(expensesKey).delete(parsed), "remove-expense");
}

function writeSettlement(
  document: Y.Doc,
  settlement: Settlement,
  origin: string,
  expectedCurrency?: string,
): void {
  const parsed = settlementSchema.parse(settlement);
  const target = quoteCurrency(document, expectedCurrency);
  const friends = document.getMap<Y.Map<unknown>>(friendsKey);
  for (const id of [parsed.fromId, parsed.toId]) {
    const friend = friends.get(id);
    if (!(friend instanceof Y.Map) || !friendSchema.safeParse(friend.toJSON()).success) {
      throw new Error("Choose a tripmate on this trip");
    }
  }
  document.transact(
    () =>
      upsertRecord(document.getMap<Y.Map<unknown>>(settlementsKey), {
        ...parsed,
        conversion: storedQuote(parsed, target),
      }),
    origin,
  );
}

export function upsertSettlement(
  document: Y.Doc,
  settlement: Settlement,
  expectedCurrency?: string,
): void {
  writeSettlement(document, settlement, "upsert-settlement", expectedCurrency);
}

export function refreshSettlementConversion(
  document: Y.Doc,
  settlement: Settlement,
  expectedCurrency?: string,
): void {
  writeSettlement(document, settlement, "refresh-settlement-conversion", expectedCurrency);
}

export function removeSettlement(document: Y.Doc, id: string): void {
  const parsed = financialIdSchema.parse(id);
  document.transact(() => document.getMap(settlementsKey).delete(parsed), "remove-settlement");
}
