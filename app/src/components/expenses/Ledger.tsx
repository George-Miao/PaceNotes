import { Icon } from "@iconify/react";
import arrowDownIcon from "@iconify-icons/lucide/arrow-down";
import arrowUpIcon from "@iconify-icons/lucide/arrow-up";
import calendarIcon from "@iconify-icons/lucide/calendar";
import coinsIcon from "@iconify-icons/lucide/coins";
import receiptIcon from "@iconify-icons/lucide/receipt";
import { useMemo, useState } from "react";
import { mapEntry } from "~/components/places/map-hover";
import { Dropdown, type DropdownOption } from "~/components/ui/Dropdown";
import type { Expense, ExpenseCategory, Friend } from "~/features/expense/model";
import { useAmountVisibility } from "~/features/expense/visibility";
import { useTripText, useUiLanguage } from "~/features/trip/language";
import type { TripSnapshot } from "~/features/trip/model";
import {
  categoryIcons,
  categoryLabel,
  categoryOptions,
  expenseFriendOptions,
  formatExpenseDate,
  MoneyDisplay,
} from "./helpers";
import styles from "./Ledger.module.css";
import shared from "./Workspace.module.css";

type ExpenseSortBy = "amount" | "date";
type SortDirection = "asc" | "desc";

function compareExpenseDate(a: Expense, b: Expense, newest: boolean): number {
  if (a.date === null) return b.date === null ? a.id.localeCompare(b.id) : 1;
  if (b.date === null) return -1;
  return (
    (newest ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date)) ||
    a.id.localeCompare(b.id)
  );
}

function involves(expense: Expense, id: string): boolean {
  const { split } = expense;
  return (
    expense.payerId === id ||
    (split.kind === "exact"
      ? id in split.shares
      : split.kind !== "payer" && split.friendIds.includes(id))
  );
}

export function ReadOnlyLedger({ snapshot }: { snapshot: TripSnapshot }) {
  const text = useTripText();
  const friends = Object.values(snapshot.friends).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <section className={shared.workspace} aria-labelledby="expenses-title">
      <header className={shared.header}>
        <h1 id="expenses-title">{text("expenses")}</h1>
      </header>
      <ExpenseLedger snapshot={snapshot} selectedFriendId={null} friends={friends} readOnly />
    </section>
  );
}

export function ExpenseLedger({
  snapshot,
  selectedFriendId,
  friends,
  readOnly,
  onOpenItem,
  openExpense,
}: {
  snapshot: TripSnapshot;
  selectedFriendId: string | null;
  friends: Friend[];
} & (
  | { readOnly: true; onOpenItem?: never; openExpense?: never }
  | {
      readOnly: boolean;
      onOpenItem: (id: string) => void;
      openExpense: (id: string) => void;
    }
)) {
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<ExpenseCategory | "all">("all");
  const [friendFilter, setFriendFilter] = useState("all");
  const [sortBy, setSortBy] = useState<ExpenseSortBy>("amount");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
  const [mineOnly, setMineOnly] = useState(false);

  const text = useTripText();
  const { visible, formatAmount } = useAmountVisibility();
  const language = useUiLanguage();
  const expenseDateFormat = useMemo(
    () => new Intl.DateTimeFormat(language, { month: "short", day: "numeric", timeZone: "UTC" }),
    [language],
  );

  const unknownName = text("expenseUnknownTripmate");
  const categoryChoices = categoryOptions(text);
  const categoryFilterOptions: readonly DropdownOption[] = [
    { value: "all", label: text("expenseAllCategories"), separatorAfter: true },
    ...categoryChoices,
  ];
  const sortOptions: readonly DropdownOption[] = [
    {
      value: "amount",
      label: text("sortAmount"),
      icon: <Icon icon={coinsIcon} aria-hidden="true" />,
    },
    {
      value: "date",
      label: text("sortDate"),
      icon: <Icon icon={calendarIcon} aria-hidden="true" />,
    },
  ];
  const directionLabel = text(
    sortBy === "amount"
      ? sortDirection === "asc"
        ? "sortLowToHigh"
        : "sortHighToLow"
      : sortDirection === "asc"
        ? "sortEarlyToLate"
        : "sortLateToEarly",
  );
  const currency = snapshot.currency;
  const Row = readOnly ? "div" : "button";

  const friendOptions = expenseFriendOptions(friends, text);
  const selectedFriend = selectedFriendId ? snapshot.friends[selectedFriendId] : undefined;

  const query = search.trim().toLocaleLowerCase();
  const expenses = Object.values(snapshot.expenses)
    .filter((expense) => {
      if (categoryFilter !== "all" && expense.category !== categoryFilter) return false;
      if (friendFilter !== "all" && !involves(expense, friendFilter)) return false;
      if (mineOnly && selectedFriendId && !involves(expense, selectedFriendId)) return false;
      return (
        !query ||
        expense.description.toLocaleLowerCase().includes(query) ||
        (snapshot.friends[expense.payerId]?.name ?? unknownName)
          .toLocaleLowerCase()
          .includes(query) ||
        (expense.itemId &&
          snapshot.items[expense.itemId]?.title.toLocaleLowerCase().includes(query))
      );
    })
    .sort((a, b) => {
      if (sortBy === "amount" && a.conversion.stale !== b.conversion.stale) {
        return a.conversion.stale ? 1 : -1;
      }
      if (sortBy === "amount" && !a.conversion.stale) {
        const aAmount = a.conversion.amountMinor;
        const bAmount = b.conversion.amountMinor;
        if (aAmount !== bAmount) {
          const ascending = aAmount < bAmount ? -1 : 1;
          return sortDirection === "asc" ? ascending : -ascending;
        }
      }
      return compareExpenseDate(a, b, sortBy === "amount" || sortDirection === "desc");
    });

  return (
    <section className={styles.ledger} aria-label={text("expenses")}>
      <div className={styles.filters}>
        <label className={`field ${styles.searchField}`}>
          <span>{text("expenseSearch")}</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={text("expenseSearchPlaceholder")}
          />
        </label>
        <div className="field">
          <span>{text("expenseCategory")}</span>
          <Dropdown
            label={text("expenseCategory")}
            value={categoryFilter}
            options={categoryFilterOptions}
            onChange={(value) => setCategoryFilter(value as ExpenseCategory | "all")}
          />
        </div>
        <div className="field">
          <span>{text("expenseParticipant")}</span>
          <Dropdown
            label={text("expenseParticipant")}
            value={friendFilter}
            options={[{ value: "all", label: text("expenseEveryone") }, ...friendOptions]}
            onChange={setFriendFilter}
          />
        </div>
        <div className="field">
          <span>{text("sort")}</span>
          <div className={styles.sortControls}>
            <Dropdown
              label={text("sortExpenses")}
              value={sortBy}
              options={sortOptions}
              onChange={(value) => setSortBy(value as ExpenseSortBy)}
            />
            <button
              type="button"
              className="icon-button"
              aria-label={directionLabel}
              title={directionLabel}
              onClick={() =>
                setSortDirection((direction) => (direction === "asc" ? "desc" : "asc"))
              }
            >
              <Icon
                icon={sortDirection === "asc" ? arrowUpIcon : arrowDownIcon}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
        {selectedFriend ? (
          <label className={shared.checkbox}>
            <input
              type="checkbox"
              checked={mineOnly}
              onChange={(event) => setMineOnly(event.target.checked)}
            />{" "}
            {text("expenseInvolvingMe")}
          </label>
        ) : null}
      </div>
      {expenses.length ? (
        <ul className={styles.expenseList}>
          {expenses.map((expense) => {
            const title = expense.description || categoryLabel(expense.category, text);
            const { itemId } = expense;
            const item = itemId ? snapshot.items[itemId] : undefined;
            const participantIds =
              expense.split.kind === "payer"
                ? []
                : expense.split.kind === "exact"
                  ? Object.keys(expense.split.shares)
                  : expense.split.friendIds;
            const payer = snapshot.friends[expense.payerId]?.name ?? unknownName;
            const names = participantIds
              .map((id) => snapshot.friends[id]?.name ?? unknownName)
              .join(", ");
            const people = [
              expense.payerId,
              ...participantIds.filter((id) => id !== expense.payerId),
            ];
            return (
              <li key={expense.id} className={styles.expenseEntry} {...mapEntry(item)}>
                <Row
                  type={readOnly ? undefined : "button"}
                  className={styles.expenseOpen}
                  onClick={readOnly ? undefined : () => openExpense(expense.id)}
                  aria-label={
                    readOnly
                      ? undefined
                      : text(
                          participantIds.length ? "expenseEditSharedWith" : "expenseEditPaidBy",
                          {
                            title,
                            amount: formatAmount(expense.amountMinor, expense.currency),
                            payer,
                            names,
                          },
                        )
                  }
                >
                  <span className={styles.expenseIcon} aria-hidden="true">
                    <Icon icon={categoryIcons[expense.category]} />
                  </span>
                  <span className={styles.expenseInfo}>
                    <strong className={styles.expenseTitle}>{title}</strong>
                    <span className={styles.expenseMeta}>
                      {expense.date ? (
                        <>
                          <time dateTime={expense.date}>
                            {formatExpenseDate(expense.date, expenseDateFormat)}
                          </time>
                          {" · "}
                        </>
                      ) : null}
                      {categoryLabel(expense.category, text)}
                    </span>
                  </span>
                  <span className={styles.expenseValue}>
                    <span className={shared.amountPair}>
                      <strong>
                        <MoneyDisplay
                          amountMinor={expense.amountMinor}
                          currency={expense.currency}
                        />
                      </strong>
                      {visible &&
                      currency &&
                      expense.currency !== currency &&
                      !expense.conversion.stale ? (
                        <small>
                          (
                          <MoneyDisplay
                            amountMinor={expense.conversion.amountMinor}
                            currency={currency}
                          />
                          )
                        </small>
                      ) : null}
                    </span>
                    <span className={styles.expensePeople} aria-hidden="true">
                      {people.slice(0, 3).map((id) => {
                        const friend = snapshot.friends[id];
                        return (
                          <span
                            key={id}
                            className={styles.expenseAvatar}
                            title={friend?.name ?? unknownName}
                            style={{ borderColor: friend?.color ?? "var(--color-border)" }}
                          >
                            {friend?.name.charAt(0).toLocaleUpperCase() ?? "?"}
                          </span>
                        );
                      })}
                      {people.length > 3 ? (
                        <span className={styles.expenseOverflow}>+{people.length - 3}</span>
                      ) : null}
                    </span>
                  </span>
                </Row>
                {readOnly ? (
                  <small className={styles.expenseNote}>
                    {text("expensePaidBy")}: {payer}
                    {names ? ` · ${text("expenseShared")}: ${names}` : null}
                  </small>
                ) : null}
                {item ? (
                  <Row
                    type={readOnly ? undefined : "button"}
                    className={
                      readOnly ? styles.expenseNote : `${styles.expenseItemLink} text-button`
                    }
                    onClick={readOnly ? undefined : () => onOpenItem(item.id)}
                  >
                    {text("expenseLinkedTo", {
                      title: item.title || text("expenseItineraryItem"),
                    })}
                  </Row>
                ) : null}
                {expense.conversion.stale ? (
                  <small className={`${styles.expenseNote} ${shared.warning}`}>
                    {text("expenseRateNeedsRefresh")}
                  </small>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className={styles.expenseEmpty}>
          <Icon icon={receiptIcon} aria-hidden="true" />
          <p>
            {text(
              Object.keys(snapshot.expenses).length
                ? "expenseNoMatchingExpenses"
                : "expenseNoExpensesYet",
            )}
          </p>
        </div>
      )}
    </section>
  );
}
