import { Select } from "@base-ui/react/select";
import { Icon } from "@iconify/react";
import chevronDownIcon from "@iconify-icons/lucide/chevron-down";
import { type ReactNode, useCallback, useRef } from "react";
import { useTripText } from "~/features/trip/language";
import styles from "./Dropdown.module.css";

export type DropdownOption = {
  value: string;
  label: string;
  ariaLabel?: string;
  groupLabel?: string;
  muted?: boolean;
  icon?: ReactNode;
  disabled?: boolean;
  separatorAfter?: boolean;
};

export type DropdownProps = {
  value: string;
  options: readonly DropdownOption[];
  onChange: (value: string) => void;
  label: string;
  id?: string;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  compact?: boolean;
  placeholder?: string;
};

function DropdownItem({ option }: { option: DropdownOption }) {
  return (
    <>
      <Select.Item
        value={option.value}
        label={option.label}
        disabled={option.disabled}
        aria-label={option.ariaLabel}
        className={`${styles.option}${option.muted ? ` ${styles.muted}` : ""}`}
      >
        {option.icon ? (
          <span className={styles.icon} aria-hidden="true">
            {option.icon}
          </span>
        ) : null}
        <Select.ItemText>{option.label}</Select.ItemText>
      </Select.Item>
      {option.separatorAfter ? <Select.Separator className={styles.separator} /> : null}
    </>
  );
}

function DropdownItems({ options }: Pick<DropdownProps, "options">) {
  const rows: ReactNode[] = [];
  for (let index = 0; index < options.length; ) {
    const first = options[index++];
    if (!first) break;
    const item = <DropdownItem key={first.value} option={first} />;
    if (!first.groupLabel) {
      rows.push(item);
      continue;
    }
    const items = [item];
    let next = options[index];
    while (next && !next.groupLabel) {
      items.push(<DropdownItem key={next.value} option={next} />);
      next = options[++index];
    }
    rows.push(
      <Select.Group key={first.value}>
        <Select.GroupLabel className={styles.groupLabel}>{first.groupLabel}</Select.GroupLabel>
        {items}
      </Select.Group>,
    );
  }
  return rows;
}

export function Dropdown({
  value,
  options,
  onChange,
  label,
  id,
  disabled = false,
  required = false,
  className,
  compact = false,
  placeholder,
}: DropdownProps) {
  const text = useTripText();
  const displayPlaceholder = placeholder ?? text("select");
  const selected = options.find((option) => option.value === value);
  const portalContainer = useRef<HTMLElement | null>(null);
  const attachTrigger = useCallback((trigger: HTMLButtonElement | null) => {
    // Keep the list inside the active dialog's focus scope, outside its form layout.
    portalContainer.current = trigger?.closest<HTMLElement>('dialog, [role="dialog"]') ?? null;
  }, []);

  return (
    <div
      className={`${styles.root}${compact ? ` ${styles.compact}` : ""}${className ? ` ${className}` : ""}`}
    >
      <Select.Root<string>
        value={selected?.value ?? null}
        onValueChange={(next) => {
          if (next !== null) onChange(next);
        }}
        disabled={disabled || options.length === 0}
        required={required}
        modal={false}
      >
        <Select.Trigger
          ref={attachTrigger}
          id={id}
          aria-label={`${label}: ${selected?.ariaLabel ?? selected?.label ?? displayPlaceholder}`}
          className={`field-control ${styles.trigger}`}
        >
          {selected ? (
            <span className={`${styles.value}${selected.muted ? ` ${styles.muted}` : ""}`}>
              {selected.icon ? (
                <span className={styles.icon} aria-hidden="true">
                  {selected.icon}
                </span>
              ) : null}
              <span className={styles.text}>{selected.label}</span>
            </span>
          ) : (
            <span className={`${styles.value} ${styles.placeholder}`}>{displayPlaceholder}</span>
          )}
          <Icon icon={chevronDownIcon} aria-hidden="true" className={styles.chevron} />
        </Select.Trigger>
        <Select.Portal container={portalContainer} data-base-ui-swipe-ignore="">
          <Select.Positioner
            className={styles.positioner}
            positionMethod="fixed"
            align="start"
            sideOffset={4}
            collisionPadding={8}
            alignItemWithTrigger={false}
          >
            <Select.Popup aria-label={label} className={`menu-surface ${styles.list}`}>
              <DropdownItems options={options} />
            </Select.Popup>
          </Select.Positioner>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}
