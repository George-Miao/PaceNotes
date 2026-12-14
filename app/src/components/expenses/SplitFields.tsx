import type { Dispatch, SetStateAction } from "react";
import { FriendName } from "~/components/tripmates/FriendName";
import type { Friend } from "~/features/expense/model";
import { formatMoney, isMoneyInput } from "~/features/expense/money";
import { useTripText } from "~/features/trip/language";
import { type ExpenseDraft, splitPreview } from "./expense-draft";
import { inputAmount } from "./helpers";
import styles from "./SplitFields.module.css";
import shared from "./Workspace.module.css";

export function ExpenseSplitFields({
  draft,
  setDraft,
  participants,
  amount,
}: {
  draft: ExpenseDraft;
  setDraft: Dispatch<SetStateAction<ExpenseDraft>>;
  participants: Friend[];
  amount: number | null;
}) {
  const text = useTripText();
  const { automaticShares, splitIssue } = splitPreview(draft, amount);
  const toggleParticipant = (id: string) =>
    setDraft((current) => ({
      ...current,
      participants: current.participants.includes(id)
        ? current.participants.filter((value) => value !== id)
        : [...current.participants, id],
    }));
  return (
    <fieldset className={styles.splitFieldset}>
      <legend>{text("expenseHowSplit")}</legend>
      <div className={styles.radioRow}>
        <label>
          <input
            type="radio"
            name="split-kind"
            checked={draft.splitKind === "payer"}
            onChange={() => setDraft({ ...draft, splitKind: "payer" })}
          />
          {text("expensePayerOnly")}
        </label>
        <label>
          <input
            type="radio"
            name="split-kind"
            checked={draft.splitKind === "shared"}
            onChange={() => setDraft({ ...draft, splitKind: "shared" })}
          />
          {text("expenseShared")}
        </label>
      </div>
      {draft.splitKind === "shared" ? (
        <div className={styles.splitPeople}>
          {participants.map((friend) => {
            const selected = draft.participants.includes(friend.id);
            const automaticShare = selected ? automaticShares?.[friend.id] : undefined;
            const unavailable = friend.archived && !selected;
            return (
              <div
                className={styles.splitPerson}
                key={friend.id}
                style={selected ? { outline: `2px solid ${friend.color}` } : undefined}
              >
                <button
                  type="button"
                  className={styles.splitPersonToggle}
                  aria-pressed={selected}
                  disabled={unavailable}
                  onClick={() => toggleParticipant(friend.id)}
                >
                  <FriendName friend={friend} />
                </button>
                <div className={styles.splitAmountField}>
                  <input
                    className={styles.splitAmount}
                    type="text"
                    inputMode="decimal"
                    value={selected ? (draft.shares[friend.id] ?? "") : ""}
                    disabled={!selected}
                    placeholder={
                      automaticShare === undefined
                        ? ""
                        : inputAmount(automaticShare, draft.currency)
                    }
                    onChange={(event) => {
                      const value = event.target.value;
                      if (!isMoneyInput(value, draft.currency)) return;
                      setDraft({
                        ...draft,
                        shares: { ...draft.shares, [friend.id]: value },
                      });
                    }}
                    aria-label={text("expensePersonShareInCurrency", {
                      name: friend.name,
                      currency: draft.currency,
                    })}
                  />
                  <span className={styles.splitCurrency} aria-hidden="true">
                    {draft.currency}
                  </span>
                </div>
              </div>
            );
          })}
          {splitIssue && amount !== null ? (
            <p role="alert" className={shared.warning}>
              {text(splitIssue, { amount: formatMoney(amount, draft.currency) })}
            </p>
          ) : null}
        </div>
      ) : null}
    </fieldset>
  );
}
