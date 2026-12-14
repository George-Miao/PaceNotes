import { Menu } from "@base-ui/react/menu";
import { Icon } from "@iconify/react";
import ellipsisIcon from "@iconify-icons/lucide/ellipsis";
import branchIcon from "@iconify-icons/lucide/git-fork";
import hotelIcon from "@iconify-icons/lucide/hotel";
import mapPinPlusIcon from "@iconify-icons/lucide/map-pin-plus";
import noteIcon from "@iconify-icons/lucide/notebook-pen";
import ticketIcon from "@iconify-icons/lucide/ticket";
import trainIcon from "@iconify-icons/lucide/train-front";
import { useTripText } from "~/features/trip/language";
import styles from "./DayAddControl.module.css";

export type DayAddItemType = "note" | "reservation" | "lodging" | "transport";

const itemTypes: Array<{ type: DayAddItemType; icon: typeof noteIcon }> = [
  { type: "note", icon: noteIcon },
  { type: "reservation", icon: ticketIcon },
  { type: "lodging", icon: hotelIcon },
  { type: "transport", icon: trainIcon },
];

export function DayAddControl({
  dayLabel,
  menuOpen,
  onMenuOpenChange,
  onPlace,
  onAdd,
  onAlternative,
}: {
  dayLabel: string;
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
  onPlace: () => void;
  onAdd: (type: DayAddItemType) => void;
  onAlternative: () => void;
}) {
  const text = useTripText();

  return (
    <div className={styles.group}>
      <button
        type="button"
        data-place-trigger
        className={`primary-button ${styles.place}`}
        onClick={onPlace}
      >
        <Icon icon={mapPinPlusIcon} />
        {text("place")}
      </button>
      <Menu.Root open={menuOpen} onOpenChange={onMenuOpenChange} modal={false}>
        <Menu.Trigger
          className={`primary-button ${styles.more}`}
          aria-label={text("moreItemTypes", { date: dayLabel })}
        >
          <Icon icon={ellipsisIcon} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner className={styles.positioner} align="end" sideOffset={4}>
            <Menu.Popup
              className={styles.menu}
              aria-label={text("addItemToDay", { date: dayLabel })}
            >
              {itemTypes.map(({ type, icon }) => {
                const label = text(type);
                return (
                  <Menu.Item
                    key={type}
                    nativeButton
                    render={<button type="button" />}
                    aria-label={text("addType", { type: label.toLocaleLowerCase() })}
                    onClick={() => onAdd(type)}
                  >
                    <Icon icon={icon} />
                    {label}
                  </Menu.Item>
                );
              })}
              <Menu.Item nativeButton render={<button type="button" />} onClick={onAlternative}>
                <Icon icon={branchIcon} />
                {text("alternative")}
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </div>
  );
}
