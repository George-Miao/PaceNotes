import { Draggable, type DraggableProvided, type DraggableStateSnapshot } from "@hello-pangea/dnd";
import { Icon } from "@iconify/react";
import chevronDownIcon from "@iconify-icons/lucide/chevron-down";
import chevronUpIcon from "@iconify-icons/lucide/chevron-up";
import confirmedIcon from "@iconify-icons/lucide/circle-check";
import routeIcon from "@iconify-icons/lucide/route";
import trashIcon from "@iconify-icons/lucide/trash-2";
import { type CSSProperties, lazy, memo, Suspense } from "react";
import { ItemVerdict } from "~/components/gohan/Verdict";
import { EntryAttachments } from "~/components/media/EntryAttachments";
import { EntryPhoto } from "~/components/media/EntryPhoto";
import { mapEntry } from "~/components/places/map-hover";
import { MarkdownExcerpt } from "~/components/ui/MarkdownExcerpt";
import type { GooglePlaceView } from "~/features/google/google";
import { itemTitle } from "~/features/google/item-title";
import { googleMapsRouteUrl } from "~/features/google/route-export";
import type { MapStop, RouteLeg } from "~/features/routing/route-legs";
import {
  createTripText,
  formatTravelDuration,
  travelModeLabel,
  useTripText,
  useUiLanguage,
} from "~/features/trip/language";
import {
  arrivalTimeFor,
  type DistanceUnit,
  lodgingLeaveTime,
  type TravelMode,
  type TripItem,
  type TripLanguage,
  travelModes,
} from "~/features/trip/model";
import type { PlannerEditor } from "./editor";
import type { SelectEntry } from "./ItineraryList";
import { iconForItem, iconForTravelMode } from "./item-icon";
import type { PlannerSchedule } from "./usePlannerSchedule";

const TravelModeDropdown = lazy(() =>
  import("~/components/ui/Dropdown").then(({ Dropdown }) => ({ default: Dropdown })),
);

export type EntryActions = Pick<PlannerEditor, "removeItem"> &
  Pick<PlannerSchedule, "moveVisible"> & {
    onTravelMode: (id: string, mode: TravelMode) => void;
    prepareEditor: () => void;
  };

function StopNumber({ stop }: { stop: MapStop }) {
  const text = useTripText();
  return (
    <span
      className="entry-stop"
      role="img"
      aria-label={text("stopLabel", { index: stop.index, label: stop.label })}
      style={{ outlineColor: stop.color }}
    >
      {stop.index}
    </span>
  );
}

export const ItineraryEntry = memo(function ItineraryEntry({
  item,
  dayId,
  items,
  index,
  boundary,
  boundaryDate,
  places,
  stopsByPlace,
  leg,
  continuation,
  distanceUnit,
  timeZone,
  warning,
  selected,
  editing,
  expandable,
  open,
  owned,
  droppableId,
  onSelect,
}: {
  item: TripItem;
  dayId: string | null;
  items: TripItem[];
  index: number;
  boundary: "start" | "end" | null;
  boundaryDate: string | undefined;
  places: ReadonlyMap<string, GooglePlaceView>;
  stopsByPlace: ReadonlyMap<string, MapStop>;
  leg: RouteLeg | undefined;
  continuation: boolean;
  distanceUnit: DistanceUnit;
  timeZone: string;
  warning: string | undefined;
  selected: boolean;
  editing: EntryActions | null;
  expandable: boolean;
  open: boolean;
  owned: boolean;
  droppableId: string | null;
  onSelect: SelectEntry;
}) {
  const language = useUiLanguage();
  const text = useTripText();
  const title = itemTitle(item, places, text);
  const leaveTime =
    boundary === "start" && item.lodging && boundaryDate
      ? lodgingLeaveTime(item.lodging, boundaryDate)
      : null;
  const start = leaveTime ?? item.startTime;
  const end =
    !boundary && dayId && start && item.durationMinutes > 0
      ? arrivalTimeFor(start, item.durationMinutes, {
          date: dayId,
          timeZone,
          choice: item.timeChoice ?? null,
        })
      : null;
  const preview = (editing || !open) && item.details.trim().length > 0;
  const transport = item.transport && transportDescription(item, places, language);
  const modeOnly = item.transport && !item.transport.from && !item.transport.to;
  const marker = mapEntry(item);
  const stop = stopsByPlace.get(marker["data-map-place"]);
  const toId = marker["data-map-to"];
  const destination = toId && toId !== stop?.placeId ? stopsByPlace.get(toId) : undefined;
  const numbered = stop || destination;
  const typeIcon = <Icon icon={iconForItem(item)} aria-hidden="true" />;
  const renderEntry = (drag?: DraggableProvided, state?: DraggableStateSnapshot) => {
    const style: CSSProperties | undefined = state?.isDropAnimating
      ? { ...drag?.draggableProps.style, transitionDuration: "0.01s" }
      : drag?.draggableProps.style;
    const motionStyle = style && {
      transform: style.transform,
      transition: style.transition,
      transitionDuration: style.transitionDuration,
    };
    return (
      <>
        {!state?.isDragging && leg ? (
          <TransportLeg
            leg={leg}
            distanceUnit={distanceUnit}
            onTravelMode={editing ? (mode) => editing.onTravelMode(item.id, mode) : null}
            motionStyle={motionStyle}
          />
        ) : !state?.isDragging && continuation ? (
          <div className="transport-leg leg-continuation" aria-hidden="true" style={motionStyle}>
            <i className="leg-rail" />
          </div>
        ) : null}
        <article
          ref={drag?.innerRef}
          {...marker}
          {...drag?.draggableProps}
          style={style}
          className={`itinerary-entry${boundary ? " lodging-boundary" : ""}${selected ? " is-selected" : ""}${state?.isDragging ? " is-dragging" : ""}`}
        >
          <div className="entry-time">
            {leaveTime && <small>{text("leaveAt")}</small>}
            <time>{start ?? (boundary ? text(boundary) : "")}</time>
            {end && (
              <small>
                <span className="sr-only">{text(item.transport ? "arrivalTime" : "end")} </span>
                {end}
              </small>
            )}
          </div>
          <span className="entry-type-icon">
            {numbered ? (
              <span className="entry-stops">
                {stop && <StopNumber stop={stop} />}
                {destination && <StopNumber stop={destination} />}
              </span>
            ) : (
              typeIcon
            )}
          </span>
          <div className="entry-copy">
            <div className="entry-heading">
              <button
                {...(!boundary && drag?.dragHandleProps)}
                type="button"
                className="entry-select"
                aria-expanded={expandable ? open : undefined}
                onPointerEnter={editing?.prepareEditor}
                onFocus={editing?.prepareEditor}
                onClick={({ currentTarget }) => onSelect(currentTarget, item, dayId, boundary)}
              >
                {numbered && typeIcon}
                <span>{title}</span>
              </button>
              {item.gohanUrl ||
              (item.place && (item.type === "place" || item.type === "reservation")) ? (
                <ItemVerdict item={item} />
              ) : null}
              {editing && item.reservation?.confirmation && (
                <span className="status-pill" title={text("confirmed")}>
                  <Icon icon={confirmedIcon} aria-hidden="true" />
                  <span>{text("confirmed")}</span>
                </span>
              )}
            </div>
            {preview && (
              <small>
                {modeOnly && transport ? `${transport} · ` : null}
                <MarkdownExcerpt source={item.details} />
              </small>
            )}
            {transport && (!preview || !modeOnly) && <small>{transport}</small>}
            {warning ? <small className="schedule-warning">{warning}</small> : null}
          </div>
          {editing && (
            <>
              {!open && <EntryPhoto item={item} places={places} />}
              <div className="entry-actions">
                {!boundary ? (
                  <>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={text("moveUp", { title })}
                      disabled={index === 0}
                      onClick={(event) => {
                        event.stopPropagation();
                        editing.moveVisible(item.id, -1, items);
                      }}
                    >
                      <Icon icon={chevronUpIcon} />
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={text("moveDown", { title })}
                      disabled={index === items.length - 1}
                      onClick={(event) => {
                        event.stopPropagation();
                        editing.moveVisible(item.id, 1, items);
                      }}
                    >
                      <Icon icon={chevronDownIcon} />
                    </button>
                  </>
                ) : null}
                <button
                  type="button"
                  className="icon-button danger-icon"
                  aria-label={owned ? text("alternativeRemove") : text("deleteItem", { title })}
                  onClick={(event) => {
                    event.stopPropagation();
                    editing.removeItem(item);
                  }}
                >
                  <Icon icon={trashIcon} />
                </button>
              </div>
              <EntryAttachments itemId={item.id} />
            </>
          )}
        </article>
      </>
    );
  };
  return droppableId ? (
    <Draggable
      draggableId={boundary ? `${item.id}:${boundary}:${droppableId}` : item.id}
      index={index}
      isDragDisabled={Boolean(boundary)}
      disableInteractiveElementBlocking
    >
      {renderEntry}
    </Draggable>
  ) : (
    renderEntry()
  );
});

export function TransportLeg(
  props:
    | { placeholder: true }
    | {
        leg: RouteLeg;
        onTravelMode: ((mode: TravelMode) => void) | null;
        distanceUnit: DistanceUnit;
        motionStyle: CSSProperties | undefined;
      },
) {
  const language = useUiLanguage();
  const text = useTripText();
  if ("placeholder" in props) {
    return (
      <div className="transport-leg leg-preview" aria-hidden="true">
        <i className="leg-rail">
          <Icon icon={routeIcon} />
        </i>
        <span className="leg-summary">{text("transport")}</span>
        <i className="leg-mode-placeholder" />
      </div>
    );
  }
  const { leg, onTravelMode, distanceUnit, motionStyle } = props;
  const routeUrl = googleMapsRouteUrl(leg.from, leg.to, leg.mode);
  const duration =
    leg.durationMinutes === null
      ? text("routeUnavailable")
      : formatTravelDuration(leg.durationMinutes, language);
  return (
    <div
      className={`transport-leg state-${leg.state}`}
      style={{ "--leg-color": leg.color, ...motionStyle } as CSSProperties}
    >
      <i className="leg-rail" aria-hidden="true">
        <Icon icon={iconForTravelMode(leg.mode)} />
      </i>
      <span className="leg-summary">
        {leg.state === "updating"
          ? text("updatingRoute")
          : `${leg.state === "stale" ? `${text("stale")} - ` : ""}${[
              duration,
              formatDistance(leg.distanceMeters, distanceUnit, language),
            ]
              .filter(Boolean)
              .join(" - ")}`}
        <a
          className="icon-button leg-export"
          href={routeUrl}
          target="_blank"
          rel="noreferrer"
          aria-label={text("openLegGoogleMaps")}
        >
          <Icon icon={routeIcon} />
        </a>
      </span>
      {onTravelMode ? (
        <Suspense fallback={<i className="leg-mode-placeholder" aria-hidden="true" />}>
          <TravelModeDropdown
            className="leg-mode"
            compact
            label={text("travelMode")}
            value={leg.mode}
            options={travelModes.map((mode) => ({
              value: mode,
              label: travelModeLabel(language, mode),
              icon: <Icon icon={iconForTravelMode(mode)} />,
            }))}
            onChange={(mode) => onTravelMode(mode as TravelMode)}
          />
        </Suspense>
      ) : (
        <span className="leg-label">{travelModeLabel(language, leg.mode)}</span>
      )}
    </div>
  );
}

function formatDistance(meters: number | null, unit: DistanceUnit, language: TripLanguage): string {
  if (meters === null) return "";
  const value =
    unit === "imperial"
      ? { amount: meters / 1609.344, unit: "mile" as const }
      : { amount: meters / 1000, unit: "kilometer" as const };
  return new Intl.NumberFormat(language, {
    style: "unit",
    unit: value.unit,
    unitDisplay: "short",
    maximumFractionDigits: 1,
    minimumFractionDigits: 1,
  }).format(value.amount);
}
function transportDescription(
  item: TripItem,
  places: ReadonlyMap<string, GooglePlaceView>,
  language: TripLanguage,
): string {
  const transport = item.transport;
  if (!transport) return "";
  const text = createTripText(language);
  const mode =
    transport.mode === "custom"
      ? transport.customMode
      : text(transport.mode as "plane" | "train" | "bus" | "ferry");
  const from = transport.from
    ? places.get(transport.from.placeId)?.displayName || text("from")
    : "";
  const to = transport.to ? places.get(transport.to.placeId)?.displayName || text("to") : "";
  return [mode, [from, to].filter(Boolean).join(" → ")].filter(Boolean).join(" - ");
}
