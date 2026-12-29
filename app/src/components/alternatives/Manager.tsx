import { Dialog } from "@base-ui/react/dialog";
import { Icon } from "@iconify/react";
import calendarIcon from "@iconify-icons/lucide/calendar";
import checkIcon from "@iconify-icons/lucide/check";
import ellipsisIcon from "@iconify-icons/lucide/ellipsis";
import gitBranchIcon from "@iconify-icons/lucide/git-branch";
import gitCompareIcon from "@iconify-icons/lucide/git-compare";
import gitMergeIcon from "@iconify-icons/lucide/git-merge";
import listTreeIcon from "@iconify-icons/lucide/list-tree";
import pencilIcon from "@iconify-icons/lucide/pencil";
import plusIcon from "@iconify-icons/lucide/plus";
import { useState } from "react";
import { Modal } from "~/components/ui/Modal";
import type { GooglePlaceView } from "~/features/google/google";
import { itemTitle } from "~/features/google/item-title";
import {
  activeChoices,
  choiceDays,
  selectOption,
  type TripChoice,
} from "~/features/trip/alternatives";
import { useTripText } from "~/features/trip/language";
import type { ItineraryItem, TripDay } from "~/features/trip/model";
import { ConfirmItem, ConfirmRemoval } from "./Confirm";
import { ActionMenu, type AlternativeActions, type AlternativePanel } from "./Controls";
import { CreateChoice, OptionForm } from "./Forms";
import { AssignItem, type Catalog, useCatalog, useItemTitles } from "./Items";
import styles from "./Manager.module.css";
import { type OptionEdit, OptionSection } from "./Option";

type ManagerProps = {
  actions: AlternativeActions;
  panel: AlternativePanel;
  items: ItineraryItem[];
  days: TripDay[];
  places: ReadonlyMap<string, GooglePlaceView>;
  close: () => void;
};

type ViewProps = { actions: AlternativeActions; catalog: Catalog; close: () => void };
type Edit = OptionEdit | { kind: "rename" | "addOption" | "collapse" };

export default function AlternativeManager({
  actions,
  panel,
  items,
  days,
  places,
  close,
}: ManagerProps) {
  const catalog = useCatalog(actions.choices, items, days, places);
  if (panel.kind === "list")
    return <ChoiceList actions={actions} catalog={catalog} close={close} />;
  if (panel.kind === "new")
    return <CreateChoice actions={actions} catalog={catalog} panel={panel} close={close} />;
  if (panel.kind === "compare") return null;
  const choice = actions.choices.find((entry) => entry.id === panel.choiceId);
  if (!choice) return <Changed close={close} />;
  return (
    <ManageChoice
      key={choice.id}
      actions={actions}
      catalog={catalog}
      choice={choice}
      close={close}
    />
  );
}

function Changed({ close }: { close: () => void }) {
  const text = useTripText();
  return (
    <Modal title={text("alternatives")} onClose={close}>
      <p role="alert">{text("tripChanged")}</p>
    </Modal>
  );
}

function ChoiceContext({
  choice,
  catalog,
  actions,
  days = choiceDays(actions.choices, choice.id),
}: Omit<ViewProps, "close"> & { choice: TripChoice; days?: string[] }) {
  const text = useTripText();
  const parent = choice.parentOptionId ? catalog.sources.get(choice.parentOptionId) : undefined;
  const dates = days.join(", ");
  const dateLabel = text("alternativeDates", { dates });
  return (
    <div className={styles.stack}>
      {parent && (
        <button
          type="button"
          className="text-button"
          onClick={() => actions.open({ kind: "manage", choiceId: parent.choice.id })}
        >
          <Icon icon={gitBranchIcon} />
          {text("alternativeParent", { name: parent.label })}
        </button>
      )}
      <small className={styles.dates} title={dateLabel}>
        <Icon icon={calendarIcon} aria-hidden="true" />
        <span className="sr-only">{dateLabel}</span>
        <span aria-hidden="true">{dates}</span>
      </small>
    </div>
  );
}

function ChoiceList({ actions, catalog, close }: ViewProps) {
  const text = useTripText();
  const { choices, change, open } = actions;
  const first = catalog.days[0];
  const selected = new Set(activeChoices(choices));
  return (
    <Modal title={text("alternatives")} onClose={close} wide>
      {change && first && (
        <button
          type="button"
          className={`primary-button ${styles.addChoice}`}
          onClick={() => open({ kind: "new", dayId: first.id })}
        >
          <Icon icon={plusIcon} />
          {text("alternativeAdd")}
        </button>
      )}
      <div className={`${styles.manager} ${styles.choiceList}`}>
        {!choices.length && (
          <div className={styles.empty}>
            <Icon icon={gitBranchIcon} />
            {text("alternativeNone")}
          </div>
        )}
        {choices.map((choice) => (
          <section className={styles.section} key={choice.id} aria-label={choice.name}>
            <h3>{choice.name}</h3>
            <ChoiceContext actions={actions} catalog={catalog} choice={choice} />
            <div className={styles.tools}>
              {choice.options.map((option) => (
                <Dialog.Close
                  key={option.id}
                  className="secondary-button"
                  title={text("alternativeShow")}
                  onClick={() => actions.show(selectOption(choices, actions.displayed, option.id))}
                >
                  {option.name}
                  {selected.has(choice) && choice.selectedId === option.id && (
                    <span className={styles.badge}>
                      <Icon icon={checkIcon} />
                      {text("alternativeSelected")}
                    </span>
                  )}
                </Dialog.Close>
              ))}
            </div>
            <div className={styles.tools}>
              <button
                type="button"
                className="ghost-button"
                onClick={() => open({ kind: "manage", choiceId: choice.id })}
              >
                <Icon icon={change ? pencilIcon : listTreeIcon} />
                {text(change ? "alternativeManage" : "alternativeView")}
              </button>
              <Compare actions={actions} choice={choice} />
            </div>
          </section>
        ))}
      </div>
    </Modal>
  );
}

function Compare({ choice, actions }: { choice: TripChoice; actions: AlternativeActions }) {
  const text = useTripText();
  if (actions.offline) return null;
  return (
    <button
      type="button"
      className={`ghost-button ${styles.compare}`}
      aria-label={text("alternativeCompare")}
      title={text("alternativeCompare")}
      onClick={() => actions.open({ kind: "compare", choiceId: choice.id })}
    >
      <Icon icon={gitCompareIcon} />
      <span>{text("alternativeCompare")}</span>
    </button>
  );
}

type ChoiceProps = ViewProps & { choice: TripChoice };

function ManageChoice(props: ChoiceProps) {
  const text = useTripText();
  const { actions, catalog } = props;
  const [edit, setEdit] = useState<Edit>();
  const view = { ...props, setEdit };
  if (actions.offline) {
    const title = (id: string) => {
      const item = catalog.byId.get(id);
      return item ? itemTitle(item, catalog.places, text) : text("expenseItineraryItem");
    };
    return <ChoiceOverview {...view} title={title} />;
  }
  return <ConnectedChoice {...view} edit={edit} />;
}

type ChoiceView = ChoiceProps & { setEdit: (next: Edit | undefined) => void };

function ConnectedChoice(props: ChoiceView & { edit: Edit | undefined }) {
  const { actions, choice, catalog, close, edit, setEdit } = props;
  const { change, choices } = actions;
  const title = useItemTitles(
    catalog,
    edit ? [] : choice.options.flatMap((option) => option.placements.map((p) => p.itemId)),
  );
  const cancel = () => setEdit(undefined);
  if (edit && change) {
    if (edit.kind === "rename" || edit.kind === "addOption") {
      return (
        <OptionForm
          actions={actions}
          choice={choice}
          rename={edit.kind === "rename"}
          cancel={cancel}
          close={close}
        />
      );
    }
    if (edit.kind === "collapse") {
      return (
        <ConfirmRemoval
          choices={choices}
          choice={choice}
          catalog={catalog}
          change={change}
          cancel={cancel}
          close={close}
        />
      );
    }
    if ("optionId" in edit) {
      const option = choice.options.find((candidate) => candidate.id === edit.optionId);
      if (!option) return <Changed close={cancel} />;
      if (edit.kind === "editOption") {
        return (
          <OptionForm
            actions={actions}
            choice={choice}
            option={option}
            rename={false}
            cancel={cancel}
            close={close}
          />
        );
      }
      if (edit.kind === "assign") {
        return (
          <AssignItem
            actions={actions}
            choice={choice}
            catalog={catalog}
            option={option}
            cancel={cancel}
            close={close}
          />
        );
      }
      if (edit.kind === "removeOption") {
        return (
          <ConfirmRemoval
            choices={choices}
            choice={choice}
            option={option}
            catalog={catalog}
            change={change}
            cancel={cancel}
            close={close}
          />
        );
      }
      if ("itemId" in edit) {
        const owners = catalog.owners.get(edit.itemId);
        if (!owners?.includes(option) || (edit.kind === "separate" && owners.length < 2))
          return <Changed close={cancel} />;
        return (
          <ConfirmItem
            catalog={catalog}
            option={option}
            action={edit}
            change={change}
            cancel={cancel}
          />
        );
      }
    }
  }

  return <ChoiceOverview {...props} title={title} />;
}

function ChoiceOverview({
  actions,
  choice,
  catalog,
  close,
  title,
  setEdit,
}: ChoiceView & { title: (id: string) => string }) {
  const text = useTripText();
  const { change, choices, displayed, open } = actions;
  const active = activeChoices(choices, displayed).includes(choice);
  const selected = activeChoices(choices).includes(choice);
  const days = choiceDays(choices, choice.id);
  return (
    <Modal title={choice.name} onClose={close} wide>
      <div className={`${styles.manager} ${styles.overview}`}>
        <ChoiceContext actions={actions} catalog={catalog} choice={choice} days={days} />
        <div className={styles.toolbar}>
          {change && (
            <button
              type="button"
              className="primary-button"
              onClick={() => setEdit({ kind: "addOption" })}
            >
              <Icon icon={plusIcon} />
              {text("alternativeAddOption")}
            </button>
          )}
          <Compare actions={actions} choice={choice} />
          {change ? (
            <ActionMenu
              label={`${text("moreActions")}: ${choice.name}`}
              icon={ellipsisIcon}
              items={[
                {
                  icon: listTreeIcon,
                  label: text("alternatives"),
                  onClick: () => open({ kind: "list" }),
                },
                {
                  icon: pencilIcon,
                  label: text("alternativeEditName"),
                  onClick: () => setEdit({ kind: "rename" }),
                },
                {
                  icon: gitMergeIcon,
                  label: text("alternativeCollapse"),
                  danger: true,
                  onClick: () => setEdit({ kind: "collapse" }),
                },
              ]}
            />
          ) : (
            <button
              type="button"
              className="icon-button"
              aria-label={text("alternatives")}
              title={text("alternatives")}
              onClick={() => open({ kind: "list" })}
            >
              <Icon icon={listTreeIcon} />
            </button>
          )}
        </div>
      </div>
      <div className={`${styles.manager} ${styles.optionList}`}>
        {choice.options.map((option) => (
          <OptionSection
            key={option.id}
            actions={actions}
            choice={choice}
            catalog={catalog}
            option={option}
            title={title}
            selected={selected && choice.selectedId === option.id}
            showing={active && displayed[choice.id] === option.id}
            showDates={days.length > 1}
            edit={setEdit}
          />
        ))}
      </div>
    </Modal>
  );
}
