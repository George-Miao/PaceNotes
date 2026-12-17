import { Dialog } from "@base-ui/react/dialog";
import { Icon } from "@iconify/react";
import gitBranchIcon from "@iconify-icons/lucide/git-branch";
import minusIcon from "@iconify-icons/lucide/minus";
import unlinkIcon from "@iconify-icons/lucide/unlink";
import { useId, useMemo, useState } from "react";
import { iconForItem } from "~/components/planner/item-icon";
import { Dropdown } from "~/components/ui/Dropdown";
import { Modal } from "~/components/ui/Modal";
import modalStyles from "~/components/ui/Modal.module.css";
import type { GooglePlaceView } from "~/features/google/google";
import { useGooglePlaceViews } from "~/features/google/use-place-views";
import {
  canShareItem,
  type Placement,
  type TripChoice,
  type TripOption,
} from "~/features/trip/alternatives";
import { useTripLanguage, useTripText } from "~/features/trip/language";
import type { ItineraryItem, TripDay } from "~/features/trip/model";
import type { AlternativeActions } from "./Controls";
import styles from "./Manager.module.css";

type Entry = Pick<Placement, "itemId" | "position" | "startTime" | "lodging"> & {
  dayId: string | null;
};
type Source = { choice: TripChoice; option: TripOption; label: string };
export type Catalog = {
  sources: ReadonlyMap<string, Source>;
  owners: ReadonlyMap<string, TripOption[]>;
  byId: ReadonlyMap<string, ItineraryItem>;
  common: Entry[];
  days: TripDay[];
  places: ReadonlyMap<string, GooglePlaceView>;
};

export function useCatalog(
  choices: TripChoice[],
  items: ItineraryItem[],
  days: TripDay[],
  places: ReadonlyMap<string, GooglePlaceView>,
): Catalog {
  const text = useTripText();
  return useMemo(() => {
    const sources = new Map<string, Source>();
    const owners = new Map<string, TripOption[]>();
    for (const choice of choices) {
      for (const option of choice.options) {
        const label = text("alternativeLabel", { choice: choice.name, option: option.name });
        sources.set(option.id, { choice, option, label });
        for (const { itemId } of option.placements) {
          const linked = owners.get(itemId);
          if (linked) linked.push(option);
          else owners.set(itemId, [option]);
        }
      }
    }
    const byId = new Map<string, ItineraryItem>();
    const common: Entry[] = [];
    items.forEach((item, position) => {
      byId.set(item.id, item);
      // Hidden placements also have a null canonical day. They are not inbox items.
      if (!owners.has(item.id)) {
        const { id, dayId, startTime, lodging } = item;
        common.push({ itemId: id, position, dayId, startTime, lodging });
      }
    });
    return { sources, owners, byId, common, days, places };
  }, [choices, items, days, places, text]);
}

// Management only needs the first place that supplies an otherwise missing title.
export function useItemTitles({ byId, places }: Catalog, ids: string[]) {
  const text = useTripText();
  const missing: string[] = [];
  const titlePlaces = new Map<string, string>();
  for (const id of ids) {
    const item = byId.get(id);
    if (!item || item.title) continue;
    const place = item.place ?? item.transport?.from ?? item.transport?.to;
    if (!place) continue;
    titlePlaces.set(id, place.placeId);
    if (!places.has(place.placeId)) missing.push(place.placeId);
  }
  const { places: resolved } = useGooglePlaceViews(missing, useTripLanguage());
  return (id: string) => {
    const item = byId.get(id);
    if (!item) return text("expenseItineraryItem");
    if (item.title) return item.title;
    const place = titlePlaces.get(id);
    return (place && (places.get(place) ?? resolved.get(place))?.displayName) || text(item.type);
  };
}

export function DateField({
  days,
  value,
  onChange,
  compact = false,
}: {
  days: TripDay[];
  value: string;
  onChange: (dayId: string) => void;
  compact?: boolean;
}) {
  const text = useTripText();
  const id = useId();
  return (
    <div className="field">
      {!compact && <label htmlFor={id}>{text("date")}</label>}
      <Dropdown
        id={id}
        compact={compact}
        label={text("date")}
        value={value}
        options={days.map((day) => ({ value: day.id, label: day.date }))}
        onChange={onChange}
      />
    </div>
  );
}

function EntryLabel({ catalog, entry, title }: { catalog: Catalog; entry: Entry; title: string }) {
  const item = catalog.byId.get(entry.itemId);
  if (!item) return null;
  return (
    <span className={styles.entry}>
      {entry.startTime && <time>{entry.startTime}</time>}
      <Icon icon={iconForItem(item)} />
      <span>{title}</span>
      {entry.lodging && (
        <small>
          {entry.lodging.startDate} - {entry.lodging.endDate}
        </small>
      )}
    </span>
  );
}

export function ItemPicker({
  catalog,
  entries,
  selection,
  onChange,
}: {
  catalog: Catalog;
  entries: Entry[];
  selection: ReadonlySet<string> | string;
  onChange: (id: string) => void;
}) {
  const text = useTripText();
  const name = useId();
  const title = useItemTitles(
    catalog,
    entries.map((entry) => entry.itemId),
  );
  const groups = useMemo(() => {
    const byDay = new Map<string | null, Entry[]>();
    for (const entry of entries) {
      const group = byDay.get(entry.dayId);
      if (group) group.push(entry);
      else byDay.set(entry.dayId, [entry]);
    }
    for (const group of byDay.values()) group.sort((a, b) => a.position - b.position);
    return byDay;
  }, [entries]);
  if (!entries.length)
    return (
      <div className={styles.empty}>
        <Icon icon={gitBranchIcon} />
        {text("alternativeNoItems")}
      </div>
    );
  const group = (dayId: string | null, label: string) => {
    const rows = groups.get(dayId);
    return (
      rows && (
        <fieldset key={dayId ?? ""}>
          <legend>{label}</legend>
          {rows.map((row) => {
            const label = title(row.itemId);
            return (
              <label className={styles.check} key={row.itemId}>
                <input
                  type={typeof selection === "string" ? "radio" : "checkbox"}
                  name={name}
                  aria-label={label}
                  checked={
                    typeof selection === "string"
                      ? selection === row.itemId
                      : selection.has(row.itemId)
                  }
                  onChange={() => onChange(row.itemId)}
                />
                <EntryLabel catalog={catalog} entry={row} title={label} />
              </label>
            );
          })}
        </fieldset>
      )
    );
  };
  return (
    <div className={styles.picker}>
      {catalog.days.map((day) => group(day.id, day.date))}
      {group(null, text("placesToVisit"))}
    </div>
  );
}

export function AssignItem({
  actions,
  catalog,
  choice,
  option,
  cancel,
  close,
}: {
  actions: AlternativeActions;
  catalog: Catalog;
  choice: TripChoice;
  option: TripOption;
  cancel: () => void;
  close: () => void;
}) {
  const text = useTripText();
  const [sourceId, setSourceId] = useState("");
  const [itemId, setItemId] = useState("");
  const [copy, setCopy] = useState(false);
  const [date, setDate] = useState<string>();
  const source = catalog.sources.get(sourceId);
  const entries = source?.option.placements ?? catalog.common;
  const selected = entries.find((entry) => entry.itemId === itemId);
  const dayId = date ?? selected?.dayId ?? choice.dayId;
  const requiredCopy = !!selected && !canShareItem(actions.choices, option.id, itemId);
  const separate = requiredCopy || copy;
  const stale =
    (sourceId && !source) || (itemId && !selected) || !catalog.days.some((day) => day.id === dayId);
  const sourceLabel = useId();
  const change = actions.change;
  if (!change) return null;
  return (
    <Modal title={text("alternativeAssign")} onClose={cancel} wide>
      <form
        className={`${modalStyles.form} ${styles.manager}`}
        onSubmit={(event) => {
          event.preventDefault();
          if (stale || !selected) return;
          const result = change({
            kind: "assign",
            optionId: option.id,
            itemId,
            ...(source && { fromOptionId: source.option.id }),
            ...(separate && { newId: crypto.randomUUID() }),
            ...(dayId !== selected.dayId && { dayId }),
          });
          if (result === false) return;
          if (result === undefined) close();
          else cancel();
        }}
      >
        <strong>{text("alternativeParent", { name: option.name })}</strong>
        <div className="field">
          <label htmlFor={sourceLabel}>{text("alternativeSource")}</label>
          <Dropdown
            id={sourceLabel}
            label={text("alternativeSource")}
            value={sourceId}
            options={[
              { value: "", label: text("alternativeCommon") },
              ...Array.from(catalog.sources.values())
                .filter((other) => other.option.id !== option.id && other.option.placements.length)
                .map((other) => ({ value: other.option.id, label: other.label })),
            ]}
            onChange={(id) => {
              setSourceId(id);
              setItemId("");
              setDate(undefined);
              setCopy(false);
            }}
          />
        </div>
        <ItemPicker
          catalog={catalog}
          entries={entries}
          selection={itemId}
          onChange={(id) => {
            setItemId(id);
            setDate(undefined);
          }}
        />
        {selected && <DateField days={catalog.days} value={dayId} onChange={setDate} />}
        <div className={styles.stack}>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={separate}
              disabled={requiredCopy}
              onChange={(event) => setCopy(event.target.checked)}
            />
            {text("alternativeSeparate")}
          </label>
          <small>
            {text(
              separate
                ? "alternativeSeparateHint"
                : source
                  ? "alternativeLinkedHint"
                  : "alternativeCommonHint",
            )}
          </small>
        </div>
        {stale && (
          <p role="alert" className="field-error">
            {text("tripChanged")}
          </p>
        )}
        <div className={modalStyles.actions}>
          <Dialog.Close className="ghost-button">{text("cancel")}</Dialog.Close>
          <button type="submit" className="primary-button" disabled={!selected || !!stale}>
            {text("expenseAdd")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export type ItemAction = { kind: "remove" | "separate"; optionId: string; itemId: string };

export function OptionItems({
  catalog,
  option,
  title,
  showDates,
  edit,
}: {
  catalog: Catalog;
  option: TripOption;
  title: (id: string) => string;
  showDates: boolean;
  edit?: (action: ItemAction) => void;
}) {
  const text = useTripText();
  const labelId = useId();
  if (!option.placements.length) return null;
  const entries = option.placements.toSorted(
    (a, b) => a.dayId.localeCompare(b.dayId) || a.position - b.position,
  );
  return (
    <ul className={styles.items}>
      {entries.map((entry, index) => {
        const { itemId } = entry;
        const description = `${labelId}-${index}`;
        const others = catalog.owners.get(itemId)?.filter((other) => other.id !== option.id);
        const showDate = showDates && entries[index - 1]?.dayId !== entry.dayId;
        return (
          <li key={itemId} className={styles.item}>
            {showDate && <time className={styles.day}>{entry.dayId}</time>}
            <div id={description}>
              <EntryLabel catalog={catalog} entry={entry} title={title(itemId)} />
              <small className={others?.length ? undefined : "sr-only"}>
                <span className="sr-only">{entry.dayId} </span>
                {others?.length
                  ? text("alternativeSharedWith", {
                      names: others.map((other) => other.name).join(", "),
                    })
                  : text("alternativeOnly")}
              </small>
            </div>
            {edit && (
              <div className={styles.tools}>
                {others?.length ? (
                  <button
                    type="button"
                    className="icon-button"
                    aria-describedby={description}
                    aria-label={text("alternativeSeparate")}
                    title={text("alternativeSeparate")}
                    onClick={() => edit({ kind: "separate", itemId, optionId: option.id })}
                  >
                    <Icon icon={unlinkIcon} />
                  </button>
                ) : null}
                <button
                  type="button"
                  className="icon-button danger-icon"
                  aria-describedby={description}
                  aria-label={text("alternativeRemove")}
                  title={text("alternativeRemove")}
                  onClick={() => edit({ kind: "remove", itemId, optionId: option.id })}
                >
                  <Icon icon={minusIcon} />
                </button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
