import { Dialog } from "@base-ui/react/dialog";
import type { ReactNode } from "react";
import { Modal } from "~/components/ui/Modal";
import modalStyles from "~/components/ui/Modal.module.css";
import type { TripChoice, TripOption } from "~/features/trip/alternatives";
import { useTripText } from "~/features/trip/language";
import { removalImpact } from "./alternative-impact";
import type { AlternativeActions } from "./Controls";
import { type Catalog, type ItemAction, useItemTitles } from "./Items";
import styles from "./Manager.module.css";

function Confirm({
  title,
  children,
  cancel,
  apply,
  submit,
  danger = true,
}: {
  title: string;
  children: ReactNode;
  cancel: () => void;
  apply: () => void;
  submit: string;
  danger?: boolean;
}) {
  const text = useTripText();
  return (
    <Modal title={title} onClose={cancel}>
      <div className={styles.manager}>
        {children}
        <div className={modalStyles.actions}>
          <Dialog.Close className="ghost-button">{text("cancel")}</Dialog.Close>
          <button
            type="button"
            className={danger ? "danger-button" : "primary-button"}
            onClick={apply}
          >
            {submit}
          </button>
        </div>
      </div>
    </Modal>
  );
}

type ConfirmProps = {
  catalog: Catalog;
  change: NonNullable<AlternativeActions["change"]>;
  cancel: () => void;
};

export function ConfirmRemoval({
  catalog,
  choices,
  choice,
  option,
  change,
  cancel,
  close,
}: ConfirmProps & {
  choices: TripChoice[];
  choice: TripChoice;
  option?: TripOption;
  close: () => void;
}) {
  const text = useTripText();
  const { kept, removedChoices, replacement, promoted, inbox } = removalImpact(
    choices,
    choice,
    option,
  );
  const title = useItemTitles(catalog, inbox);
  return (
    <Confirm
      title={
        option
          ? text("alternativeRemoveTitle", { name: option.name })
          : text("alternativeCollapseTitle", { name: choice.name })
      }
      submit={text(option ? "alternativeRemoveOption" : "alternativeCollapse")}
      cancel={cancel}
      apply={() => {
        const result = option
          ? change({ kind: "removeOption", optionId: option.id })
          : change({ kind: "collapse", choiceId: choice.id });
        if (result === false) return;
        if (option && choice.options.length > 2) cancel();
        else close();
      }}
    >
      {kept.length > 0 && (
        <p>{text("alternativeKeep", { names: kept.map((o) => o.name).join(", ") })}</p>
      )}
      {replacement && <p>{text("alternativeReplacement", { name: replacement.name })}</p>}
      {promoted && <p>{text("alternativeLast", { name: promoted.name })}</p>}
      {removedChoices.length > 0 && (
        <p>
          {text("alternativeRemovedChoices", {
            names: removedChoices.map((child) => child.name).join(", "),
          })}
        </p>
      )}
      {inbox.length > 0 && (
        <p>{text("alternativeInbox", { names: inbox.map(title).join(", ") })}</p>
      )}
    </Confirm>
  );
}

export function ConfirmItem({
  catalog,
  option,
  action,
  change,
  cancel,
}: ConfirmProps & {
  option: TripOption;
  action: ItemAction;
}) {
  const text = useTripText();
  const { itemId, optionId } = action;
  const separate = action.kind === "separate";
  const title = useItemTitles(catalog, [itemId]);
  const name = title(itemId);
  const others = catalog.owners.get(itemId)?.filter((owner) => owner.id !== optionId);
  return (
    <Confirm
      title={separate ? text("alternativeSeparate") : text("alternativeRemoveTitle", { name })}
      submit={text(separate ? "alternativeSeparate" : "alternativeRemove")}
      cancel={cancel}
      danger={!separate}
      apply={() => {
        const result = separate
          ? change({
              kind: "assign",
              itemId,
              optionId,
              fromOptionId: optionId,
              newId: crypto.randomUUID(),
            })
          : change({ kind: "remove", itemId, optionId });
        if (result !== false) cancel();
      }}
    >
      <strong>{text("alternativeLabel", { choice: option.name, option: name })}</strong>
      {others?.length ? (
        <p>
          {text("alternativeSharedWith", { names: others.map((other) => other.name).join(", ") })}
        </p>
      ) : (
        <p>{text("alternativeInbox", { names: name })}</p>
      )}
      {separate && <p>{text("alternativeSeparateHint")}</p>}
    </Confirm>
  );
}
