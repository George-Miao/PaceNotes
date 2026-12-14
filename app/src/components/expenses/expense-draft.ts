import { defaultExpenseCategory } from "~/features/expense/category";
import type { Expense, ExpenseCategory } from "~/features/expense/model";
import { splitRemainingShares } from "~/features/expense/money";
import type { GooglePlaceView } from "~/features/google/google";
import { optionOwners } from "~/features/trip/alternatives";
import type { TripSnapshot } from "~/features/trip/model";
import { inputAmount, parsedAmount } from "./helpers";

export type ExpenseDraft = {
  description: string;
  category: ExpenseCategory;
  amount: string;
  currency: string;
  payerId: string;
  splitKind: "payer" | "shared";
  participants: string[];
  shares: Record<string, string>;
  itemId: string | null;
  date: string | null;
  followsItemDate: boolean;
};

export function initialExpenseDraft(
  snapshot: TripSnapshot,
  places: ReadonlyMap<string, GooglePlaceView>,
  expense: Expense | null,
  selectedFriendId: string | null,
  initialItemId: string | null,
  initialDescription: string | undefined,
): ExpenseDraft {
  const active = Object.values(snapshot.friends).filter((friend) => !friend.archived);
  const item = initialItemId ? snapshot.items[initialItemId] : undefined;
  const currency = expense?.currency ?? snapshot.currency ?? "USD";
  const participants =
    expense?.split.kind === "equal" || expense?.split.kind === "mixed"
      ? expense.split.friendIds
      : expense?.split.kind === "exact"
        ? Object.keys(expense.split.shares)
        : active.map((friend) => friend.id);
  return {
    description:
      expense?.description ??
      (initialItemId ? (initialDescription ?? snapshot.items[initialItemId]?.title ?? "") : ""),
    category:
      expense?.category ??
      defaultExpenseCategory(item, item?.place ? places.get(item.place.placeId) : undefined),
    amount: expense ? inputAmount(expense.amountMinor, currency) : "",
    currency,
    payerId:
      expense?.payerId ??
      (selectedFriendId && active.some((friend) => friend.id === selectedFriendId)
        ? selectedFriendId
        : ""),
    splitKind: expense && expense.split.kind !== "payer" ? "shared" : "payer",
    participants,
    shares:
      expense?.split.kind === "exact" || expense?.split.kind === "mixed"
        ? Object.fromEntries(
            Object.entries(expense.split.shares).map(([id, amount]) => [
              id,
              inputAmount(amount, currency),
            ]),
          )
        : {},
    itemId: expense?.itemId ?? initialItemId,
    date: expense
      ? expense.date
      : initialItemId
        ? (snapshot.items[initialItemId]?.dayId ?? null)
        : null,
    followsItemDate:
      expense?.followsItemDate ??
      Boolean(initialItemId && !optionOwners(snapshot.choices ?? [], initialItemId).length),
  };
}

export function splitPreview(draft: ExpenseDraft, amount: number | null) {
  let specifiedTotal = 0n;
  const blankIds: string[] = [];
  let invalidSpecifiedShare = false;
  for (const id of draft.participants) {
    const value = (draft.shares[id] ?? "").trim();
    if (!value) {
      blankIds.push(id);
      continue;
    }
    const share = parsedAmount(value, draft.currency);
    if (share === null || share <= 0) {
      invalidSpecifiedShare = true;
    } else {
      specifiedTotal += BigInt(share);
    }
  }
  const blankCount = blankIds.length;
  const splitIssue =
    draft.splitKind === "shared" && amount !== null && draft.participants.length
      ? specifiedTotal > BigInt(amount)
        ? "expenseSharesExceedAmount"
        : blankCount
          ? BigInt(amount) - specifiedTotal < BigInt(blankCount)
            ? "expenseNotEnoughForShares"
            : null
          : specifiedTotal !== BigInt(amount)
            ? "expenseSharesMustTotal"
            : null
      : null;
  const automaticShares =
    draft.splitKind === "shared" &&
    amount !== null &&
    !invalidSpecifiedShare &&
    !splitIssue &&
    blankCount
      ? splitRemainingShares(BigInt(amount) - specifiedTotal, blankIds)
      : null;
  return { automaticShares, splitIssue } as const;
}
