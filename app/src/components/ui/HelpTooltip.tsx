import { Tooltip } from "@base-ui/react/tooltip";
import { Icon } from "@iconify/react";
import question from "@iconify-icons/lucide/circle-question-mark";
import { useEffect, useId, useState } from "react";

export function HelpTooltip({ label, children }: { label: string; children: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    // Hover leaves focus inside the parent dialog, which would also handle Escape.
    function dismiss(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing) return;
      event.stopPropagation();
      setOpen(false);
    }
    document.addEventListener("keydown", dismiss, true);
    return () => document.removeEventListener("keydown", dismiss, true);
  }, [open]);
  return (
    <Tooltip.Root open={open} onOpenChange={setOpen}>
      <Tooltip.Trigger
        className="icon-button help-trigger"
        aria-describedby={open ? id : undefined}
        delay={300}
        closeOnClick={false}
        onClick={() => setOpen(!open)}
      >
        <Icon icon={question} aria-hidden="true" />
        <span className="sr-only">{label}</span>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner
          className="help-positioner"
          side="top"
          sideOffset={6}
          collisionPadding={8}
        >
          <Tooltip.Popup id={id} role="tooltip" className="help-tooltip">
            {children}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
