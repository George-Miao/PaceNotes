import { type PointerEvent, useLayoutEffect, useRef } from "react";
import { useTripText } from "~/features/trip/language";
import styles from "./MapPlaceDetails.module.css";

type Drag = { drawer: HTMLElement; bottom: number; pointerId: number | null; moved: boolean };

function clearDrag(drag: Drag | null) {
  if (!drag?.moved) return;
  drag.drawer.removeAttribute("data-resizing");
  drag.drawer.style.removeProperty("--drag-height");
}

export function DrawerGrip({ dismiss }: { dismiss: () => void }) {
  const text = useTripText();
  const drag = useRef<Drag | null>(null);
  useLayoutEffect(() => () => clearDrag(drag.current), []);

  function finish(event: PointerEvent<HTMLButtonElement>) {
    const start = drag.current;
    if (!start || event.pointerId !== start.pointerId) return;
    start.pointerId = null;
    const { drawer, bottom, moved } = start;
    if (event.type === "pointerup" && moved) {
      const height = bottom - event.clientY;
      // Below the natural content height, dragging moves the drawer down instead.
      if (height < drawer.offsetHeight / 2) dismiss();
      else if (height < drawer.offsetHeight - 1) drawer.style.removeProperty("--preferred-height");
      else drawer.style.setProperty("--preferred-height", `${drawer.offsetHeight}px`);
    }
    clearDrag(start);
  }

  return (
    <button
      className={styles.grip}
      type="button"
      aria-label={text("resizePanel")}
      data-base-ui-swipe-ignore=""
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0) return;
        const drawer = event.currentTarget.closest<HTMLElement>('[role="dialog"]');
        if (!drawer) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          drawer,
          bottom: event.clientY + drawer.offsetHeight,
          pointerId: event.pointerId,
          moved: false,
        };
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (!start || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const { drawer, bottom } = start;
        const height = bottom - event.clientY;
        if (!start.moved) {
          if (Math.abs(height - drawer.offsetHeight) < 4) return;
          start.moved = true;
          drawer.setAttribute("data-resizing", "");
        }
        drawer.style.setProperty("--drag-height", `${height}px`);
      }}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
      onClick={(event) => {
        if (event.detail && drag.current?.moved) return;
        const drawer = event.currentTarget.closest<HTMLElement>('[role="dialog"]');
        if (!drawer) return;
        if (drawer.style.getPropertyValue("--preferred-height"))
          drawer.style.removeProperty("--preferred-height");
        else drawer.style.setProperty("--preferred-height", "var(--drawer-limit)");
      }}
    />
  );
}
