import { Dialog } from "@base-ui/react/dialog";
import { Icon } from "@iconify/react";
import checkIcon from "@iconify-icons/lucide/check";
import eyeIcon from "@iconify-icons/lucide/eye";
import gitBranchIcon from "@iconify-icons/lucide/git-branch";
import gitCompareIcon from "@iconify-icons/lucide/git-compare";
import gitMergeIcon from "@iconify-icons/lucide/git-merge";
import listTreeIcon from "@iconify-icons/lucide/list-tree";
import pencilIcon from "@iconify-icons/lucide/pencil";
import plusIcon from "@iconify-icons/lucide/plus";
import trashIcon from "@iconify-icons/lucide/trash-2";
import { useState } from "react";
import { MarkdownPreview } from "~/components/ui/MarkdownPreview";
import { Modal } from "~/components/ui/Modal";
import type { GooglePlaceView } from "~/features/google/google";
import {
  activeChoices,
  choiceDays,
  selectOption,
  type TripChoice,
  type TripOption,
} from "~/features/trip/alternatives";
import { useTripText } from "~/features/trip/language";
import type { ItineraryItem, TripDay } from "~/features/trip/model";
import { ConfirmItem, ConfirmRemoval } from "./Confirm";
import { AddToOption, type AlternativeActions, type AlternativePanel } from "./Controls";
import { CreateChoice, OptionForm } from "./Forms";
import {
  AssignItem,
  type Catalog,
  DateField,
  type ItemAction,
  OptionItems,
  useCatalog,
  useItemTitles,
} from "./Items";
import styles from "./Manager.module.css";

type ManagerProps = {
  actions: AlternativeActions;
  panel: AlternativePanel;
  items: ItineraryItem[];
  days: TripDay[];
  places: ReadonlyMap<string, GooglePlaceView>;
  close: () => void;
};

type ViewProps = { actions: AlternativeActions; catalog: Catalog; close: () => void };
type Edit =
  | ItemAction
  | { kind: "rename" | "addOption" | "collapse" }
  | { kind: "editOption" | "assign" | "removeOption"; optionId: string };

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
}: Omit<ViewProps, "close"> & { choice: TripChoice }) {
  const text = useTripText();
  const parent = choice.parentOptionId ? catalog.sources.get(choice.parentOptionId) : undefined;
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
      <small>
        {text("alternativeDates", { dates: choiceDays(actions.choices, choice.id).join(", ") })}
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
  return (
    <button
      type="button"
      className="ghost-button"
      onClick={() => actions.open({ kind: "compare", choiceId: choice.id })}
    >
      <Icon icon={gitCompareIcon} />
      {text("alternativeCompare")}
    </button>
  );
}

function ManageChoice({ choice, actions, catalog, close }: ViewProps & { choice: TripChoice }) {
  const text = useTripText();
  const { change, choices, displayed, open } = actions;
  const [edit, setEdit] = useState<Edit>();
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

  const active = activeChoices(choices, displayed).includes(choice);
  const selected = activeChoices(choices).includes(choice);
  return (
    <Modal title={choice.name} onClose={close} wide>
      <div className={styles.manager}>
        <ChoiceContext actions={actions} catalog={catalog} choice={choice} />
        <div className={styles.tools}>
          {change && (
            <>
              <button
                type="button"
                className="primary-button"
                onClick={() => setEdit({ kind: "addOption" })}
              >
                <Icon icon={plusIcon} />
                {text("alternativeAddOption")}
              </button>
              <button
                type="button"
                className="ghost-button"
                onClick={() => setEdit({ kind: "rename" })}
              >
                <Icon icon={pencilIcon} />
                {text("alternativeEditName")}
              </button>
            </>
          )}
          <Compare actions={actions} choice={choice} />
          <button type="button" className="ghost-button" onClick={() => open({ kind: "list" })}>
            <Icon icon={listTreeIcon} />
            {text("alternatives")}
          </button>
        </div>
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
            edit={setEdit}
          />
        ))}
        {change && (
          <button
            type="button"
            className="ghost-button danger-ghost"
            onClick={() => setEdit({ kind: "collapse" })}
          >
            <Icon icon={gitMergeIcon} />
            {text("alternativeCollapse")}
          </button>
        )}
      </div>
    </Modal>
  );
}

function OptionSection({
  choice,
  option,
  catalog,
  title,
  actions,
  selected,
  showing,
  edit,
}: Omit<ViewProps, "close"> & {
  choice: TripChoice;
  option: TripOption;
  title: (id: string) => string;
  selected: boolean;
  showing: boolean;
  edit: (edit: Edit) => void;
}) {
  const text = useTripText();
  const { change, choices, displayed, show, open, add } = actions;
  const [date, setDate] = useState(choice.dayId);
  const dayId = catalog.days.some((day) => day.id === date) ? date : choice.dayId;
  const children = choices.filter((child) => child.parentOptionId === option.id);
  return (
    <section className={styles.section} aria-label={option.name}>
      <div className={styles.tools}>
        <h3>{option.name}</h3>
        {selected && (
          <span className={styles.badge}>
            <Icon icon={checkIcon} />
            {text("alternativeSelected")}
          </span>
        )}
        {showing && <small>{text("alternativeShowing")}</small>}
        {change && (
          <button
            type="button"
            className="ghost-button"
            onClick={() => edit({ kind: "editOption", optionId: option.id })}
          >
            <Icon icon={pencilIcon} />
            {text("alternativeEditOption")}
          </button>
        )}
      </div>
      {option.note.trim() && <MarkdownPreview source={option.note} />}
      {(!showing || (!selected && change)) && (
        <div className={styles.tools}>
          {!showing && (
            <Dialog.Close
              className="secondary-button"
              onClick={() => show(selectOption(choices, displayed, option.id))}
            >
              <Icon icon={eyeIcon} />
              {text("alternativeShow")}
            </Dialog.Close>
          )}
          {!selected && change && (
            <button
              type="button"
              className="secondary-button"
              onClick={() => change({ kind: "select", optionIds: [option.id] })}
            >
              <Icon icon={checkIcon} />
              {text("alternativeSelect")}
            </button>
          )}
        </div>
      )}
      <OptionItems catalog={catalog} option={option} title={title} {...(change && { edit })} />
      {!children.length && !option.placements.length && <small>{text("alternativeEmpty")}</small>}
      {children.map((child) => (
        <button
          key={child.id}
          type="button"
          className="text-button"
          onClick={() => open({ kind: "manage", choiceId: child.id })}
        >
          <Icon icon={gitBranchIcon} />
          {child.name}
        </button>
      ))}
      {change && (
        <>
          {showing && add && (
            <div className={styles.add}>
              <DateField days={catalog.days} value={dayId} onChange={setDate} />
              <AddToOption onAdd={(type) => add(option.id, dayId, type)} />
            </div>
          )}
          <div className={styles.tools}>
            <button
              type="button"
              className="ghost-button"
              onClick={() => edit({ kind: "assign", optionId: option.id })}
            >
              <Icon icon={plusIcon} />
              {text("alternativeAssign")}
            </button>
            <button
              type="button"
              className="ghost-button"
              onClick={() => open({ kind: "new", parentOptionId: option.id, dayId })}
            >
              <Icon icon={gitBranchIcon} />
              {text("alternativeAddNested")}
            </button>
            <button
              type="button"
              className="ghost-button danger-ghost"
              onClick={() => edit({ kind: "removeOption", optionId: option.id })}
            >
              <Icon icon={trashIcon} />
              {text("alternativeRemoveOption")}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
