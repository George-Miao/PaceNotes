import * as Y from "yjs";
import {
  currencySchema,
  type Expense,
  expenseSchema,
  type Friend,
  financialIdSchema,
  friendSchema,
  type Settlement,
  type Split,
  settlementSchema,
} from "../expense/model";
import type { OptionSelection } from "../trip/alternatives";
import { readPlan, readTripDocument } from "./document-projection";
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

function sameSplit(a: Split, b: Split) {
  if (a.kind !== b.kind) return false;
  if ("friendIds" in a && "friendIds" in b) {
    if (
      a.friendIds.length !== b.friendIds.length ||
      a.friendIds.some((id) => !b.friendIds.includes(id))
    ) {
      return false;
    }
  }
  if ("shares" in a && "shares" in b) {
    // The form rebuilds these maps in participant order, not necessarily insertion order.
    for (const id in a.shares) if (a.shares[id] !== b.shares[id]) return false;
    for (const id in b.shares) if (!Object.hasOwn(a.shares, id)) return false;
  }
  return true;
}

function sameTerms(a: Expense, b: Expense) {
  return (
    a.amountMinor === b.amountMinor && a.currency === b.currency && sameSplit(a.split, b.split)
  );
}

function sameAttachment(a: Expense, b: Expense) {
  return a.itemId === b.itemId && a.date === b.date && a.followsItemDate === b.followsItemDate;
}

function sameQuoteInputs(a: Expense, b: Expense) {
  return a.amountMinor === b.amountMinor && a.currency === b.currency && a.date === b.date;
}

// Returning a selection to its opening value can still be a deliberate change.
type ExpenseSelections = { payer?: boolean; split?: boolean };

function mergeExpense(
  original: Expense,
  draft: Expense,
  current: Expense,
  selected: ExpenseSelections | undefined,
): Expense | null {
  const merged = { ...current };
  function apply<K extends "description" | "category" | "payerId">(key: K) {
    if (draft[key] === original[key] && !(key === "payerId" && selected?.payer)) return true;
    if (current[key] !== original[key] && current[key] !== draft[key]) return false;
    merged[key] = draft[key];
    return true;
  }
  if (!apply("description") || !apply("category") || !apply("payerId")) return null;

  // Shares are denominated in the original currency and validated against the total.
  if (!sameTerms(original, draft)) {
    if (!sameTerms(original, current) && !sameTerms(draft, current)) return null;
    merged.amountMinor = draft.amountMinor;
    merged.currency = draft.currency;
    if (!sameSplit(current.split, draft.split)) merged.split = draft.split;
  } else if (selected?.split && !sameSplit(current.split, draft.split)) {
    return null;
  }
  if (!sameAttachment(original, draft)) {
    if (!sameAttachment(original, current) && !sameAttachment(draft, current)) return null;
    merged.itemId = draft.itemId;
    merged.date = draft.date;
    merged.followsItemDate = draft.followsItemDate;
  }
  // Keep independent rate refreshes. Never combine a quote with different inputs.
  if (!sameQuoteInputs(merged, current)) {
    if (
      !sameQuoteInputs(merged, draft) ||
      JSON.stringify(current.conversion) !== JSON.stringify(original.conversion)
    ) {
      return null;
    }
    merged.conversion = draft.conversion;
  }
  return merged;
}

export type ExpenseEdit = {
  readonly original: Expense | null;
  readonly entryId: string | null;
  readonly tripCurrency: string;
  selectItem(id: string | null): ExpenseEdit;
  isCurrent(): boolean;
  save(draft: Expense, selected?: ExpenseSelections): boolean;
  remove(): boolean;
};

/** Pin the actual records, not just UUIDs that another editor can delete and reuse. */
export function beginExpenseEdit(
  document: Y.Doc,
  original: Expense | null,
  entryId: string | null = null,
): ExpenseEdit {
  const tripCurrency = quoteCurrency(document, undefined);
  const records = document.getMap<Y.Map<unknown>>(expensesKey);
  const record = original && records.get(original.id);
  const items = document.getMap<Y.Map<unknown>>(itemsKey);
  function selectItem(itemId: string | null): ExpenseEdit {
    const item = itemId && items.get(itemId);
    function isCurrent() {
      if (document.isDestroyed || document.getMap(metadataKey).get("currency") !== tripCurrency)
        return false;
      if (itemId && (!(item instanceof Y.Map) || items.get(itemId) !== item)) return false;
      return !original || (record instanceof Y.Map && records.get(original.id) === record);
    }
    return {
      original,
      entryId,
      tripCurrency,
      selectItem,
      isCurrent,
      save(draft, selected) {
        return (
          draft.itemId === itemId &&
          isCurrent() &&
          saveExpenseDraft(document, original, draft, tripCurrency, entryId, selected)
        );
      },
      remove() {
        if (!original || !isCurrent()) return false;
        const current = readTripDocument(document).expenses[original.id];
        if (
          !current ||
          current.description !== original.description ||
          current.category !== original.category ||
          current.payerId !== original.payerId ||
          !sameTerms(current, original) ||
          !sameAttachment(current, original) ||
          JSON.stringify(current.conversion) !== JSON.stringify(original.conversion)
        ) {
          return false;
        }
        removeExpense(document, original.id);
        return true;
      },
    };
  }
  return selectItem(original?.itemId ?? entryId);
}

/** Compare against the live projection after any rate lookup, immediately before writing. */
function saveExpenseDraft(
  document: Y.Doc,
  original: Expense | null,
  draft: Expense,
  tripCurrency: string,
  entryId: string | null,
  selected: ExpenseSelections | undefined,
): boolean {
  const live = readTripDocument(document);
  const current = live.expenses[draft.id];
  let next = draft;
  if (original) {
    if (!current || current.id !== original.id || (entryId && current.itemId !== entryId))
      return false;
    const merged = mergeExpense(original, draft, current, selected);
    if (!merged) return false;
    next = merged;
  } else if (current) {
    return false;
  }
  if (next.itemId && (!current || !sameAttachment(current, next))) {
    if (
      !live.items[next.itemId] ||
      Object.values(live.expenses).some(
        (other) => other.id !== next.id && other.itemId === next.itemId,
      )
    ) {
      return false;
    }
    const attachment = normalizeExpenseAttachment(live, next);
    if (attachment.date !== next.date || attachment.followsItemDate !== next.followsItemDate)
      return false;
  }
  upsertExpense(document, next, tripCurrency);
  return true;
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
