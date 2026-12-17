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
  openingFriends,
  amount,
  disabled,
  readOnly,
}: {
  draft: ExpenseDraft;
  setDraft: Dispatch<SetStateAction<ExpenseDraft>>;
  participants: ReadonlyMap<string, Friend | undefined>;
  openingFriends: Readonly<Record<string, Friend>>;
  amount: number | null;
  disabled: boolean;
  readOnly: boolean;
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
    <fieldset className={styles.splitFieldset} disabled={disabled}>
      <legend>{text("expenseHowSplit")}</legend>
      <div className={styles.radioRow}>
        <label>
          <input
            type="radio"
            name="split-kind"
            disabled={readOnly}
            checked={draft.splitKind === "payer"}
            onChange={() => setDraft({ ...draft, splitKind: "payer" })}
          />
          {text("expensePayerOnly")}
        </label>
        <label>
          <input
            type="radio"
            name="split-kind"
            disabled={readOnly}
            checked={draft.splitKind === "shared"}
            onChange={() => setDraft({ ...draft, splitKind: "shared" })}
          />
          {text("expenseShared")}
        </label>
      </div>
      {draft.splitKind === "shared" ? (
        <div className={styles.splitPeople}>
          {Array.from(participants, ([id, friend]) => {
            const selected = draft.participants.includes(id);
            const automaticShare = selected ? automaticShares?.[id] : undefined;
            const name = friend?.name ?? openingFriends[id]?.name ?? text("expenseUnknownTripmate");
            return (
              <div
                className={styles.splitPerson}
                key={id}
                style={
                  selected
                    ? { outline: `2px solid ${friend?.color ?? "var(--accent)"}` }
                    : undefined
                }
              >
                <button
                  type="button"
                  className={styles.splitPersonToggle}
                  aria-pressed={selected}
                  disabled={readOnly}
                  onClick={() => toggleParticipant(id)}
                >
                  {friend ? <FriendName friend={friend} /> : <span>{name}</span>}
                </button>
                <div className={styles.splitAmountField}>
                  <input
                    className={styles.splitAmount}
                    type="text"
                    inputMode="decimal"
                    value={selected ? (draft.shares[id] ?? "") : ""}
                    disabled={!selected}
                    readOnly={readOnly}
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
                        shares: { ...draft.shares, [id]: value },
                      });
                    }}
                    aria-label={text("expensePersonShareInCurrency", {
                      name,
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
