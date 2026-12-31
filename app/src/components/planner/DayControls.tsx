import { Menu } from "@base-ui/react/menu";
import { Icon } from "@iconify/react";
import calendarDeleteIcon from "@iconify-icons/lucide/calendar-x-2";
import ellipsisIcon from "@iconify-icons/lucide/ellipsis";
import eyeIcon from "@iconify-icons/lucide/eye";
import branchIcon from "@iconify-icons/lucide/git-fork";
import hotelIcon from "@iconify-icons/lucide/hotel";
import mapPinPlusIcon from "@iconify-icons/lucide/map-pin-plus";
import noteIcon from "@iconify-icons/lucide/notebook-pen";
import plusIcon from "@iconify-icons/lucide/plus";
import routeIcon from "@iconify-icons/lucide/route";
import ticketIcon from "@iconify-icons/lucide/ticket";
import trainIcon from "@iconify-icons/lucide/train-front";
import triangleAlertIcon from "@iconify-icons/lucide/triangle-alert";
import { memo, useMemo } from "react";
import type { AlternativeActions } from "~/components/alternatives/Controls";
import { formatDay } from "~/components/calendar/calendar-coordinates";
import { addTripDay, deleteTripDay } from "~/features/collaboration/document";
import { googleMapsDayLinks } from "~/features/google/route-export";
import type { MapStop } from "~/features/routing/model";
import { rangeImpact } from "~/features/trip/alternatives";
import { useTripText, useUiLanguage } from "~/features/trip/language";
import type { TripDay } from "~/features/trip/model";
import type { PlannerCreation } from "./creation";
import styles from "./DayControls.module.css";
import { DayLabel } from "./DayLabel";
import { DayWeather } from "./DayWeather";
import type { PlannerEditor } from "./editor";
import { usePlannerAction } from "./usePlannerAction";
import type { PlannerTrip } from "./usePlannerSession";
import type { PlannerNavigation } from "./usePlannerView";

export type DayAddItemType = "note" | "reservation" | "lodging" | "transport";

const itemTypes: Array<{ type: DayAddItemType; icon: typeof noteIcon }> = [
  { type: "note", icon: noteIcon },
  { type: "reservation", icon: ticketIcon },
  { type: "lodging", icon: hotelIcon },
  { type: "transport", icon: trainIcon },
];

function DayRouteControl({ stops }: { stops: readonly MapStop[] | undefined }) {
  const text = useTripText();
  const links = useMemo(() => googleMapsDayLinks(stops ?? []), [stops]);
  const first = links[0];
  const label = text("openDayGoogleMaps");
  const className = "icon-button day-route-export";
  const icon = <Icon icon={routeIcon} />;
  if (!first) {
    return (
      <button
        type="button"
        className={className}
        aria-disabled="true"
        aria-label={text("dayRouteFewPlaces")}
      >
        {icon}
      </button>
    );
  }
  if (links.length === 1) {
    return (
      <a className={className} href={first.url} target="_blank" rel="noreferrer" aria-label={label}>
        {icon}
      </a>
    );
  }
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger className={className} aria-label={label}>
        {icon}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className={styles.positioner} align="end" sideOffset={4}>
          <Menu.Popup className={`menu-surface ${styles.menu}`} aria-label={label}>
            {links.map(({ url, from, to }, index) => {
              const part = text("dayRoutePart", { number: index + 1, from, to });
              return (
                <Menu.LinkItem key={part} href={url} target="_blank" rel="noreferrer">
                  {part}
                </Menu.LinkItem>
              );
            })}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function useDayActions(
  editing: {
    trip: PlannerTrip;
    editor: Pick<PlannerEditor, "closeEditor">;
    additions: PlannerCreation;
  } | null,
  navigation: Pick<PlannerNavigation, "setActiveDay" | "setNavigationDay" | "resetDayJump">,
  open: AlternativeActions["open"],
  focusDayRoute: (dayId: string) => void,
) {
  const { setActiveDay, setNavigationDay, resetDayJump } = navigation;
  const focus = usePlannerAction(focusDayRoute);
  const add = usePlannerAction((dayId: string, type: DayAddItemType | "place") =>
    editing?.additions.addDayItem(type, dayId),
  );
  const menu = usePlannerAction((dayId: string, visible: boolean) => {
    editing?.additions.setAddMenuDay(visible ? dayId : null);
    if (visible) editing?.additions.cancelCreation();
  });
  const removeDay = usePlannerAction((dayId: string, itemCount: number) => {
    if (!editing) return;
    const { document, snapshot, canonicalSnapshot, choices, text } = editing.trip;
    const { cancelCreation, setAddMenuDay } = editing.additions;
    const first = dayId === snapshot.startDate;
    const neighbor = first ? snapshot.days[1] : snapshot.days.at(-2);
    if (!neighbor) return;
    const impact = rangeImpact(
      canonicalSnapshot,
      first ? neighbor.id : snapshot.startDate,
      first ? snapshot.endDate : neighbor.id,
    );
    const message = text("deleteDayConfirm", {
      count: choices.length ? impact.inboxCount : itemCount,
    });
    if (
      !confirm(
        impact.options.length
          ? `${message}\n${text("alternativeDayImpact", { options: impact.options.join(", ") })}`
          : message,
      )
    )
      return;
    resetDayJump();
    cancelCreation();
    setAddMenuDay(null);
    deleteTripDay(document, dayId);
    setNavigationDay(null);
    setActiveDay(snapshot.days.find((day) => day.id !== dayId)?.id ?? null);
    editing.editor.closeEditor();
  });
  const addDayAtEdge = usePlannerAction((edge: "before" | "after") => {
    if (!editing) return;
    const { cancelCreation, setAddMenuDay } = editing.additions;
    const date = addTripDay(editing.trip.document, edge);
    if (!date) return;
    cancelCreation();
    setAddMenuDay(null);
    setNavigationDay(null);
    setActiveDay(date);
    editing.editor.closeEditor();
  });
  return useMemo(
    () => ({ focus, open, add, menu, removeDay, addDayAtEdge }),
    [focus, open, add, menu, removeDay, addDayAtEdge],
  );
}

type DayMenuProps = {
  day: TripDay;
  dayIndex: number;
  dayCount: number;
  dayLabel: string;
  itemCount: number;
  actions: ReturnType<typeof useDayActions>;
  menuOpen: boolean;
};

type DayHeadingProps = DayMenuProps & {
  missingLodging: boolean;
  stops: readonly MapStop[] | undefined | null;
  editable: boolean;
  offline?: boolean;
};

export const DayHeading = memo(function DayHeading(props: DayHeadingProps) {
  const { day, dayIndex, dayCount, dayLabel, itemCount, missingLodging, stops, actions } = props;
  const text = useTripText();
  const language = useUiLanguage();
  const shortDate = useMemo(() => formatDay(day.date, language), [day.date, language]);
  const focusLabel = text("showDayRouteOnMap", { date: dayLabel });
  const countLabel = text("dayItemCount", { count: itemCount });
  return (
    <header className="day-heading">
      <div className="day-summary">
        <div className={styles.date}>
          <h2 aria-label={dayLabel}>
            <DayLabel date={day.date} index={dayIndex}>
              <span className={styles.fullDate}>{dayLabel}</span>
              <span className={styles.shortDate} title={dayLabel}>
                {shortDate}
              </span>
            </DayLabel>
          </h2>
          <span className="sr-only">{countLabel}</span>
          <b title={countLabel} aria-hidden="true">
            {itemCount}
          </b>
        </div>
        <DayWeather date={day.date} />
        {dayIndex < dayCount - 1 && missingLodging && (
          <small className="missing-lodging">
            <Icon className="missing-lodging-icon" icon={triangleAlertIcon} aria-hidden="true" />
            {text("noLodging")}
          </small>
        )}
      </div>
      <div className="day-actions">
        {stops !== null && (
          <>
            <button
              type="button"
              className="icon-button day-map-focus"
              aria-label={focusLabel}
              title={focusLabel}
              disabled={!stops?.length}
              onClick={() => actions.focus(day.id)}
            >
              <Icon icon={eyeIcon} />
            </button>
            {!props.offline && <DayRouteControl stops={stops} />}
          </>
        )}
        {props.editable && <DayMenu {...props} />}
      </div>
    </header>
  );
});

function DayMenu({
  day,
  dayIndex,
  dayCount,
  dayLabel,
  itemCount,
  menuOpen,
  actions,
}: DayMenuProps) {
  const text = useTripText();
  const label = text("dayActions", { date: dayLabel });
  const first = dayIndex === 0;
  const last = dayIndex === dayCount - 1;

  return (
    <div className={styles.group}>
      <button
        type="button"
        data-place-trigger
        aria-label={text("place")}
        className={`primary-button ${styles.place}`}
        onClick={() => actions.add(day.id, "place")}
      >
        <Icon icon={mapPinPlusIcon} />
        <span>{text("place")}</span>
      </button>
      <Menu.Root open={menuOpen} onOpenChange={(open) => actions.menu(day.id, open)} modal={false}>
        <Menu.Trigger className="icon-button" aria-label={label}>
          <Icon icon={ellipsisIcon} />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner className={styles.positioner} align="end" sideOffset={4}>
            <Menu.Popup className={`menu-surface ${styles.menu}`} aria-label={label}>
              {itemTypes.map(({ type, icon }) => {
                const item = text(type);
                return (
                  <Menu.Item
                    key={type}
                    nativeButton
                    render={<button type="button" />}
                    aria-label={text("addType", { type: item.toLocaleLowerCase() })}
                    onClick={() => actions.add(day.id, type)}
                  >
                    <Icon icon={icon} />
                    {item}
                  </Menu.Item>
                );
              })}
              <Menu.Item
                nativeButton
                render={<button type="button" />}
                onClick={() => actions.open({ kind: "new", dayId: day.id })}
              >
                <Icon icon={branchIcon} />
                {text("alternative")}
              </Menu.Item>
              {(first || last) && (
                <>
                  <Menu.Separator className={styles.separator} />
                  {first && (
                    <Menu.Item
                      nativeButton
                      render={<button type="button" />}
                      disabled={dayCount >= 30}
                      onClick={() => actions.addDayAtEdge("before")}
                    >
                      <Icon icon={plusIcon} />
                      {text("addDayBefore", { date: dayLabel })}
                    </Menu.Item>
                  )}
                  {last && (
                    <Menu.Item
                      nativeButton
                      render={<button type="button" />}
                      disabled={dayCount >= 30}
                      onClick={() => actions.addDayAtEdge("after")}
                    >
                      <Icon icon={plusIcon} />
                      {text("addDayAfter", { date: dayLabel })}
                    </Menu.Item>
                  )}
                  <Menu.Item
                    nativeButton
                    render={<button type="button" />}
                    className={styles.remove}
                    disabled={dayCount <= 1}
                    onClick={() => actions.removeDay(day.id, itemCount)}
                  >
                    <Icon icon={calendarDeleteIcon} />
                    {text("deleteDay", { date: dayLabel })}
                  </Menu.Item>
                </>
              )}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </div>
  );
}
