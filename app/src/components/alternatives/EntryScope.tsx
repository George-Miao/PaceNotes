import { Menu } from "@base-ui/react/menu";
import { Icon } from "@iconify/react";
import ellipsisIcon from "@iconify-icons/lucide/ellipsis";
import branchIcon from "@iconify-icons/lucide/git-branch";
import trashIcon from "@iconify-icons/lucide/trash-2";
import unlinkIcon from "@iconify-icons/lucide/unlink";
import { useTripText } from "~/features/trip/language";
import controls from "./Controls.module.css";
import styles from "./EntryScope.module.css";

export function EntryScope({
  option,
  shared,
  onRemove,
  onDelete,
}: {
  option: string;
  shared: boolean;
  onRemove: () => void;
  onDelete: () => void;
}) {
  const text = useTripText();
  const label = text("alternativeSchedule", { option });
  return (
    <div className={styles.context}>
      <Menu.Root modal={false}>
        <Menu.Trigger className={styles.route} title={label}>
          <Icon icon={branchIcon} aria-hidden="true" />
          <span>{label}</span>
          <Icon icon={ellipsisIcon} aria-hidden="true" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner className={controls.positioner} align="start" sideOffset={4}>
            <Menu.Popup className={controls.menu} aria-label={label}>
              <Menu.Item nativeButton render={<button type="button" />} onClick={onRemove}>
                <Icon icon={unlinkIcon} aria-hidden="true" />
                {text("alternativeRemove")}
              </Menu.Item>
              <Menu.Item
                nativeButton
                render={<button type="button" />}
                className={styles.delete}
                onClick={onDelete}
              >
                <Icon icon={trashIcon} aria-hidden="true" />
                {text("alternativeDelete")}
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      {shared && <span>{text("alternativeShared")}</span>}
    </div>
  );
}
