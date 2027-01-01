import { Menu } from "@base-ui/react/menu";
import { Icon } from "@iconify/react";
import arrowDownIcon from "@iconify-icons/lucide/arrow-down";
import arrowLeftIcon from "@iconify-icons/lucide/arrow-left";
import arrowRightIcon from "@iconify-icons/lucide/arrow-right";
import arrowUpIcon from "@iconify-icons/lucide/arrow-up";
import bedDoubleIcon from "@iconify-icons/lucide/bed-double";
import calendarCheckIcon from "@iconify-icons/lucide/calendar-check";
import chevronDownIcon from "@iconify-icons/lucide/chevron-down";
import chevronUpIcon from "@iconify-icons/lucide/chevron-up";
import clockIcon from "@iconify-icons/lucide/clock-3";
import copyIcon from "@iconify-icons/lucide/copy";
import mapPinIcon from "@iconify-icons/lucide/map-pin";
import minusIcon from "@iconify-icons/lucide/minus";
import pencilIcon from "@iconify-icons/lucide/pencil";
import plusIcon from "@iconify-icons/lucide/plus";
import routeIcon from "@iconify-icons/lucide/route";
import trashIcon from "@iconify-icons/lucide/trash-2";
import { type ReactNode, useEffect, useMemo, useRef } from "react";
import type { CalendarSegment } from "~/features/trip/calendar-layout";
import { createTripText } from "~/features/trip/language";
import type { TripItem, TripLanguage } from "~/features/trip/model";
import type { AdjustmentAction } from "./calendar-item-gestures";
import type { CalendarEditing } from "./Grid";
import styles from "./Menus.module.css";

export type CalendarItemAction =
  | "earlier"
  | "later"
  | "previous-day"
  | "next-day"
  | "move-up"
  | "move-down"
  | "shorter"
  | "longer"
  | "flexible"
  | "duplicate"
  | "edit"
  | "delete";

export type CalendarAddType = "place" | "reservation" | "lodging" | "transport";
export type CalendarMenuPosition = { left: number; top: number };
export type CalendarMenuState =
  | {
      type: "item";
      segment: CalendarSegment;
      position: CalendarMenuPosition;
      focusFirst: boolean;
    }
  | {
      type: "lodging";
      item: TripItem;
      position: CalendarMenuPosition;
      focusFirst: boolean;
    }
  | {
      type: "all-day";
      dayId: string;
      position: CalendarMenuPosition;
      focusFirst: boolean;
    }
  | {
      type: "empty";
      dayId: string;
      startTime: string;
      position: CalendarMenuPosition;
      focusFirst: boolean;
    };

type EntryCommands = Pick<
  CalendarEditing,
  "canReorderItem" | "onReorderItem" | "onDuplicateItem" | "onDeleteItem" | "onMakeFlexible"
>;

type CalendarMenuCommands = EntryCommands & {
  titleForItem: (item: TripItem) => string;
  owners: ReadonlyMap<string, string>;
  edit: (item: TripItem) => void;
  adjust: (segment: CalendarSegment, action: AdjustmentAction) => void;
  add: (
    type: CalendarAddType,
    dayId: string,
    startTime: string | null,
    position: CalendarMenuPosition,
  ) => void;
  close: () => void;
};

export function CalendarMenus({
  menu,
  language,
  commands,
}: {
  menu: CalendarMenuState | null;
  language: TripLanguage;
  commands: CalendarMenuCommands;
}) {
  if (!menu) return null;
  if (menu.type === "item" || menu.type === "lodging") {
    const item = menu.type === "item" ? menu.segment.item : menu.item;
    return (
      <EntryMenu
        item={item}
        title={commands.titleForItem(item)}
        position={menu.position}
        language={language}
        focusFirst={menu.focusFirst}
        owned={commands.owners.has(item.id)}
        commands={commands}
        onEdit={() => commands.edit(item)}
        onAdjust={menu.type === "item" ? (action) => commands.adjust(menu.segment, action) : null}
        onClose={commands.close}
      />
    );
  }

  return (
    <AddActions
      type={menu.type}
      position={menu.position}
      language={language}
      focusFirst={menu.focusFirst}
      onAdd={(type) =>
        commands.add(type, menu.dayId, menu.type === "empty" ? menu.startTime : null, menu.position)
      }
      onClose={commands.close}
    />
  );
}

function ContextMenuSurface({
  label,
  position,
  children,
  focusFirst,
  onClose,
}: {
  label: string;
  position: CalendarMenuPosition;
  focusFirst: boolean;
  children: ReactNode;
  onClose: () => void;
}) {
  const focusOnEntry = useRef(focusFirst);
  const restoreFocus = useRef(false);
  const anchor = useMemo(() => {
    const rect = new DOMRect(position.left, position.top, 0, 0);
    return { getBoundingClientRect: () => rect };
  }, [position]);

  useEffect(() => {
    window.addEventListener("resize", onClose);
    return () => window.removeEventListener("resize", onClose);
  }, [onClose]);

  // The originating row owns its gestures so a menu trigger never competes with dragging.
  return (
    <Menu.Root
      open
      modal={false}
      onOpenChange={(open, details) => {
        if (open) return;
        restoreFocus.current = details.reason === "escape-key";
        onClose();
      }}
    >
      <Menu.Portal>
        <Menu.Positioner
          className={styles.actionPositioner}
          anchor={anchor}
          align="start"
          positionMethod="fixed"
          collisionPadding={4}
          collisionAvoidance={{ side: "shift", align: "shift" }}
          sticky
        >
          <Menu.Popup
            className={`menu-surface ${styles.actionMenu}`}
            aria-label={label}
            finalFocus={() => restoreFocus.current}
            onFocus={(event) => {
              if (!focusOnEntry.current) return;
              focusOnEntry.current = false;
              if (event.target === event.currentTarget) {
                event.currentTarget
                  .querySelector<HTMLElement>('[role="menuitem"]')
                  ?.focus({ preventScroll: true });
              }
            }}
          >
            {children}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function EntryMenu({
  item,
  title,
  position,
  focusFirst,
  language,
  owned,
  commands,
  onEdit,
  onAdjust,
  onClose,
}: {
  item: TripItem;
  title: string;
  position: CalendarMenuPosition;
  focusFirst: boolean;
  language: TripLanguage;
  owned: boolean;
  commands: EntryCommands;
  onEdit: () => void;
  onAdjust: ((action: AdjustmentAction) => void) | null;
  onClose: () => void;
}) {
  const text = createTripText(language);
  const directions = [
    ...(onAdjust
      ? ([
          ["previous-day", arrowLeftIcon, text("previousDay"), false],
          ["next-day", arrowRightIcon, text("nextDay"), false],
          ["earlier", arrowUpIcon, text("earlier15"), false],
          ["later", arrowDownIcon, text("later15"), false],
        ] as const)
      : []),
    ["move-up", chevronUpIcon, text("moveUp", { title }), !commands.canReorderItem(item, -1)],
    ["move-down", chevronDownIcon, text("moveDown", { title }), !commands.canReorderItem(item, 1)],
  ] as const;
  const actions = [
    ["edit", pencilIcon, text("edit")],
    ["duplicate", copyIcon, text("duplicate")],
    ...(onAdjust
      ? ([
          ["longer", plusIcon, text("longer15")],
          ["shorter", minusIcon, text("shorter15")],
        ] as const)
      : []),
    ...(item.startTime && item.type !== "reservation" && onAdjust
      ? ([["flexible", clockIcon, text("makeFlexible")]] as const)
      : []),
    ["delete", trashIcon, owned ? text("alternativeRemove") : text("delete")],
  ] as const;
  const run = (action: CalendarItemAction) => {
    if (action === "duplicate") commands.onDuplicateItem(item);
    else if (action === "flexible") commands.onMakeFlexible(item);
    else if (action === "edit") onEdit();
    else if (action === "delete") commands.onDeleteItem(item);
    else if (action === "move-up") commands.onReorderItem(item, -1);
    else if (action === "move-down") commands.onReorderItem(item, 1);
    else onAdjust?.(action);
  };

  return (
    <ContextMenuSurface
      label={text("calendarActions", { title })}
      focusFirst={focusFirst}
      position={position}
      onClose={onClose}
    >
      {item.type !== "lodging" && (
        <div className={styles.actionDirections}>
          {directions.map(([action, icon, label, disabled]) => (
            <Menu.Item
              className={styles.directionAction}
              key={action}
              nativeButton
              render={<button type="button" />}
              label={label}
              aria-label={label}
              title={label}
              disabled={disabled}
              onClick={() => run(action)}
            >
              <Icon icon={icon} />
            </Menu.Item>
          ))}
        </div>
      )}
      {actions.map(([action, icon, label]) => (
        <Menu.Item
          className={`${styles.menuAction}${action === "delete" ? ` ${styles.dangerAction}` : ""}`}
          key={action}
          nativeButton
          render={<button type="button" />}
          onClick={() => run(action)}
        >
          <Icon icon={icon} />
          <span>{label}</span>
        </Menu.Item>
      ))}
    </ContextMenuSurface>
  );
}

function AddActions({
  type,
  position,
  focusFirst,
  language,
  onAdd,
  onClose,
}: {
  type: "all-day" | "empty";
  position: CalendarMenuPosition;
  focusFirst: boolean;
  language: TripLanguage;
  onAdd: (type: CalendarAddType) => void;
  onClose: () => void;
}) {
  const text = createTripText(language);
  const actions =
    type === "all-day"
      ? ([["lodging", bedDoubleIcon, text("addLodging")]] as const)
      : ([
          ["place", mapPinIcon, text("calendarAddPlace")],
          ["reservation", calendarCheckIcon, text("addReservation")],
          ["transport", routeIcon, text("addTransport")],
        ] as const);

  return (
    <ContextMenuSurface
      label={text("calendarAddItem")}
      position={position}
      focusFirst={focusFirst}
      onClose={onClose}
    >
      {actions.map(([action, icon, label]) => (
        <Menu.Item
          className={styles.menuAction}
          key={action}
          nativeButton
          render={<button type="button" />}
          onClick={() => onAdd(action)}
        >
          <Icon icon={icon} />
          <span>{label}</span>
        </Menu.Item>
      ))}
    </ContextMenuSurface>
  );
}
