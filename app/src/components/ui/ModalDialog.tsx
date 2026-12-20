import { Dialog } from "@base-ui/react/dialog";
import { Icon } from "@iconify/react";
import xIcon from "@iconify-icons/lucide/x";
import type { ReactNode, RefObject } from "react";
import { useTripText } from "~/features/trip/language";
import styles from "./Modal.module.css";

export default function ModalDialog({
  title,
  onClose,
  canDismiss,
  actionsRef,
  children,
  wide = false,
  stacked = false,
  initialFocus,
}: {
  title: string;
  onClose: () => void;
  canDismiss?: () => boolean;
  actionsRef?: RefObject<Dialog.Root.Actions | null>;
  children: ReactNode;
  wide?: boolean;
  stacked?: boolean;
  initialFocus?: RefObject<HTMLElement | null>;
}) {
  const text = useTripText();
  return (
    <Dialog.Root
      defaultOpen
      actionsRef={actionsRef}
      onOpenChange={(open, details) => {
        if (!open && details.reason !== "imperative-action" && canDismiss && !canDismiss()) {
          details.cancel();
        }
      }}
      onOpenChangeComplete={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal className={styles.portal}>
        <Dialog.Backdrop
          forceRender
          className={`${styles.backdrop} ${stacked ? styles.stackedBackdrop : ""}`}
        />
        <Dialog.Popup
          render={(props, state) => <div {...props} inert={!state.open} />}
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
          <div className={`dialog-body ${styles.body}`}>{children}</div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
