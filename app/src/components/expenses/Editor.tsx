import { Dialog } from "@base-ui/react/dialog";
import { Icon } from "@iconify/react";
import trashIcon from "@iconify-icons/lucide/trash-2";
import { useEffect, useMemo, useRef, useState } from "react";
import type * as Y from "yjs";
import { Dropdown, type DropdownOption } from "~/components/ui/Dropdown";
import { FieldError } from "~/components/ui/FieldError";
import { Modal } from "~/components/ui/Modal";
import modalStyles from "~/components/ui/Modal.module.css";
import { removeExpense, upsertExpense } from "~/features/collaboration/document";
import { defaultExpenseCategory } from "~/features/expense/category";
import { convertExpense } from "~/features/expense/exchange.functions";
import type { Expense, ExpenseCategory, Split } from "~/features/expense/model";
import { currencyDigits, revalueAtRate } from "~/features/expense/money";
import { useAmountVisibility } from "~/features/expense/visibility";
import type { GooglePlaceView } from "~/features/google/google";
import { useGooglePlaceViews } from "~/features/google/use-place-views";
import { optionOwners } from "~/features/trip/alternatives";
import { useTripLanguage, useTripText, useUiLanguage } from "~/features/trip/language";
import type { TripSnapshot } from "~/features/trip/model";
import { CurrencyAmountInput } from "./CurrencyAmountInput";
import { initialExpenseDraft } from "./expense-draft";
import {
  categoryOptions,
  expenseFriendOptions,
  formatExpenseDate,
  identityConversion,
  parsedAmount,
} from "./helpers";
import { ExpenseSplitFields } from "./SplitFields";
import { useConversionPreview } from "./useConversionPreview";
import styles from "./Workspace.module.css";

export type ExpenseEditorProps = {
  document: Y.Doc;
  snapshot: TripSnapshot;
  places: ReadonlyMap<string, GooglePlaceView>;
  selectedFriendId: string | null;
  expense: Expense | null;
  onClose: () => void;
  initialItemId?: string | null;
  initialDescription?: string;
  fromEntry?: boolean;
};

export function ExpenseEditor({
  document,
  snapshot,
  places,
  selectedFriendId,
  expense,
  onClose,
  initialItemId = null,
  initialDescription,
  fromEntry = false,
}: ExpenseEditorProps) {
  const modal = useRef<Dialog.Root.Actions>(null);
  const addingFromEntry = fromEntry && expense === null;
  const text = useTripText();
  const { visible, formatAmount } = useAmountVisibility();
  const language = useUiLanguage();
  const itemDateFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(language, {
        year: "numeric",
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      }),
    [language],
  );
  const categoryChoices = categoryOptions(text);
  const [draft, setDraft] = useState(() =>
    initialExpenseDraft(
      snapshot,
      places,
      expense,
      selectedFriendId,
      initialItemId,
      initialDescription,
    ),
  );
  const [categoryEdited, setCategoryEdited] = useState(Boolean(expense));
  const linkedItem = draft.itemId ? snapshot.items[draft.itemId] : undefined;
  const placeId = linkedItem?.place?.placeId;
  const { places: linkedPlaces } = useGooglePlaceViews(
    !categoryEdited && placeId && !places.has(placeId) ? [placeId] : [],
    useTripLanguage(),
  );
  const linkedPlace = placeId ? (places.get(placeId) ?? linkedPlaces.get(placeId)) : undefined;
  useEffect(() => {
    if (categoryEdited || !linkedItem || (linkedItem.place && !linkedPlace)) return;
    const category = defaultExpenseCategory(linkedItem, linkedPlace);
    setDraft((current) => (current.category === category ? current : { ...current, category }));
  }, [categoryEdited, linkedItem, linkedPlace]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<
    | string
    | {
        key: "expenseSharesExceedAmount" | "expenseSharesMustTotal";
        amount: number;
        currency: string;
      }
  >("");
  const currency = snapshot.currency ?? "USD";
  const active = Object.values(snapshot.friends)
    .filter((friend) => !friend.archived)
    .sort((a, b) => a.name.localeCompare(b.name));
  const existingParticipants =
    expense?.split.kind === "equal" || expense?.split.kind === "mixed"
      ? expense.split.friendIds
      : expense?.split.kind === "exact"
        ? Object.keys(expense.split.shares)
        : [];
  const participants = [
    ...active,
    ...existingParticipants.flatMap((id) => {
      const friend = snapshot.friends[id];
      return friend?.archived ? [friend] : [];
    }),
  ];
  const historicPayer = expense ? snapshot.friends[expense.payerId] : undefined;
  const payers = [...active, ...(historicPayer?.archived ? [historicPayer] : [])];
  const itemOptions: DropdownOption[] = addingFromEntry
    ? []
    : [
        { value: "", label: text("expenseNoItemAttachLater") },
        ...snapshot.order
          .map((id) => snapshot.items[id])
          .filter((item): item is NonNullable<typeof item> => item !== undefined)
          .map((item) => {
            const occupied = Object.values(snapshot.expenses).some(
              (other) => other.id !== expense?.id && other.itemId === item.id,
            );
            const title = item.title || text(item.type);
            const label = item.dayId
              ? text("expenseItemWithDate", {
                  title,
                  date: formatExpenseDate(item.dayId, itemDateFormat),
                })
              : title;
            return {
              value: item.id,
              label: occupied ? text("expenseItemAlreadyLinked", { label }) : label,
              disabled: occupied,
            };
          }),
      ];
  const amount = parsedAmount(draft.amount, draft.currency);
  const setCurrency = (next: string) =>
    setDraft((current) => ({ ...current, currency: next, amount: "", shares: {} }));
  const conversionDate =
    draft.followsItemDate && draft.itemId ? (linkedItem?.dayId ?? null) : draft.date;
  const conversionPreview = useConversionPreview(
    expense,
    visible ? amount : null,
    draft.currency,
    currency,
    conversionDate,
  );
  const save = async () => {
    setError("");
    if (
      !expense &&
      (!selectedFriendId ||
        snapshot.friends[selectedFriendId]?.archived ||
        !snapshot.friends[selectedFriendId])
    ) {
      setError(text("expenseChooseIdentity"));
      return;
    }
    if (!amount || amount <= 0) {
      setError(text("expenseEnterPositiveAmount"));
      return;
    }
    if (!draft.payerId) {
      setError(text("expenseChoosePayer"));
      return;
    }
    if (draft.date && !/^\d{4}-\d{2}-\d{2}$/.test(draft.date)) {
      setError(text("expenseChooseValidDate"));
      return;
    }
    if (draft.itemId && !linkedItem) {
      setError(text(addingFromEntry ? "expenseEntryItemUnavailable" : "expenseItemUnavailable"));
      return;
    }
    if (!expense && !categoryEdited && linkedItem?.place && !linkedPlace) {
      setError(text("expenseWaitForPlaceDetails"));
      return;
    }
    if (draft.splitKind !== "payer" && draft.participants.length === 0) {
      setError(text("expenseSelectTripmateForSplit"));
      return;
    }
    const shares: Record<string, number> = {};
    if (draft.splitKind === "shared") {
      for (const id of draft.participants) {
        const value = draft.shares[id] ?? "";
        if (!value.trim()) continue;
        const share = parsedAmount(value, draft.currency);
        if (!share || share <= 0) {
          setError(text("expenseEnterPositiveShare"));
          return;
        }
        shares[id] = share;
      }
      const total = Object.values(shares).reduce((sum, value) => sum + BigInt(value), 0n);
      const unspecified = draft.participants.length - Object.keys(shares).length;
      if (total > BigInt(amount)) {
        setError({ key: "expenseSharesExceedAmount", amount, currency: draft.currency });
        return;
      }
      if (!unspecified && total !== BigInt(amount)) {
        setError({ key: "expenseSharesMustTotal", amount, currency: draft.currency });
        return;
      }
      if (BigInt(amount) - total < BigInt(unspecified)) {
        setError(text("expenseNotEnoughForShares"));
        return;
      }
    }
    const specifiedCount = Object.keys(shares).length;
    const split: Split =
      draft.splitKind === "payer"
        ? { kind: "payer" }
        : specifiedCount === 0
          ? { kind: "equal", friendIds: draft.participants }
          : specifiedCount === draft.participants.length
            ? { kind: "exact", shares }
            : { kind: "mixed", friendIds: draft.participants, shares };
    const date = draft.followsItemDate && draft.itemId ? (linkedItem?.dayId ?? null) : draft.date;
    setBusy(true);
    try {
      const conversion =
        draft.currency === currency
          ? identityConversion(amount, date)
          : expense &&
              !expense.conversion.stale &&
              expense.currency === draft.currency &&
              expense.date === date
            ? amount === expense.amountMinor
              ? expense.conversion
              : {
                  ...expense.conversion,
                  amountMinor: revalueAtRate(
                    amount,
                    draft.currency,
                    currency,
                    expense.conversion.rate,
                  ),
                }
            : await convertExpense(amount, draft.currency, currency, date);
      // Disconnecting closes the editor while a conversion may still be in flight.
      if (!modal.current) return;
      const next: Expense = {
        id: expense?.id ?? crypto.randomUUID(),
        description: draft.description.trim(),
        category:
          expense || categoryEdited
            ? draft.category
            : defaultExpenseCategory(linkedItem, linkedPlace),
        amountMinor: amount,
        currency: draft.currency,
        payerId: draft.payerId,
        split,
        itemId: draft.itemId,
        date,
        followsItemDate: draft.itemId !== null && draft.followsItemDate,
        conversion,
      };
      upsertExpense(document, next, currency);
      modal.current.close();
    } catch {
      setError(text("expenseSaveFailed"));
    } finally {
      setBusy(false);
    }
  };
  const remove = () => {
    if (!expense || !window.confirm(text("expenseDeleteConfirm"))) return;
    try {
      removeExpense(document, expense.id);
      onClose();
    } catch {
      setError(text("expenseSaveFailed"));
    }
  };
  if (!snapshot.currency) {
    return <p role="alert">{text("expenseChooseCurrencyBeforeEditing")}</p>;
  }
  const form = (
    <form
      className={modalStyles.form}
      onSubmit={(event) => {
        event.preventDefault();
        if (visible && !busy) void save();
      }}
    >
      <div className={styles.formGrid}>
        <label className="field">
          <span>{text("expenseDescriptionOptional")}</span>
          <input
            maxLength={500}
            value={draft.description}
            onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            placeholder={text("expenseDescriptionPlaceholder")}
          />
        </label>
        <div className="field">
          <label htmlFor="expense-category">{text("expenseCategory")}</label>
          <Dropdown
            id="expense-category"
            label={text("expenseCategory")}
            value={draft.category}
            options={categoryChoices}
            onChange={(value) => {
              setCategoryEdited(true);
              setDraft({ ...draft, category: value as ExpenseCategory });
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="expense-amount">{text("expenseAmount")}</label>
          <CurrencyAmountInput
            currencyId="expense-currency"
            amountId="expense-amount"
            currency={draft.currency}
            amount={draft.amount}
            required
            onCurrencyChange={setCurrency}
            onAmountChange={(value) => setDraft((current) => ({ ...current, amount: value }))}
            placeholder={`0${currencyDigits(draft.currency) ? ".00" : ""}`}
            preview={conversionPreview}
          />
        </div>
        <div className={addingFromEntry ? `field ${styles.entryPayer}` : "field"}>
          <span>{text("expensePaidBy")}</span>
          <Dropdown
            label={text("expensePaidBy")}
            required
            value={draft.payerId}
            options={expenseFriendOptions(payers, text)}
            onChange={(value) => setDraft({ ...draft, payerId: value })}
          />
        </div>
        {!addingFromEntry ? (
          <>
            <label className="field">
              <span>{text("expenseDateOptional")}</span>
              <input
                type="date"
                disabled={Boolean(draft.itemId && draft.followsItemDate)}
                value={
                  draft.itemId && draft.followsItemDate
                    ? (linkedItem?.dayId ?? "")
                    : (draft.date ?? "")
                }
                onChange={(event) => setDraft({ ...draft, date: event.target.value || null })}
              />
            </label>
            <div className="field">
              <span>{text("expenseItineraryItemOptional")}</span>
              <Dropdown
                label={text("expenseItineraryItemOptional")}
                value={draft.itemId ?? ""}
                options={itemOptions}
                onChange={(value) => {
                  const itemId = value || null;
                  const item = itemId ? snapshot.items[itemId] : null;
                  setDraft({
                    ...draft,
                    itemId,
                    category:
                      itemId && !categoryEdited
                        ? defaultExpenseCategory(
                            item ?? undefined,
                            item?.place ? places.get(item.place.placeId) : undefined,
                          )
                        : draft.category,
                    followsItemDate: Boolean(
                      itemId && !optionOwners(snapshot.choices ?? [], itemId).length,
                    ),
                    date: itemId
                      ? (item?.dayId ?? null)
                      : draft.followsItemDate
                        ? null
                        : draft.date,
                  });
                }}
              />
            </div>
            {draft.itemId && !optionOwners(snapshot.choices ?? [], draft.itemId).length ? (
              <label className={`${styles.checkbox} ${styles.followDate}`}>
                <input
                  type="checkbox"
                  checked={draft.followsItemDate}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      followsItemDate: event.target.checked,
                      date: event.target.checked ? (linkedItem?.dayId ?? null) : draft.date,
                    })
                  }
                />{" "}
                {text("expenseFollowItemDate")}
              </label>
            ) : null}
          </>
        ) : null}
      </div>
      <ExpenseSplitFields
        draft={draft}
        setDraft={setDraft}
        participants={participants}
        amount={amount}
      />
      {error ? (
        <FieldError>
          {typeof error === "string"
            ? error
            : text(error.key, { amount: formatAmount(error.amount, error.currency) })}
        </FieldError>
      ) : null}
      <div className={modalStyles.actions}>
        {expense ? (
          <button
            type="button"
            className="ghost-button danger-ghost"
            onClick={remove}
            disabled={busy || !visible}
          >
            <Icon icon={trashIcon} aria-hidden="true" /> {text("delete")}
          </button>
        ) : null}
        <span className={styles.actionSpacer} />
        <Dialog.Close className="ghost-button" disabled={busy}>
          {text("cancel")}
        </Dialog.Close>
        <button type="submit" className="primary-button" disabled={busy || !visible}>
          {text(busy ? "expenseSaving" : "expenseSaveExpense")}
        </button>
      </div>
    </form>
  );
  return (
    <Modal
      title={text(expense ? "expenseEditExpense" : "expenseAddExpense")}
      actionsRef={modal}
      canDismiss={() => !busy}
      onClose={onClose}
      wide
    >
      {form}
    </Modal>
  );
}
