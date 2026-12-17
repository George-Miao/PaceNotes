import { Dialog } from "@base-ui/react/dialog";
import { Menu } from "@base-ui/react/menu";
import { Icon } from "@iconify/react";
import arrowRightIcon from "@iconify-icons/lucide/arrow-right";
import chartPieIcon from "@iconify-icons/lucide/chart-pie";
import downloadIcon from "@iconify-icons/lucide/download";
import plusIcon from "@iconify-icons/lucide/plus";
import walletIcon from "@iconify-icons/lucide/wallet";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type * as Y from "yjs";
import { FriendName } from "~/components/tripmates/FriendName";
import { Modal } from "~/components/ui/Modal";
import modalStyles from "~/components/ui/Modal.module.css";
import {
  beginExpenseEdit,
  type ExpenseEdit,
  setTripCurrency,
} from "~/features/collaboration/document";
import { exportExpensesCsv } from "~/features/expense/expense-csv";
import type { ExpenseCategory, Settlement } from "~/features/expense/model";
import {
  balances,
  browserCurrency,
  categoryTotals,
  hasStaleConversions,
  suggestSettlements,
} from "~/features/expense/money";
import type { GooglePlaceView } from "~/features/google/google";
import { useTripText, useUiLanguage } from "~/features/trip/language";
import type { TripSnapshot } from "~/features/trip/model";
import { CurrencyDropdown } from "./CurrencyDropdown";
import { ExpenseEditor } from "./Editor";
import { categoryIcons, categoryLabel, MoneyDisplay } from "./helpers";
import { ExpenseLedger } from "./Ledger";
import { SettlementEditor } from "./SettlementEditor";
import styles from "./Workspace.module.css";

type Props = {
  document: Y.Doc;
  snapshot: TripSnapshot;
  places: ReadonlyMap<string, GooglePlaceView>;
  selectedFriendId: string | null;
  onOpenItem: (id: string) => void;
  focusExpenseId: string | null;
  onFocusExpense: (id: string | null) => void;
};

type DialogState =
  | { kind: "categories" | "currency" | "settleUp" | "unavailable" }
  | { kind: "expense"; edit: ExpenseEdit }
  | {
      kind: "settlement";
      settlement: Settlement | null;
      fromId?: string;
      toId?: string;
      amountMinor?: number;
    };

function FriendById({ snapshot, id }: { snapshot: TripSnapshot; id: string }) {
  const text = useTripText();
  const friend = snapshot.friends[id];
  return friend ? <FriendName friend={friend} /> : text("expenseUnknownTripmate");
}

export function ExpensesWorkspace({
  document,
  snapshot,
  places,
  selectedFriendId,
  onOpenItem,
  focusExpenseId,
  onFocusExpense,
}: Props) {
  const [dialog, setDialog] = useState<DialogState | null>(null);

  const [pageError, setPageError] = useState("");
  const text = useTripText();
  const language = useUiLanguage();

  const paymentDateFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(language, {
        year: "numeric",
        month: "short",
        day: "numeric",
        timeZone: snapshot.timeZone,
      }),
    [language, snapshot.timeZone],
  );
  const unknownName = text("expenseUnknownTripmate");

  const currency = snapshot.currency;
  const friends = Object.values(snapshot.friends).sort((a, b) => a.name.localeCompare(b.name));

  const selectedFriend = selectedFriendId ? snapshot.friends[selectedFriendId] : undefined;
  const activeFriend = selectedFriend && !selectedFriend.archived ? selectedFriend : undefined;
  const balanceFriends = activeFriend
    ? [activeFriend, ...friends.filter((friend) => friend.id !== activeFriend.id)]
    : friends;
  const stale = hasStaleConversions(snapshot);
  const net = currency && !stale ? balances(snapshot) : {};
  const suggestions =
    dialog?.kind === "settleUp" && currency && !stale ? suggestSettlements(snapshot) : [];

  const settlements = Object.values(snapshot.settlements).sort(
    (a, b) => Date.parse(b.paidAt) - Date.parse(a.paidAt) || a.id.localeCompare(b.id),
  );

  const focusExpense = useEffectEvent((id: string) => {
    const expense = snapshot.expenses[id];
    setDialog(
      expense && currency
        ? { kind: "expense", edit: beginExpenseEdit(document, expense) }
        : { kind: "unavailable" },
    );
  });
  useEffect(() => {
    if (focusExpenseId) focusExpense(focusExpenseId);
  }, [focusExpenseId]);

  const closeDialog = () => {
    if (dialog?.kind === "expense" || dialog?.kind === "unavailable") onFocusExpense(null);
    setDialog(null);
  };
  const openExpense = (id: string | null) => {
    onFocusExpense(id);
    if (!id) setDialog({ kind: "expense", edit: beginExpenseEdit(document, null) });
  };
  const exportCsv = () => {
    try {
      const blob = new Blob([exportExpensesCsv(snapshot)], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement("a");
      link.href = url;
      link.download = "trip-expenses.csv";
      window.document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
      setPageError("");
    } catch {
      setPageError(text("expenseSaveFailed"));
    }
  };

  return (
    <section className={styles.workspace} aria-labelledby="expenses-title">
      <header className={styles.header}>
        <h1 id="expenses-title">{text("expenses")}</h1>
        <div className={styles.headerActions}>
          <button
            type="button"
            className="icon-button"
            aria-label={text("expenseCategories")}
            title={text("expenseCategories")}
            onClick={() => setDialog({ kind: "categories" })}
            disabled={!currency}
          >
            <Icon icon={chartPieIcon} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={text("expenseSettleUp")}
            title={text("expenseSettleUp")}
            disabled={!currency}
            onClick={() => setDialog({ kind: "settleUp" })}
          >
            <Icon icon={walletIcon} aria-hidden="true" />
          </button>
          <Menu.Root modal={false}>
            <Menu.Trigger
              className="icon-button"
              aria-label={text("expenseExport")}
              title={text("expenseExport")}
              disabled={!currency}
            >
              <Icon icon={downloadIcon} aria-hidden="true" />
            </Menu.Trigger>
            <Menu.Portal>
              <Menu.Positioner className={styles.exportPositioner} align="end" sideOffset={4}>
                <Menu.Popup className={styles.exportPopup} aria-label={text("expenseExportFormat")}>
                  <Menu.Item nativeButton render={<button type="button" />} onClick={exportCsv}>
                    CSV
                  </Menu.Item>
                </Menu.Popup>
              </Menu.Positioner>
            </Menu.Portal>
          </Menu.Root>
          <button
            type="button"
            className={`primary-button ${styles.addExpense}`}
            aria-label={text("expenseAddExpense")}
            title={text("expenseAddExpense")}
            disabled={!currency || !selectedFriend || selectedFriend.archived}
            onClick={() => openExpense(null)}
          >
            <Icon icon={plusIcon} aria-hidden="true" />
            <span className={styles.addExpenseLabel}>{text("expenseAddExpense")}</span>
          </button>
        </div>
      </header>

      {pageError ? (
        <p role="alert" className="field-error">
          {pageError}
        </p>
      ) : null}
      {!currency ? (
        <div className={styles.notice}>
          <div>
            <strong>{text("expenseChooseTripCurrency")}</strong>
            <p>{text("expenseCurrencyNotice")}</p>
          </div>
          <button
            type="button"
            className="primary-button"
            onClick={() => setDialog({ kind: "currency" })}
          >
            {text("expenseChooseCurrency")}
          </button>
        </div>
      ) : null}

      <section className={styles.summary} aria-label={text("expenseBalances")}>
        <h2>{text("expenseBalances")}</h2>
        {stale ? (
          <p role="status" className={styles.warning}>
            {text("expenseRatesRefreshing")}
          </p>
        ) : currency ? (
          <div className={styles.balanceGrid}>
            {balanceFriends.length ? (
              balanceFriends.map((friend) => (
                <div key={friend.id} className={styles.balanceCard}>
                  <div className={styles.balanceCardHeader}>
                    <FriendName friend={friend} />
                    {friend.id === activeFriend?.id ? (
                      <span className={styles.selfBadge}>{text("expenseYou")}</span>
                    ) : null}
                  </div>
                  <strong className={(net[friend.id] ?? 0) < 0 ? styles.negative : styles.positive}>
                    <MoneyDisplay amountMinor={net[friend.id] ?? 0} currency={currency} />
                  </strong>
                </div>
              ))
            ) : (
              <p className={styles.empty}>{text("expenseAddTripmatesForCosts")}</p>
            )}
          </div>
        ) : (
          <p className={styles.empty}>{text("expenseChooseCurrencyForBalances")}</p>
        )}
      </section>

      <ExpenseLedger
        snapshot={snapshot}
        selectedFriendId={selectedFriendId}
        friends={friends}
        onOpenItem={onOpenItem}
        openExpense={openExpense}
      />

      {dialog?.kind === "settleUp" && currency ? (
        <Modal title={text("expenseSettleUp")} onClose={closeDialog} wide>
          <div className={styles.dialogSection}>
            <h3>{text("expenseSuggestedPayments")}</h3>
            {stale ? (
              <p role="alert" className={styles.warning}>
                {text("expenseRatesRefreshing")}
              </p>
            ) : suggestions.length ? (
              suggestions.map((payment) => (
                <div key={`${payment.fromId}-${payment.toId}`} className={styles.debt}>
                  <span>
                    <FriendById snapshot={snapshot} id={payment.fromId} />{" "}
                    <Icon icon={arrowRightIcon} aria-hidden="true" />{" "}
                    <FriendById snapshot={snapshot} id={payment.toId} />
                  </span>
                  <strong>
                    <MoneyDisplay amountMinor={payment.amountMinor} currency={currency} />
                  </strong>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setDialog({ kind: "settlement", settlement: null, ...payment })}
                  >
                    {text("expenseRecordPayment")}
                  </button>
                </div>
              ))
            ) : (
              <p className={styles.empty}>{text("expenseNoPaymentsSuggested")}</p>
            )}
            <button
              type="button"
              className="secondary-button"
              disabled={stale || friends.length < 2}
              onClick={() => setDialog({ kind: "settlement", settlement: null })}
            >
              <Icon icon={plusIcon} aria-hidden="true" /> {text("expenseRecordCustomPayment")}
            </button>
          </div>
          <div className={styles.dialogSection}>
            <h3>{text("expensePaymentHistory")}</h3>
            <div className={styles.entries}>
              {settlements.length ? (
                settlements.map((settlement) => (
                  <button
                    key={settlement.id}
                    type="button"
                    className={styles.historyRow}
                    onClick={() => setDialog({ kind: "settlement", settlement })}
                  >
                    <span>
                      <strong>
                        {text("expensePaid", {
                          from: snapshot.friends[settlement.fromId]?.name ?? unknownName,
                          to: snapshot.friends[settlement.toId]?.name ?? unknownName,
                        })}
                      </strong>
                      <small>
                        <time dateTime={settlement.paidAt}>
                          {paymentDateFormat.format(new Date(settlement.paidAt))}
                        </time>
                        {settlement.note ? ` · ${settlement.note}` : ""}
                      </small>
                    </span>
                    <span className={styles.amountPair}>
                      <strong>
                        <MoneyDisplay
                          amountMinor={settlement.amountMinor}
                          currency={settlement.currency}
                        />
                      </strong>
                      {settlement.currency !== currency && !settlement.conversion.stale ? (
                        <small>
                          (
                          <MoneyDisplay
                            amountMinor={settlement.conversion.amountMinor}
                            currency={currency}
                          />
                          )
                        </small>
                      ) : null}
                    </span>
                  </button>
                ))
              ) : (
                <p className={styles.empty}>{text("expenseNoPaymentsRecorded")}</p>
              )}
            </div>
          </div>
        </Modal>
      ) : null}
      {dialog?.kind === "currency" ? (
        <CurrencyDialog document={document} onClose={closeDialog} />
      ) : null}
      {dialog?.kind === "categories" && currency ? (
        <Modal title={text("expenseSpendingByCategory")} onClose={closeDialog}>
          <div className={styles.categoryTotals}>
            {stale ? (
              <p role="status" className={styles.warning}>
                {text("expenseRatesRefreshing")}
              </p>
            ) : (
              Object.entries(categoryTotals(snapshot)).map(([category, total]) => {
                const expenseCategory = category as ExpenseCategory;
                return (
                  <div key={category}>
                    <span className={styles.categoryName}>
                      <Icon icon={categoryIcons[expenseCategory]} aria-hidden="true" />
                      {categoryLabel(expenseCategory, text)}
                    </span>
                    <strong>
                      <MoneyDisplay amountMinor={total} currency={currency} />
                    </strong>
                  </div>
                );
              })
            )}
          </div>
          <div className={modalStyles.actions}>
            <Dialog.Close className="secondary-button">{text("expenseClose")}</Dialog.Close>
          </div>
        </Modal>
      ) : null}
      {dialog?.kind === "expense" ? (
        <ExpenseEditor
          key={dialog.edit.original?.id ?? "new"}
          edit={dialog.edit}
          snapshot={snapshot}
          places={places}
          selectedFriendId={selectedFriendId}
          onClose={closeDialog}
        />
      ) : null}
      {dialog?.kind === "unavailable" ? (
        <Modal title={text("expenseUnavailable")} onClose={closeDialog}>
          <p role="alert" className={styles.warning}>
            {text("expenseRemovedByCollaborator")}
          </p>
          <div className={modalStyles.actions}>
            <Dialog.Close className="secondary-button">{text("expenseClose")}</Dialog.Close>
          </div>
        </Modal>
      ) : null}
      {dialog?.kind === "settlement" && currency ? (
        <SettlementEditor
          key={dialog.settlement?.id ?? `${dialog.fromId ?? "custom"}-${dialog.toId ?? ""}`}
          document={document}
          snapshot={snapshot}
          settlement={dialog.settlement}
          fromId={dialog.fromId}
          toId={dialog.toId}
          amountMinor={dialog.amountMinor}
          onClose={closeDialog}
        />
      ) : null}
    </section>
  );
}

function CurrencyDialog({ document, onClose }: { document: Y.Doc; onClose: () => void }) {
  const modal = useRef<Dialog.Root.Actions>(null);
  const [currency, setCurrency] = useState(() => browserCurrency() ?? "USD");
  const [error, setError] = useState("");
  const text = useTripText();
  return (
    <Modal title={text("expenseChooseTripCurrency")} actionsRef={modal} onClose={onClose}>
      <p className={styles.helper}>{text("expenseCurrencyDialogHelper")}</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          try {
            setTripCurrency(document, currency);
            modal.current?.close();
          } catch {
            setError(text("expenseSaveFailed"));
          }
        }}
        className={modalStyles.form}
      >
        <div className="field">
          <span>{text("tripCurrency")}</span>
          <CurrencyDropdown label={text("tripCurrency")} value={currency} onChange={setCurrency} />
        </div>
        {error ? (
          <p role="alert" className="field-error">
            {error}
          </p>
        ) : null}
        <div className={modalStyles.actions}>
          <Dialog.Close className="ghost-button">{text("cancel")}</Dialog.Close>
          <button type="submit" className="primary-button">
            {text("expenseUseCurrency", { currency })}
          </button>
        </div>
      </form>
    </Modal>
  );
}
