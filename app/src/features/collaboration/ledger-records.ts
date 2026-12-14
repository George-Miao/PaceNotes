import * as Y from "yjs";
import {
  type Expense,
  expenseSchema,
  type Friend,
  friendSchema,
  type Settlement,
} from "../expense/model";
import { upsertRecord } from "./document-records";

export function storedQuote(
  record: Expense | Settlement,
  target: string | null,
  quote = record.conversion,
) {
  return {
    ...quote,
    sourceAmount: record.amountMinor,
    sourceCurrency: record.currency,
    targetCurrency: target,
  };
}

// Quotes are independently refreshed. A concurrent change to either side of
// the currency pair invalidates the quote, never the original amount.
export function checkQuote(
  map: Y.Map<unknown>,
  record: Expense | Settlement,
  currency: string | null,
) {
  const quote = map.get("conversion");
  if (!quote || typeof quote !== "object" || !("targetCurrency" in quote)) return;
  if (
    quote.targetCurrency !== currency ||
    !("sourceAmount" in quote) ||
    quote.sourceAmount !== record.amountMinor ||
    !("sourceCurrency" in quote) ||
    quote.sourceCurrency !== record.currency
  ) {
    record.conversion.stale = true;
  }
}

export function readExpense(record: Y.Map<unknown>) {
  const raw = record.toJSON();
  // Older documents store the amount and split as independent fields.
  const terms = raw.terms;
  if (terms && typeof terms === "object") {
    raw.amountMinor = terms.amountMinor;
    raw.currency = terms.currency;
    raw.split = terms.split;
  }
  return expenseSchema.safeParse(raw);
}

export function saveExpense(root: Y.Map<Y.Map<unknown>>, expense: Expense, target: string | null) {
  const { amountMinor, currency, split, ...fields } = expense;
  const terms = { amountMinor, currency, split };
  const record = root.get(expense.id);
  const previous = record?.get("terms");
  const conversion = storedQuote(expense, target);
  upsertRecord(root, { ...fields, terms, conversion });
  // A split-only edit and an amount edit must compete for the same keys,
  // even if one editor reused the old quote.
  if (record && record.get("terms") !== previous && record.get("conversion") !== conversion) {
    record.set("conversion", conversion);
  }
  if (record?.has("amountMinor")) {
    record.delete("amountMinor");
    record.delete("currency");
    record.delete("split");
  }
}

export function projectFriends(
  root: Y.Map<Y.Map<unknown>>,
  references?: ReadonlySet<string>,
): {
  friends: Record<string, Friend>;
  corrections: Array<{ record: Y.Map<unknown>; name: string }>;
} {
  const entries: Array<{ id: string; record: Y.Map<unknown>; friend: Friend }> = [];
  for (const [id, record] of root) {
    if (!(record instanceof Y.Map)) continue;
    if (record.get("removed") && !references?.has(id)) continue;
    const parsed = friendSchema.safeParse(record.toJSON());
    if (parsed.success && parsed.data.id === id) {
      if (record.get("removed")) parsed.data.archived = true;
      entries.push({ id, record, friend: parsed.data });
    }
  }
  entries.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const reserved = new Set(entries.map(({ friend }) => friend.name.toLowerCase()));
  const used = new Set<string>();
  const friends: Record<string, Friend> = {};
  const corrections: Array<{ record: Y.Map<unknown>; name: string }> = [];
  for (const { id, record, friend } of entries) {
    let name = friend.name;
    if (used.has(name.toLowerCase())) {
      let suffix = 2;
      do {
        const marker = ` (${suffix++})`;
        name = `${friend.name.slice(0, 100 - marker.length).trimEnd()}${marker}`;
      } while (reserved.has(name.toLowerCase()) || used.has(name.toLowerCase()));
    }
    used.add(name.toLowerCase());
    friends[id] = name === friend.name ? friend : { ...friend, name };
    if (name !== friend.name) corrections.push({ record, name });
  }
  return { friends, corrections };
}

export function splitParticipants(expense: Expense): Set<string> {
  switch (expense.split.kind) {
    case "payer":
      return new Set();
    case "equal":
    case "mixed":
      return new Set(expense.split.friendIds);
    case "exact":
      return new Set(Object.keys(expense.split.shares));
  }
}
