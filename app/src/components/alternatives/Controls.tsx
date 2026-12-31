import { Menu } from "@base-ui/react/menu";
import { Icon } from "@iconify/react";
import calendarIcon from "@iconify-icons/lucide/calendar";
import checkIcon from "@iconify-icons/lucide/check";
import chevronDownIcon from "@iconify-icons/lucide/chevron-down";
import gitBranchIcon from "@iconify-icons/lucide/git-branch";
import gitCompareIcon from "@iconify-icons/lucide/git-compare";
import hotelIcon from "@iconify-icons/lucide/hotel";
import listTreeIcon from "@iconify-icons/lucide/list-tree";
import mapPinIcon from "@iconify-icons/lucide/map-pin";
import noteIcon from "@iconify-icons/lucide/notebook-pen";
import pencilIcon from "@iconify-icons/lucide/pencil";
import plusIcon from "@iconify-icons/lucide/plus";
import ticketIcon from "@iconify-icons/lucide/ticket";
import trainIcon from "@iconify-icons/lucide/train-front";
import { useCallback, useId, useRef } from "react";
import { MarkdownExcerpt } from "~/components/ui/MarkdownExcerpt";
import {
  type AlternativeChange,
  activeChoices,
  choiceDays,
  type OptionSelection,
  selectOption,
  type TripChoice,
} from "~/features/trip/alternatives";
import { useTripText } from "~/features/trip/language";
import type { TripItem } from "~/features/trip/model";
import styles from "./Controls.module.css";

export type AlternativePanel =
  | { kind: "list" }
  | { kind: "new"; dayId: string; parentOptionId?: string }
  | { kind: "manage"; choiceId: string }
  | { kind: "compare"; choiceId: string };

type PlannerChange =
  | Exclude<AlternativeChange, { kind: "select" }>
  | { kind: "select"; optionIds: string[] };

export type AlternativeActions = {
  offline?: boolean;
  choices: TripChoice[];
  displayed: OptionSelection;
  show: (displayed: OptionSelection) => void;
  open: (panel: AlternativePanel) => void;
  change?: (change: PlannerChange) => boolean | undefined;
  add?: (optionId: string, dayId: string, type: TripItem["type"]) => void;
};

export function ChoiceNotice({ show }: { show: () => void }) {
  const text = useTripText();
  return (
    <div className={styles.notice}>
      <span role="status">{text("alternativeChanged")}</span>
      <button type="button" className="text-button" onClick={show}>
        {text("alternativeShow")}
      </button>
    </div>
  );
}

export function SelectRoute({
  selected,
  number,
  onSelect,
}: {
  selected: boolean;
  number?: number;
  onSelect: () => void;
}) {
  const text = useTripText();
  const label = text(selected ? "alternativeSelected" : "alternativeSelect");
  return (
    <button
      type="button"
      title={label}
      aria-label={number ? `${text("comparisonRoute", { number })}: ${label}` : label}
      disabled={selected}
      onClick={onSelect}
    >
      <Icon icon={checkIcon} aria-hidden="true" />
    </button>
  );
}

export function ChoiceSelector({
  actions,
  choice,
  dayId,
  compact = false,
}: {
  actions: AlternativeActions;
  choice: TripChoice;
  dayId: string;
  compact?: boolean;
}) {
  const text = useTripText();
  const selectedDescription = useId();
  const { choices, displayed, open, show, change, add } = actions;
  const option = choice.options.find((candidate) => candidate.id === displayed[choice.id]);
  if (!option) return null;
  const selectedId =
    choice.parentOptionId === null || activeChoices(choices).includes(choice)
      ? choice.selectedId
      : null;
  const manage = text(change ? "alternativeManage" : "alternativeView");
  const days = compact ? undefined : choiceDays(choices, choice.id);
  const dates = days && text("alternativeDates", { dates: days.join(", ") });
  const label = text("alternativeLabel", { choice: choice.name, option: option.name });
  const selected = option.id === selectedId;

  return (
    <div className={compact ? `${styles.selector} ${styles.compact}` : styles.selector}>
      <div className={styles.row}>
        <Menu.Root modal={false}>
          <Menu.Trigger
            className={styles.trigger}
            aria-label={label}
            aria-description={dates}
            title={label}
          >
            {!compact && <Icon icon={gitBranchIcon} />}
            <span className={styles.names}>
              {!compact && <span className={styles.choice}>{choice.name}</span>}
              <span>{option.name}</span>
            </span>
            <Icon icon={chevronDownIcon} />
            {days && days.length > 1 && (
              <span className={styles.days} title={dates}>
                <Icon icon={calendarIcon} />
                {days.length}
              </span>
            )}
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner className={styles.positioner} align="start" sideOffset={4}>
              <Menu.Popup className={styles.menu} aria-label={choice.name}>
                <div className={styles.context}>
                  {choice.name}
                  {dates && <small>{dates}</small>}
                </div>
                {choice.options.map((candidate) => (
                  <Menu.Item
                    key={candidate.id}
                    nativeButton
                    render={<button type="button" />}
                    aria-label={candidate.name}
                    aria-describedby={candidate.id === selectedId ? selectedDescription : undefined}
                    aria-current={candidate.id === option.id}
                    onClick={() => show(selectOption(choices, displayed, candidate.id))}
                  >
                    <span>{candidate.name}</span>
                    {candidate.id === selectedId ? (
                      <>
                        <Icon icon={checkIcon} className={styles.check} aria-hidden="true" />
                        <span id={selectedDescription} className="sr-only">
                          {text("alternativeSelected")}
                        </span>
                      </>
                    ) : null}
                  </Menu.Item>
                ))}
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
        {add ? <AddToOption compact onAdd={(type) => add(option.id, dayId, type)} /> : null}
        <button
          type="button"
          title={manage}
          aria-label={manage}
          onClick={() => open({ kind: "manage", choiceId: choice.id })}
        >
          <Icon icon={change ? pencilIcon : listTreeIcon} aria-hidden="true" />
        </button>
        {!actions.offline && (
          <button
            type="button"
            title={text("alternativeCompare")}
            aria-label={text("alternativeCompare")}
            onClick={() => open({ kind: "compare", choiceId: choice.id })}
          >
            <Icon icon={gitCompareIcon} />
          </button>
        )}
        {change || selected ? (
          <SelectRoute
            selected={selected}
            onSelect={() => change?.({ kind: "select", optionIds: [option.id] })}
          />
        ) : null}
      </div>
      {!compact && option.note ? (
        <div className={styles.note}>
          <MarkdownExcerpt source={option.note} />
        </div>
      ) : null}
    </div>
  );
}

const itemTypes = [
  ["place", mapPinIcon],
  ["note", noteIcon],
  ["reservation", ticketIcon],
  ["lodging", hotelIcon],
  ["transport", trainIcon],
] as const;

export function AddToOption({
  onAdd,
  compact = false,
}: {
  onAdd: (type: TripItem["type"]) => void;
  compact?: boolean;
}) {
  const text = useTripText();
  return (
    <ActionMenu
      label={text("alternativeAddItem")}
      icon={plusIcon}
      caption={compact ? null : text("expenseAdd")}
      items={itemTypes.map(([type, icon]) => ({
        icon,
        label: text(type),
        ariaLabel: text("alternativeAddType", { type: text(type) }),
        onClick: () => onAdd(type),
      }))}
    />
  );
}

export function ActionMenu({
  label,
  icon,
  items,
  caption,
}: {
  label: string;
  icon: typeof plusIcon;
  items: {
    icon: typeof plusIcon;
    label: string;
    ariaLabel?: string;
    danger?: boolean;
    onClick: () => void;
  }[];
  caption?: string | null;
}) {
  const portal = useRef<HTMLElement | null>(null);
  const attach = useCallback((trigger: HTMLButtonElement | null) => {
    portal.current = trigger?.closest<HTMLElement>('dialog, [role="dialog"]') ?? null;
  }, []);
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger
        ref={attach}
        className={caption ? "secondary-button" : "icon-button"}
        aria-label={label}
        title={label}
      >
        <Icon icon={icon} aria-hidden="true" />
        {caption}
      </Menu.Trigger>
      <Menu.Portal container={portal}>
        <Menu.Positioner
          className={styles.positioner}
          align="end"
          sideOffset={4}
          positionMethod="fixed"
        >
          <Menu.Popup className={styles.menu} aria-label={label}>
            {items.map((item) => (
              <Menu.Item
                key={item.label}
                nativeButton
                render={<button type="button" />}
                aria-label={item.ariaLabel}
                data-danger={item.danger || undefined}
                onClick={item.onClick}
              >
                <Icon icon={item.icon} aria-hidden="true" />
                {item.label}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
