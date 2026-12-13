import { Dialog } from "@base-ui/react/dialog";
import { Icon } from "@iconify/react";
import xIcon from "@iconify-icons/lucide/x";
import type { ReactNode, RefObject } from "react";
import { useTripText } from "~/features/trip/language";
import styles from "./Modal.module.css";

export default function ModalDialog({
  title,
  onClose,
  children,
  wide = false,
  stacked = false,
  initialFocus,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  stacked?: boolean;
  initialFocus?: RefObject<HTMLElement | null>;
}) {
  const text = useTripText();
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal className={styles.portal}>
        <Dialog.Backdrop
          forceRender
          className={`${styles.backdrop} ${stacked ? styles.stackedBackdrop : ""}`}
        />
        <Dialog.Popup
          aria-modal="true"
          className={`${styles.modal} ${wide ? styles.wideModal : ""} ${stacked ? styles.stackedModal : ""}`}
          initialFocus={initialFocus}
        >
          <div className={styles.header}>
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close className="icon-button" aria-label={text("closeDialog")}>
              <Icon icon={xIcon} aria-hidden="true" />
            </Dialog.Close>
          </div>
          <div className={styles.body}>{children}</div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
