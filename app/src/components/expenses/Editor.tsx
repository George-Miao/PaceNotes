import { Dialog } from "@base-ui/react/dialog";
import { Icon } from "@iconify/react";
import trashIcon from "@iconify-icons/lucide/trash-2";
import { useEffect, useMemo, useRef, useState } from "react";
import { Dropdown, type DropdownOption } from "~/components/ui/Dropdown";
import { Modal } from "~/components/ui/Modal";
import modalStyles from "~/components/ui/Modal.module.css";
import type { ExpenseEdit } from "~/features/collaboration/document";
import { defaultExpenseCategory } from "~/features/expense/category";
import { convertExpense } from "~/features/expense/exchange.functions";
import type { Expense, ExpenseCategory, Friend, Split } from "~/features/expense/model";
import { currencyDigits, formatMoney, revalueAtRate } from "~/features/expense/money";
import type { GooglePlaceView } from "~/features/google/google";
import { optionOwners } from "~/features/trip/alternatives";
import { useTripText, useUiLanguage } from "~/features/trip/language";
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
  edit: ExpenseEdit;
  snapshot: TripSnapshot;
  places: ReadonlyMap<string, GooglePlaceView>;
  selectedFriendId: string | null;
  onClose: () => void;
  onSaved?: () => void;
  initialDescription?: string;
};

export function ExpenseEditor({
  edit: initialEdit,
  snapshot,
  places,
  selectedFriendId,
  onClose,
  onSaved,
  initialDescription,
}: ExpenseEditorProps) {
  const modal = useRef<Dialog.Root.Actions>(null);
  const [edit, setEdit] = useState(initialEdit);
  const { original: expense, entryId: initialItemId, tripCurrency: currency } = edit;
  const [conflict, setConflict] = useState(false);
  const addingFromEntry = initialItemId !== null && expense === null;
  const text = useTripText();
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
  const [draftItem, setDraftItem] = useState(() =>
    draft.itemId ? snapshot.items[draft.itemId] : undefined,
  );
  const [openingFriends] = useState(snapshot.friends);
  const [categoryEdited, setCategoryEdited] = useState(Boolean(expense));
  const [payerEdited, setPayerEdited] = useState(false);
  const [splitEdited, setSplitEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sameRecord = edit.isCurrent();
  const current = sameRecord && expense ? snapshot.expenses[expense.id] : undefined;
  const lostEntry =
    initialItemId &&
    (expense
      ? current?.itemId !== initialItemId
      : Object.values(snapshot.expenses).some((other) => other.itemId === initialItemId));
  const blocked = !busy && (conflict || !sameRecord || !!lostEntry || (!!expense && !current));
  useEffect(() => {
    if (expense || busy || blocked || categoryEdited || !draft.itemId) return;
    const item = snapshot.items[draft.itemId];
    const place = item?.place ? places.get(item.place.placeId) : undefined;
    if (item?.place && !place) return;
    const category = defaultExpenseCategory(item, place);
    setDraft((current) => (current.category === category ? current : { ...current, category }));
  }, [expense, busy, blocked, categoryEdited, draft.itemId, places, snapshot.items]);
  const active = Object.values(snapshot.friends)
    .filter((friend) => !friend.archived)
    .sort((a, b) => a.name.localeCompare(b.name));
  // Untouched splits follow the live record. Only an edited split can add a participant.
  const addsParticipant = (id: string) => {
    if (!splitEdited) return false;
    const split = current?.split;
    if (!split || split.kind === "payer") return true;
    return split.kind === "exact"
      ? !Object.hasOwn(split.shares, id)
      : !split.friendIds.includes(id);
  };
  const selected = draft.splitKind === "shared" ? draft.participants : [];
  const participants = new Map<string, Friend | undefined>();
  for (const friend of active) participants.set(friend.id, friend);
  for (const id of selected) {
    if (!participants.has(id)) participants.set(id, snapshot.friends[id]);
  }
  // An untouched payer follows the live record, even when its old tripmate was removed.
  const payerId = !blocked && !payerEdited && current ? current.payerId : draft.payerId;
  const historicPayer = current ? snapshot.friends[current.payerId] : undefined;
  const payer = snapshot.friends[payerId];
  const payers = [...active, ...(historicPayer?.archived ? [historicPayer] : [])];
  if (payer?.archived && payer !== historicPayer) payers.push(payer);
  const payerOptions = expenseFriendOptions(payers, text);
  if (payerId && !payer) {
    payerOptions.push({
      value: payerId,
      label: openingFriends[payerId]?.name ?? text("expenseUnknownTripmate"),
      disabled: true,
    });
  }
  const participantIssue =
    (payerId && !payer) || selected.some((id) => !snapshot.friends[id] && addsParticipant(id))
      ? "costChooseTripmate"
      : (payer?.archived && payer !== historicPayer) ||
          selected.some((id) => snapshot.friends[id]?.archived && addsParticipant(id))
        ? "costArchivedTripmate"
        : null;
  // Keep the selected option available even when the trip changes during conversion.
  const locked = busy || blocked;
  const linkedItem = locked ? draftItem : draft.itemId ? snapshot.items[draft.itemId] : null;
  const linkedPlace = linkedItem?.place ? places.get(linkedItem.place.placeId) : undefined;
  const showAttachment = !addingFromEntry || blocked;
  const itemOptions: DropdownOption[] = !showAttachment
    ? []
    : [
        { value: "", label: text("expenseNoItemAttachLater") },
        ...(locked ? [draftItem] : snapshot.order.map((id) => snapshot.items[id]))
          .filter((item): item is NonNullable<typeof item> => item !== undefined)
          .map((item) => {
            const occupied =
              !locked &&
              Object.values(snapshot.expenses).some(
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
    locked ? null : amount,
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
        setError(
          text("expenseSharesExceedAmount", { amount: formatMoney(amount, draft.currency) }),
        );
        return;
      }
      if (!unspecified && total !== BigInt(amount)) {
        setError(text("expenseSharesMustTotal", { amount: formatMoney(amount, draft.currency) }));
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
    setDraftItem(linkedItem ?? undefined);
    setBusy(true);
    let saved = false;
    try {
      const sameRate = expense && expense.currency === draft.currency && expense.date === date;
      const conversion =
        sameRate && amount === expense.amountMinor
          ? expense.conversion
          : draft.currency === currency
            ? identityConversion(amount, date)
            : sameRate && !expense.conversion.stale
              ? {
                  ...expense.conversion,
                  amountMinor: revalueAtRate(
                    amount,
                    draft.currency,
                    currency,
                    expense.conversion.rate,
                  ),
                }
              : await convertExpense(amount, draft.currency, currency, date);
      const next: Expense = {
        id: expense?.id ?? crypto.randomUUID(),
        description: draft.description.trim(),
        category:
          expense || categoryEdited
            ? draft.category
            : defaultExpenseCategory(linkedItem ?? undefined, linkedPlace),
        amountMinor: amount,
        currency: draft.currency,
        payerId: draft.payerId,
        split,
        itemId: draft.itemId,
        date,
        followsItemDate: draft.itemId !== null && draft.followsItemDate,
        conversion,
      };
      saved = edit.save(next, { payer: payerEdited, split: splitEdited });
      if (saved) {
        onSaved?.();
        modal.current?.close();
      } else {
        setConflict(true);
      }
    } catch {
      setError(text("expenseSaveFailed"));
    } finally {
      if (!saved) setBusy(false);
    }
  };
  const remove = () => {
    if (!expense || !window.confirm(text("expenseDeleteConfirm"))) return;
    try {
      if (!edit.remove()) {
        setConflict(true);
        return;
      }
      onSaved?.();
      onClose();
    } catch {
      setError(text("expenseSaveFailed"));
    }
  };
  const title = text(expense ? "expenseEditExpense" : "expenseAddExpense");
  const form = (
    <form
      className={modalStyles.form}
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy && !blocked && !participantIssue) void save();
      }}
    >
      {blocked ? (
        <p role="alert" className={styles.warning}>
          {text("expenseChanged")} {text("expenseUnsavedDraft")}
        </p>
      ) : null}
      <div className={styles.formGrid}>
        <label className="field">
          <span>{text("expenseDescriptionOptional")}</span>
          <input
            maxLength={500}
            disabled={busy}
            readOnly={blocked}
            value={draft.description}
            onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            placeholder={text("expenseDescriptionPlaceholder")}
          />
        </label>
        <div className="field">
          <label htmlFor="expense-category">{text("expenseCategory")}</label>
          <Dropdown
            id="expense-category"
            disabled={locked}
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
            currencyDisabled={locked}
            amountDisabled={busy}
            amountReadOnly={blocked}
            required
            onCurrencyChange={setCurrency}
            onAmountChange={(value) => setDraft((current) => ({ ...current, amount: value }))}
            placeholder={`0${currencyDigits(draft.currency) ? ".00" : ""}`}
            preview={conversionPreview}
          />
        </div>
        <div className={showAttachment ? "field" : `field ${styles.entryPayer}`}>
          <span>{text("expensePaidBy")}</span>
          <Dropdown
            label={text("expensePaidBy")}
            required
            value={payerId}
            disabled={locked}
            options={payerOptions}
            onChange={(value) => {
              setError("");
              setPayerEdited(true);
              setDraft({ ...draft, payerId: value });
            }}
          />
        </div>
        {showAttachment ? (
          <>
            <label className="field">
              <span>{text("expenseDateOptional")}</span>
              <input
                type="date"
                disabled={busy || Boolean(draft.itemId && draft.followsItemDate)}
                readOnly={blocked}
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
                disabled={locked}
                value={draft.itemId ?? ""}
                options={itemOptions}
                onChange={(value) => {
                  const itemId = value || null;
                  const item = itemId ? snapshot.items[itemId] : undefined;
                  setEdit(edit.selectItem(itemId));
                  setDraftItem(item);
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
                  disabled={locked}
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
        setDraft={(next) => {
          setError("");
          setSplitEdited(true);
          setDraft(next);
        }}
        participants={participants}
        openingFriends={openingFriends}
        amount={amount}
        disabled={busy}
        readOnly={blocked}
      />
      {!blocked && (participantIssue || error) ? (
        <p role="alert" className="field-error">
          {participantIssue ? text(participantIssue) : error}
        </p>
      ) : null}
      <div className={modalStyles.actions}>
        {expense && !blocked ? (
          <button
            type="button"
            className="ghost-button danger-ghost"
            onClick={remove}
            disabled={busy}
          >
            <Icon icon={trashIcon} aria-hidden="true" /> {text("delete")}
          </button>
        ) : null}
        <span className={styles.actionSpacer} />
        <Dialog.Close className="ghost-button" disabled={busy}>
          {text(blocked ? "expenseClose" : "cancel")}
        </Dialog.Close>
        {!blocked ? (
          <button type="submit" className="primary-button" disabled={busy || !!participantIssue}>
            {text(busy ? "expenseSaving" : "expenseSaveExpense")}
          </button>
        ) : null}
      </div>
    </form>
  );
  return (
    <Modal title={title} actionsRef={modal} canDismiss={() => !busy} onClose={onClose} wide>
      {form}
    </Modal>
  );
}
