import { Drawer } from "@base-ui/react/drawer";
import type { ReactNode, Ref, RefObject } from "react";
import styles from "./MapPlaceDetails.module.css";

export default function DetailsDrawer({
  ref,
  label,
  open,
  setOpen,
  onClose,
  initialFocus,
  gohanPanel,
  children,
}: {
  ref: Ref<HTMLDivElement>;
  label: string;
  open: boolean;
  setOpen: (open: boolean) => void;
  onClose: () => void;
  initialFocus: RefObject<HTMLButtonElement | null>;
  gohanPanel: "search" | "map" | undefined;
  children: ReactNode;
}) {
  return (
    <Drawer.Root
      modal={false}
      disablePointerDismissal
      open={open}
      onOpenChange={setOpen}
      onOpenChangeComplete={(visible) => {
        if (!visible) onClose();
      }}
    >
      <Drawer.Portal>
        <Drawer.Viewport className={styles.viewport}>
          <Drawer.Popup
            ref={ref}
            aria-label={label}
            data-gohan-panel={gohanPanel}
            initialFocus={initialFocus}
            className={`${styles.panel} ${styles.drawer}`}
          >
            {children}
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
