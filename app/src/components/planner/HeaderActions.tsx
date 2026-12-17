import { Menu } from "@base-ui/react/menu";
import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import { Icon } from "@iconify/react";
import ellipsisIcon from "@iconify-icons/lucide/ellipsis";
import { Fragment } from "react";

type HeaderAction = {
  label: string;
  icon: typeof ellipsisIcon;
  shortcuts?: string;
  disabled?: boolean;
  separator?: boolean;
  onClick: () => void;
};

export default function PlannerHeaderActions({
  moreLabel,
  actions,
}: {
  moreLabel: string;
  actions: HeaderAction[];
}) {
  const compact = useMediaQuery("(max-width: 72rem)", {});
  const buttons = actions.map(({ label, icon, shortcuts, disabled, separator, onClick }) =>
    compact ? (
      <Menu.Item
        key={label}
        nativeButton
        render={<button type="button" />}
        className="icon-button"
        aria-keyshortcuts={shortcuts}
        disabled={disabled}
        onClick={onClick}
      >
        <Icon icon={icon} aria-hidden="true" />
        {label}
      </Menu.Item>
    ) : (
      <Fragment key={label}>
        {separator && <span className="planner-view-separator" aria-hidden="true" />}
        <button
          type="button"
          className="icon-button"
          aria-label={label}
          aria-keyshortcuts={shortcuts}
          disabled={disabled}
          onClick={onClick}
        >
          <Icon icon={icon} aria-hidden="true" />
        </button>
      </Fragment>
    ),
  );

  if (!compact) return <div className="planner-header-inline-actions">{buttons}</div>;

  return (
    <Menu.Root modal={false}>
      <Menu.Trigger className="icon-button planner-header-more-trigger" aria-label={moreLabel}>
        <Icon icon={ellipsisIcon} aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="planner-header-more-positioner" align="end" sideOffset={4}>
          <Menu.Popup className="planner-header-more-menu" aria-label={moreLabel}>
            {buttons}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
