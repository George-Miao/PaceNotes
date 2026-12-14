import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

type TooltipState = {
  container: Element;
  label: string;
  left: number;
  side: "bottom" | "top";
  top: number;
};

const selector = ".icon-button[aria-label]";

export function IconButtonTooltips() {
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  useEffect(() => {
    let active: HTMLElement | null = null;
    let pending: number | undefined;

    const buttonFor = (target: EventTarget | null) =>
      target instanceof Element ? target.closest<HTMLElement>(selector) : null;

    const dismiss = () => {
      if (!active) return;
      active = null;
      if (pending !== undefined) {
        window.clearTimeout(pending);
        pending = undefined;
      } else {
        setTooltip(null);
      }
    };

    const reveal = () => {
      pending = undefined;
      const label = active?.getAttribute("aria-label")?.trim();
      if (active && label) setTooltip(positionTooltip(active, label));
    };

    const schedule = () => {
      window.clearTimeout(pending);
      pending = window.setTimeout(() => {
        if (active?.matches(":hover")) reveal();
        else dismiss();
      }, 300);
    };

    const show = (event: Event) => {
      const button = buttonFor(event.target);
      if (!button) return;
      const keyboard = event.type === "focusin";
      if (keyboard && !button.matches(":focus-visible")) return;
      if (button === active && (!keyboard || pending === undefined)) return;
      dismiss();
      active = button;
      // Do not measure or render buttons that only pass under the pointer.
      if (keyboard) reveal();
      else schedule();
    };

    const hide = (event: Event) => {
      const button = buttonFor(event.target);
      if (
        !button ||
        button !== active ||
        button === buttonFor((event as FocusEvent).relatedTarget)
      ) {
        return;
      }
      if (
        event.type === "pointerout" &&
        pending === undefined &&
        button.matches(":focus-visible")
      ) {
        return;
      }
      dismiss();
    };

    const onScroll = (event: Event) => {
      if (!active || !(event.target instanceof Node) || !event.target.contains(active)) return;
      if (pending === undefined) dismiss();
      else schedule();
    };

    const hideDetached = () => {
      if (active && !active.isConnected) dismiss();
    };
    const observer = new MutationObserver(hideDetached);
    observer.observe(document.body, { childList: true, subtree: true });

    document.addEventListener("pointerover", show);
    document.addEventListener("pointerout", hide);
    document.addEventListener("focusin", show);
    document.addEventListener("focusout", hide);
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", dismiss);
    return () => {
      document.removeEventListener("pointerover", show);
      document.removeEventListener("pointerout", hide);
      document.removeEventListener("focusin", show);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", dismiss);
      window.clearTimeout(pending);
      observer.disconnect();
    };
  }, []);

  if (!tooltip) return null;
  return createPortal(
    <div
      className="icon-tooltip"
      data-side={tooltip.side}
      role="tooltip"
      style={{ left: tooltip.left, top: tooltip.top }}
    >
      {tooltip.label}
    </div>,
    tooltip.container,
  );
}

function positionTooltip(target: HTMLElement, label: string): TooltipState {
  const rect = target.getBoundingClientRect();
  const estimatedWidth = Math.min(288, Math.max(32, label.length * 6.25 + 16));
  const halfLimit = Math.min(estimatedWidth / 2, Math.max(0, (window.innerWidth - 16) / 2));
  const left = Math.min(
    window.innerWidth - halfLimit - 8,
    Math.max(halfLimit + 8, rect.left + rect.width / 2),
  );
  const side = rect.bottom + 48 > window.innerHeight && rect.top > 48 ? "top" : "bottom";
  return {
    container: target.closest('[role="dialog"][aria-modal="true"]') ?? document.body,
    label,
    left,
    side,
    top: side === "top" ? rect.top - 6 : rect.bottom + 6,
  };
}
