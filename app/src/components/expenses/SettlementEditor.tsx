import { Dialog } from "@base-ui/react/dialog";
import { Icon } from "@iconify/react";
import trashIcon from "@iconify-icons/lucide/trash-2";
import { useMemo, useRef, useState } from "react";
import type * as Y from "yjs";
import { Dropdown } from "~/components/ui/Dropdown";
import { Modal } from "~/components/ui/Modal";
import modalStyles from "~/components/ui/Modal.module.css";
import { readTripDocument, removeSettlement } from "~/features/collaboration/document";
import type { Settlement } from "~/features/expense/model";
import {
  formatMoney,
  hasStaleConversions,
  isMoneyInput,
  outstandingDebt,
} from "~/features/expense/money";
import { changePayment, type PaymentReceipt } from "~/features/expense/payment.functions";
import { beginPayment } from "~/features/expense/payment-history";
import { useTripText } from "~/features/trip/language";
import type { TripSnapshot } from "~/features/trip/model";
import { CurrencyDropdown } from "./CurrencyDropdown";
import { expenseFriendOptions, inputAmount, parsedAmount } from "./helpers";
import styles from "./Workspace.module.css";

function paymentHistoryAction(
  tripId: string,
  tripCurrency: string,
  receipt: PaymentReceipt,
  text: (
    key: "expenseOverpaymentError" | "expenseExchangeRatesRefreshing" | "expenseSaveFailed",
    values?: Record<string, string | number>,
  ) => string,
) {
  return async (kind: "undo" | "redo"): Promise<"applied" | "discard" | "retry"> => {
    const send = (acknowledgeOverpayment: boolean) =>
      changePayment({
        data: { tripId, tripCurrency, acknowledgeOverpayment, action: { kind, receipt } },
      });
    try {
      let result = await send(false);
      if (result.status === "overpayment") {
        const amount = formatMoney(result.outstanding, tripCurrency);
        if (!window.confirm(text("expenseOverpaymentError", { amount }))) return "retry";
        result = await send(true);
      }
      if (result.status === "saved") return "applied";
      if (result.status === "stale") {
        window.alert(text("expenseExchangeRatesRefreshing"));
        return "retry";
      }
      window.alert(text("expenseSaveFailed"));
      return "discard";
    } catch {
      window.alert(text("expenseSaveFailed"));
      return "retry";
    }
  };
}

export function SettlementEditor({
  document,
  snapshot,
  settlement,
  fromId,
  toId,
  amountMinor,
  onClose,
}: {
  document: Y.Doc;
  snapshot: TripSnapshot;
  settlement: Settlement | null;
  fromId: string | undefined;
  toId: string | undefined;
  amountMinor: number | undefined;
  onClose: () => void;
}) {
  const text = useTripText();
  const currency = snapshot.currency ?? "USD";
  const friends = Object.values(snapshot.friends).sort((a, b) => a.name.localeCompare(b.name));
  const friendOptions = expenseFriendOptions(friends, text);
  const [from, setFrom] = useState(settlement?.fromId ?? fromId ?? friends[0]?.id ?? "");
  const [to, setTo] = useState(
    settlement?.toId ?? toId ?? friends.find((friend) => friend.id !== from)?.id ?? "",
  );
  const [money, setMoney] = useState(settlement?.currency ?? currency);
  const [amount, setAmount] = useState(
    settlement
      ? inputAmount(settlement.amountMinor, settlement.currency)
      : amountMinor
        ? inputAmount(amountMinor, currency)
        : "",
  );
  const [id] = useState(() => settlement?.id ?? crypto.randomUUID());
  const [note, setNote] = useState(settlement?.note ?? "");
  const modal = useRef<Dialog.Root.Actions>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [overpayPrompt, setOverpayPrompt] = useState(false);
  const [overpayAcknowledged, setOverpayAcknowledged] = useState(false);
  const [conflict, setConflict] = useState(false);
  const changed = useMemo(
    () =>
      conflict ||
      (settlement !== null &&
        JSON.stringify(snapshot.settlements[settlement.id]) !== JSON.stringify(settlement)),
    [conflict, settlement, snapshot.settlements],
  );
  const stale = useMemo(() => hasStaleConversions(snapshot), [snapshot]);
  const outstanding = useMemo(
    () => (stale || changed ? null : outstandingDebt(snapshot, from, to, settlement?.id)),
    [stale, changed, snapshot, from, to, settlement?.id],
  );
  const entered = parsedAmount(amount, money);
  const knownConverted =
    money === currency
      ? entered
      : settlement?.conversion &&
          settlement.currency === money &&
          settlement.amountMinor === entered
        ? settlement.conversion.amountMinor
        : null;
  const overpay = outstanding !== null && knownConverted !== null && knownConverted > outstanding;
  const save = async () => {
    setError("");
    if (!from || !to || from === to) {
      setError(text("expenseChooseDifferentTripmates"));
      return;
    }
    if (!entered || entered <= 0) {
      setError(text("expenseEnterPositivePayment"));
      return;
    }
    if (stale || changed) return;
    const record = beginPayment(document);
    setBusy(true);
    let saved = false;
    try {
      const result = await changePayment({
        data: {
          tripId: snapshot.id,
          tripCurrency: currency,
          acknowledgeOverpayment: (overpay || overpayPrompt) && overpayAcknowledged,
          action: {
            kind: "save",
            expected: settlement,
            payment: {
              id,
              fromId: from,
              toId: to,
              amountMinor: entered,
              currency: money,
              note: note.trim(),
            },
          },
        },
      });
      if (result.status === "overpayment") {
        setError(
          text("expenseOverpaymentError", { amount: formatMoney(result.outstanding, currency) }),
        );
        setOverpayPrompt(true);
        return;
      }
      if (result.status === "stale") {
        setError(text("expenseExchangeRatesRefreshing"));
        return;
      }
      if (result.status === "conflict") {
        setConflict(true);
        return;
      }
      if (JSON.stringify(result.receipt.after) !== JSON.stringify(settlement)) {
        record(paymentHistoryAction(snapshot.id, currency, result.receipt, text));
      }
      saved = true;
      modal.current?.close();
    } catch {
      setError(text("expenseSaveFailed"));
    } finally {
      if (!saved) setBusy(false);
    }
  };
  const remove = () => {
    if (!settlement || !window.confirm(text("expenseDeletePaymentConfirm"))) return;
    try {
      if (
        JSON.stringify(readTripDocument(document).settlements[id]) !== JSON.stringify(settlement)
      ) {
        setConflict(true);
        return;
      }
      removeSettlement(document, settlement.id);
      setBusy(true);
      modal.current?.close();
    } catch {
      setError(text("expenseSaveFailed"));
    }
  };
  if (!snapshot.currency) {
    return <p role="alert">{text("expenseChooseCurrencyBeforePayment")}</p>;
  }
  if (changed && !busy) {
    return (
      <Modal
        title={text(settlement ? "expenseEditSettlement" : "expenseRecordSettlement")}
        onClose={onClose}
      >
        <p role="alert" className={styles.warning}>
          {text("expensePaymentChanged")}
        </p>
        <div className={modalStyles.actions}>
          <Dialog.Close className="secondary-button">{text("expenseClose")}</Dialog.Close>
        </div>
      </Modal>
    );
  }
  return (
    <Modal
      title={text(settlement ? "expenseEditSettlement" : "expenseRecordSettlement")}
      actionsRef={modal}
      canDismiss={() => !busy}
      onClose={onClose}
    >
      <form
        className={modalStyles.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) void save();
        }}
      >
        <p className={styles.helper}>{text("expensePaymentHelper")}</p>
        <div className={styles.formGrid}>
          <div className="field">
            <span>{text("from")}</span>
            <Dropdown
              label={text("from")}
              required
              disabled={busy}
              value={from}
              options={friendOptions}
              onChange={(value) => {
                setFrom(value);
                setOverpayPrompt(false);
                setOverpayAcknowledged(false);
              }}
            />
          </div>
          <div className="field">
            <span>{text("to")}</span>
            <Dropdown
              label={text("to")}
              required
              disabled={busy}
              value={to}
              options={friendOptions}
              onChange={(value) => {
                setTo(value);
                setOverpayPrompt(false);
                setOverpayAcknowledged(false);
              }}
            />
          </div>
          <label className="field">
            <span>{text("expenseAmountPaid")}</span>
            <input
              required
              disabled={busy}
              inputMode="decimal"
              value={amount}
              onChange={(event) => {
                const value = event.target.value;
                if (!isMoneyInput(value, money)) return;
                setAmount(value);
                setOverpayPrompt(false);
                setOverpayAcknowledged(false);
              }}
            />
          </label>
          <div className="field">
            <span>{text("expenseCurrencyPaid")}</span>
            <CurrencyDropdown
              label={text("expenseCurrencyPaid")}
              disabled={busy}
              value={money}
              onChange={(value) => {
                setMoney(value);
                setAmount("");
                setOverpayPrompt(false);
                setOverpayAcknowledged(false);
              }}
            />
          </div>
        </div>
        {stale ? (
          <p role="status" className={styles.warning}>
            {text("expenseExchangeRatesRefreshing")}
          </p>
        ) : outstanding !== null ? (
          <p className={styles.fieldHint}>
            {text("expenseRemainingDebt", { amount: formatMoney(outstanding, currency), currency })}
          </p>
        ) : null}
        {overpay ? <p className={styles.warning}>{text("expenseOverpaymentWarning")}</p> : null}
        {!stale && (overpay || overpayPrompt) ? (
          <label className={styles.checkbox}>
            <input
              type="checkbox"
              disabled={busy}
              checked={overpayAcknowledged}
              onChange={(event) => setOverpayAcknowledged(event.target.checked)}
            />{" "}
            {text("expenseAcknowledgeOverpayment")}
          </label>
        ) : null}
        <label className="field">
          <span>{text("expenseNoteOptional")}</span>
          <input
            maxLength={500}
            disabled={busy}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder={text("expenseNotePlaceholder")}
          />
        </label>
        {error ? (
          <p role="alert" className="field-error">
            {error}
          </p>
        ) : null}
        <div className={modalStyles.actions}>
          {settlement ? (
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
            {text("cancel")}
          </Dialog.Close>
          <button type="submit" className="primary-button" disabled={busy || stale || !entered}>
            {text(busy ? "expenseSaving" : "expenseRecordPayment")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
