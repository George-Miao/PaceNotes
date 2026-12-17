import * as Y from "yjs";
import type { Expense } from "../expense/model";
import {
  type OptionSelection,
  optionForItem,
  optionOwners,
  type TripOption,
} from "../trip/alternatives";
import { type TripSnapshot, tripDates, tripItemSchema } from "../trip/model";
import { expensesKey, itemsKey, readItemFields } from "./document-records";
import { readExpense } from "./ledger-records";

/** Resolve the date before quoting, using the same schedule as the document write. */
export function normalizeExpenseAttachment(
  snapshot: Pick<TripSnapshot, "items" | "choices">,
  expense: Omit<Expense, "conversion">,
  displayed?: OptionSelection,
): Omit<Expense, "conversion"> {
  const { itemId } = expense;
  if (!itemId || !expense.followsItemDate) return expense;
  const choices = snapshot.choices ?? [];
  const option =
    optionForItem(choices, displayed ?? {}, itemId) ?? optionOwners(choices, itemId)[0];
  const placement = option?.placements.find((p) => p.itemId === itemId);
  if (placement) return { ...expense, date: placement.dayId, followsItemDate: false };
  return { ...expense, date: snapshot.items[itemId]?.dayId ?? null };
}

// The same transaction must fix an attachment made concurrently with first
// placement, even if this change already removes or collapses that placement.
export function freezeAttachments(document: Y.Doc, before: TripSnapshot, added?: TripOption) {
  const records = document.getMap<Y.Map<unknown>>(expensesKey);
  for (const [id, record] of records) {
    if (!(record instanceof Y.Map) || record.get("followsItemDate") !== true) continue;
    const expense = before.expenses[id];
    if (!expense?.itemId) continue;
    if (!expense.followsItemDate) {
      writeAttachment(record, expense);
      continue;
    }
    const p = added?.placements.find((p) => p.itemId === expense.itemId);
    if (p) writeAttachment(record, freezeExpense(expense, p.dayId));
  }
}

export function datedExpense(expense: Expense, date: string | null): Expense {
  if (expense.date === date) return expense;
  const conversion = expense.conversion;
  return {
    ...expense,
    date,
    conversion:
      conversion.source === "identity" || conversion.stale
        ? conversion
        : { ...conversion, stale: true },
  };
}

export function freezeExpense(expense: Expense, firstDay: string): Expense {
  if (!expense.followsItemDate) return expense;
  return { ...datedExpense(expense, expense.date ?? firstDay), followsItemDate: false };
}

export function linkedExpense(expense: Expense, day: string | null, firstDay?: string): Expense {
  if (firstDay) return freezeExpense(expense, firstDay);
  return expense.followsItemDate && validItemDate(day) ? datedExpense(expense, day) : expense;
}

export function detachedExpense(expense: Expense): Expense {
  const dated = expense.followsItemDate ? datedExpense(expense, null) : expense;
  return { ...dated, itemId: null, followsItemDate: false };
}

export function validItemDate(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && tripDates(value, value).length === 1);
}

export function writeAttachment(record: Y.Map<unknown>, next: Expense) {
  for (const key of ["itemId", "followsItemDate", "date"] as const) {
    if (record.get(key) !== next[key]) record.set(key, next[key]);
  }
  const quote = record.get("conversion");
  if (
    next.conversion.stale &&
    quote &&
    typeof quote === "object" &&
    "stale" in quote &&
    !quote.stale
  ) {
    record.set("conversion", { ...quote, stale: true });
  }
}

export function syncExpenseDateForItem(
  document: Y.Doc,
  itemId: string,
  dayId: string | null,
): void {
  if (!validItemDate(dayId)) return;
  const expenses = document.getMap<Y.Map<unknown>>(expensesKey);
  for (const record of expenses.values()) {
    if (!(record instanceof Y.Map)) continue;
    if (record.get("itemId") !== itemId || record.get("followsItemDate") !== true) continue;
    const parsed = readExpense(record);
    if (parsed.success) writeAttachment(record, datedExpense(parsed.data, dayId));
  }
}

export function detachExpensesForItem(document: Y.Doc, itemId: string): void {
  const expenses = document.getMap<Y.Map<unknown>>(expensesKey);
  for (const record of expenses.values()) {
    if (!(record instanceof Y.Map) || record.get("itemId") !== itemId) continue;
    const parsed = readExpense(record);
    if (parsed.success) {
      writeAttachment(record, detachedExpense(parsed.data));
    } else {
      record.set("itemId", null);
      record.set("followsItemDate", false);
    }
  }
}

export function expenseCorrections(
  document: Y.Doc,
  managed?: ReadonlyMap<string, string>,
): Array<{ record: Y.Map<unknown>; next: Expense }> {
  const expenses = document.getMap<Y.Map<unknown>>(expensesKey);
  const items = document.getMap<Y.Map<unknown>>(itemsKey);
  const occupied = new Set<string>();
  const corrections: Array<{ record: Y.Map<unknown>; next: Expense }> = [];
  for (const [id, record] of Array.from(expenses.entries()).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  )) {
    if (!(record instanceof Y.Map)) continue;
    const parsed = readExpense(record);
    if (!parsed.success || parsed.data.id !== id) continue;
    const itemId = parsed.data.itemId;
    if (!itemId) {
      if (parsed.data.followsItemDate) {
        corrections.push({ record, next: detachedExpense(parsed.data) });
      }
      continue;
    }
    const expense = parsed.data;
    const item = items.get(itemId);
    const validItem = item instanceof Y.Map ? tripItemSchema.safeParse(readItemFields(item)) : null;
    if (!validItem?.success || occupied.has(itemId)) {
      corrections.push({ record, next: detachedExpense(expense) });
      continue;
    }
    occupied.add(itemId);
    const next = linkedExpense(expense, validItem.data.dayId, managed?.get(itemId));
    if (next !== expense) corrections.push({ record, next });
  }
  return corrections;
}
