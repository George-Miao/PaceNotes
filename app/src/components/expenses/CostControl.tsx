import { Icon } from "@iconify/react";
import slidersIcon from "@iconify-icons/lucide/sliders-horizontal";
import trashIcon from "@iconify-icons/lucide/trash-2";
import { useRef, useState } from "react";
import type * as Y from "yjs";
import { beginExpenseEdit, type ExpenseEdit } from "~/features/collaboration/document";
import { defaultExpenseCategory } from "~/features/expense/category";
import { convertExpense } from "~/features/expense/exchange.functions";
import type { Expense } from "~/features/expense/model";
import { currencyDigits, formatMoney, revalueAtRate, toMinor } from "~/features/expense/money";
import type { GooglePlaceView } from "~/features/google/google";
import { optionOwners } from "~/features/trip/alternatives";
import { useTripText } from "~/features/trip/language";
import type { TripSnapshot } from "~/features/trip/model";
import styles from "./CostControl.module.css";
import { CurrencyAmountInput } from "./CurrencyAmountInput";

export type CostDialog =
  | { kind: "details"; edit: ExpenseEdit; initialDescription: string; onSaved: () => void }
  | {
      kind: "failure";
      reason: "expenseChanged" | "expenseSaveFailed";
      description: string;
      amount: string;
      currency: string;
    };

type CostDraft = {
  edit: ExpenseEdit;
  currency: string;
  amount: string;
};

function decimalAmount(amountMinor: number, currency: string): string {
  const digits = currencyDigits(currency);
  if (digits === 0) return String(amountMinor);
  const divisor = 10 ** digits;
  return `${Math.trunc(amountMinor / divisor)}.${String(amountMinor % divisor).padStart(digits, "0")}`;
}

export function ExpenseCostControl({
  document,
  snapshot,
  places,
  itemId,
  entryLabel,
  selectedFriendId,
  openCostDialog,
  closing,
}: {
  document: Y.Doc;
  snapshot: TripSnapshot;
  places: ReadonlyMap<string, GooglePlaceView>;
  itemId: string;
  entryLabel: string;
  selectedFriendId: string | null;
  openCostDialog: (dialog: CostDialog) => void;
  closing: boolean;
}) {
  const text = useTripText();
  const visibleControl = useRef<HTMLDivElement>(null);
  const expense = Object.values(snapshot.expenses).find((entry) => entry.itemId === itemId);
  const [draft, setDraft] = useState<CostDraft | null>(null);
  const currency = draft?.currency ?? expense?.currency ?? snapshot.currency ?? "";
  const amount =
    draft?.amount ?? (expense ? decimalAmount(expense.amountMinor, expense.currency) : "");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState<Parameters<typeof text>[0] | null>(null);
  const conflict =
    error === "expenseChanged" ||
    (draft !== null && (!draft.edit.isCurrent() || draft.edit.original?.id !== expense?.id));
  const begin = () => draft?.edit ?? beginExpenseEdit(document, expense ?? null, itemId);
  const discardDraft = () => {
    setDraft((current) => (current === draft ? null : current));
    setError(null);
  };
  const edit = (currency: string, amount: string) => {
    const next = { edit: begin(), currency, amount };
    setDraft(next);
    setError(null);
    return next;
  };

  async function save({ edit, currency, amount }: CostDraft) {
    if (!amount.trim() || !currency || busyRef.current || conflict) return;
    const { original: expense, tripCurrency } = edit;
    const report = (reason: "expenseChanged" | "expenseSaveFailed") =>
      openCostDialog({ kind: "failure", reason, description: entryLabel, amount, currency });
    if (!selectedFriendId || snapshot.friends[selectedFriendId]?.archived) {
      setError("costChooseIdentityBeforeAdding");
      return;
    }
    try {
      const minor = toMinor(amount, currency);
      if (minor <= 0) {
        setError("costPositive");
        return;
      }
      if (expense?.amountMinor === minor && expense.currency === currency) {
        setDraft(null);
        return;
      }
      if (expense?.split.kind === "exact" || expense?.split.kind === "mixed") {
        setError("costSpecifiedShares");
        return;
      }
      if (expense?.split.kind === "equal" && minor < expense.split.friendIds.length) {
        setError("costNotEnoughForShares");
        return;
      }
      const item = snapshot.items[itemId];
      if (!expense && item?.place && !places.has(item.place.placeId)) {
        setError("costPlaceDetails");
        return;
      }
      busyRef.current = true;
      setBusy(true);
      setError(null);
      const date = expense ? expense.date : (item?.dayId ?? null);
      const conversion =
        expense && expense.currency === currency && !expense.conversion.stale
          ? {
              ...expense.conversion,
              amountMinor: revalueAtRate(minor, currency, tripCurrency, expense.conversion.rate),
            }
          : await convertExpense(minor, currency, tripCurrency, date);
      const next: Expense = expense
        ? { ...expense, amountMinor: minor, currency, conversion }
        : {
            id: crypto.randomUUID(),
            description: entryLabel,
            category: defaultExpenseCategory(
              item,
              item?.place ? places.get(item.place.placeId) : undefined,
            ),
            amountMinor: minor,
            currency,
            payerId: selectedFriendId,
            split: { kind: "payer" },
            itemId,
            date,
            followsItemDate: !optionOwners(snapshot.choices ?? [], itemId).length,
            conversion,
          };
      if (edit.save(next)) setDraft(null);
      else if (visibleControl.current) setError("expenseChanged");
      else report("expenseChanged");
    } catch (cause) {
      if (!visibleControl.current) return report("expenseSaveFailed");
      switch (cause instanceof Error ? cause.message : "") {
        case "Enter a decimal monetary amount":
          setError("costDecimalAmount");
          break;
        case "Too many digits for this currency":
          setError("costTooManyDigits");
          break;
        case "Money total exceeds the safe integer range":
          setError("costAmountTooLarge");
          break;
        case "Unsupported currency":
          setError("costUnsupportedCurrency");
          break;
        case "Exchange rate unavailable":
          setError("costExchangeRateUnavailable");
          break;
        case "Converted amount is below one minor unit":
          setError("costConvertedAmountTooSmall");
          break;
        case "This item already has an expense":
          setError("costItemHasExpense");
          break;
        case "Attached item no longer exists":
          setError("costItemUnavailable");
          break;
        case "Choose a trip currency before adding expenses":
          setError("costMissingCurrency");
          break;
        case "Choose a tripmate on this trip":
          setError("costChooseTripmate");
          break;
        case "Archived tripmates cannot be added as payers or split participants":
          setError("costArchivedTripmate");
          break;
        default:
          setError("costSaveFailed");
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <div ref={closing ? null : visibleControl} className={styles.wrap}>
      <div className="field">
        <span>{text("costLabel")}</span>
        <div className={styles.bar}>
          <CurrencyAmountInput
            className={styles.moneyInput}
            currencyId={`cost-currency-${itemId}`}
            amountId={`cost-amount-${itemId}`}
            currency={currency}
            amount={amount}
            currencyDisabled={!snapshot.currency || !selectedFriendId || busy || conflict}
            amountDisabled={!snapshot.currency || !selectedFriendId || busy}
            amountReadOnly={conflict}
            placeholder={text("costPlaceholder")}
            onCurrencyChange={(nextCurrency) => void save(edit(nextCurrency, amount))}
            onAmountChange={(value) => edit(currency, value)}
            onAmountBlur={() => {
              if (draft) void save(draft);
            }}
            onAmountKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
          />
          <button
            type="button"
            className={styles.action}
            aria-label={text("costDetails")}
            aria-haspopup="dialog"
            disabled={!snapshot.currency || !selectedFriendId || busy || conflict}
            onClick={() =>
              openCostDialog({
                kind: "details",
                edit: begin(),
                initialDescription: entryLabel,
                onSaved: discardDraft,
              })
            }
          >
            <Icon icon={slidersIcon} />
          </button>
          {expense ? (
            <button
              key={expense.id}
              type="button"
              className={`${styles.action} ${styles.dangerAction}`}
              aria-label={text("costClear")}
              disabled={!selectedFriendId || busy || conflict}
              onClick={() => {
                const edit = begin();
                const original = edit.original;
                if (
                  original &&
                  window.confirm(
                    text("costDeleteConfirm", {
                      amount: formatMoney(original.amountMinor, original.currency),
                    }),
                  )
                ) {
                  if (!edit.remove()) return setError("expenseChanged");
                  discardDraft();
                }
              }}
            >
              <Icon icon={trashIcon} />
            </button>
          ) : null}
        </div>
      </div>
      {!snapshot.currency ? (
        <span className={styles.error}>{text("costMissingCurrency")}</span>
      ) : null}
      {!selectedFriendId && snapshot.currency ? (
        <span className={styles.error}>{text("costMissingIdentity")}</span>
      ) : null}
      {conflict ? (
        <>
          <span className={styles.error} role="alert">
            {text("expenseChanged")}
          </span>
          <button type="button" className="ghost-button" disabled={busy} onClick={discardDraft}>
            {text("costUseLatest")}
          </button>
        </>
      ) : error ? (
        <span className={styles.error} role="alert">
          {text(error)}
        </span>
      ) : null}
    </div>
  );
}
