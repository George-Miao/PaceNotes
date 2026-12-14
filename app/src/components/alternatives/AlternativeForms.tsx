import { useId, useMemo, useState } from "react";
import { Dropdown } from "~/components/ui/Dropdown";
import { Modal } from "~/components/ui/Modal";
import modalStyles from "~/components/ui/Modal.module.css";
import { selectOption, type TripChoice, type TripOption } from "~/features/trip/alternatives";
import { useTripText } from "~/features/trip/language";
import type { AlternativeActions, AlternativePanel } from "./AlternativeControls";
import { type Catalog, DateField, ItemPicker } from "./AlternativeItems";
import styles from "./AlternativeManager.module.css";

function NameField({
  label,
  value,
  set,
}: {
  label: string;
  value: string;
  set: (name: string) => void;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="text"
        required
        maxLength={120}
        value={value}
        onChange={(event) => set(event.target.value)}
      />
    </label>
  );
}

function FormActions({
  cancel,
  submit,
  valid,
  stale,
}: {
  cancel: () => void;
  submit: string;
  valid: boolean;
  stale: boolean;
}) {
  const text = useTripText();
  return (
    <>
      {stale && (
        <p role="alert" className="field-error">
          {text("tripChanged")}
        </p>
      )}
      <div className={modalStyles.actions}>
        <button type="button" className="ghost-button" onClick={cancel}>
          {text("cancel")}
        </button>
        <button type="submit" className="primary-button" disabled={!valid || stale}>
          {submit}
        </button>
      </div>
    </>
  );
}

export function CreateChoice({
  actions,
  panel,
  catalog,
  close,
}: {
  actions: AlternativeActions;
  panel: Extract<AlternativePanel, { kind: "new" }>;
  catalog: Catalog;
  close: () => void;
}) {
  const text = useTripText();
  const [dayId, setDayId] = useState(panel.dayId);
  const [name, setName] = useState("");
  const [optionName, setOptionName] = useState("");
  const [selection, setSelection] = useState(() => new Set<string>());
  const parent = panel.parentOptionId ? catalog.sources.get(panel.parentOptionId) : undefined;
  const entries = useMemo(() => {
    const common = catalog.common.filter((entry) => entry.dayId !== null);
    return parent ? common.concat(parent.option.placements) : common;
  }, [catalog.common, parent]);
  const missing = useMemo(() => {
    if (!selection.size) return false;
    let count = 0;
    for (const entry of entries) if (selection.has(entry.itemId)) count++;
    return count !== selection.size;
  }, [entries, selection]);
  const stale =
    missing || (!!panel.parentOptionId && !parent) || !catalog.days.some((day) => day.id === dayId);
  const valid = !!name.trim() && !!optionName.trim();
  const { choices, displayed, change, show, open } = actions;
  if (!change) return null;
  return (
    <Modal
      title={text(panel.parentOptionId ? "alternativeAddNested" : "alternativeAdd")}
      onClose={close}
      wide
    >
      <form
        className={`${modalStyles.form} ${styles.manager}`}
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid || stale) return;
          const id = crypto.randomUUID();
          const optionId = crypto.randomUUID();
          const result = change({
            kind: "create",
            id,
            dayId,
            name: name.trim(),
            optionId,
            optionName: optionName.trim(),
            ...(parent && { parentOptionId: parent.option.id }),
            itemIds: [...selection],
          });
          if (result === false) return;
          const path = parent ? selectOption(choices, displayed, parent.option.id) : displayed;
          show({ ...path, [id]: optionId });
          open({ kind: "manage", choiceId: id });
        }}
      >
        {parent && <strong>{text("alternativeParent", { name: parent.label })}</strong>}
        <div className={styles.fields}>
          <NameField label={text("alternativeName")} value={name} set={setName} />
          <NameField label={text("alternativeFirst")} value={optionName} set={setOptionName} />
          <DateField days={catalog.days} value={dayId} onChange={setDayId} />
        </div>
        <div className={styles.stack}>
          <p>{text("alternativeChooseItems")}</p>
          <ItemPicker
            catalog={catalog}
            entries={entries}
            selection={selection}
            onChange={(id) =>
              setSelection((current) => {
                const next = new Set(current);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })
            }
          />
        </div>
        <FormActions
          cancel={close}
          submit={text("alternativeCreate")}
          valid={valid}
          stale={stale}
        />
      </form>
    </Modal>
  );
}

export function OptionForm({
  actions,
  choice,
  option,
  rename,
  cancel,
  close,
}: {
  actions: AlternativeActions;
  choice: TripChoice;
  option?: TripOption;
  rename: boolean;
  cancel: () => void;
  close: () => void;
}) {
  const text = useTripText();
  const { change, choices, displayed, show } = actions;
  const adding = !option && !rename;
  const title = text(
    adding ? "alternativeAddOption" : rename ? "alternativeEditName" : "alternativeEditOption",
  );
  const currentName = rename ? choice.name : (option?.name ?? "");
  const currentNote = option?.note ?? "";
  const [baseline] = useState({ name: currentName, note: currentNote });
  const [name, setName] = useState(currentName);
  const [note, setNote] = useState(currentNote);
  const [source, setSource] = useState(displayed[choice.id] ?? choice.selectedId);
  const sourceLabel = useId();
  const stale =
    currentName !== baseline.name ||
    currentNote !== baseline.note ||
    (adding && !!source && !choice.options.some((candidate) => candidate.id === source));
  const valid = !!name.trim() && (name.trim() !== currentName || note !== currentNote);
  if (!change) return null;
  return (
    <Modal title={title} onClose={cancel}>
      <form
        className={`${modalStyles.form} ${styles.manager}`}
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid || stale) return;
          if (rename || option) {
            const result = option
              ? change({ kind: "editOption", optionId: option.id, name: name.trim(), note })
              : change({ kind: "editChoice", choiceId: choice.id, name: name.trim() });
            if (result !== false) cancel();
            return;
          }
          const optionId = crypto.randomUUID();
          const result = change({
            kind: "addOption",
            choiceId: choice.id,
            optionId,
            name: name.trim(),
            note,
            ...(source && { copyFromId: source }),
          });
          if (result === false) return;
          const path = selectOption(choices, displayed, source || choice.selectedId);
          show({ ...path, [choice.id]: optionId });
          close();
        }}
      >
        <NameField
          label={text(rename ? "alternativeName" : "alternativeOptionName")}
          value={name}
          set={setName}
        />
        {adding && (
          <div className={styles.stack}>
            <div className="field">
              <label htmlFor={sourceLabel}>{text("alternativeStart")}</label>
              <Dropdown
                id={sourceLabel}
                label={text("alternativeStart")}
                value={source}
                onChange={setSource}
                options={[
                  ...choice.options.map((candidate) => ({
                    value: candidate.id,
                    label: text("alternativeLinked", { name: candidate.name }),
                  })),
                  { value: "", label: text("alternativeEmpty") },
                ]}
              />
            </div>
            {source && <small>{text("alternativeCopyHint")}</small>}
            <small>{text("alternativeNewHint")}</small>
          </div>
        )}
        {!rename && (
          <div className={styles.stack}>
            <label className="field">
              <span>{text("alternativeOptionNote")}</span>
              <textarea
                rows={4}
                maxLength={4000}
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
            <small>{text("markdownSupported")}</small>
          </div>
        )}
        <FormActions
          cancel={cancel}
          submit={adding ? title : text("expenseSave")}
          valid={valid}
          stale={stale}
        />
      </form>
    </Modal>
  );
}
