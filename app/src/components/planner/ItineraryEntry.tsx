import { Draggable, type DraggableProvided, type DraggableStateSnapshot } from "@hello-pangea/dnd";
import { Icon } from "@iconify/react";
import chevronDownIcon from "@iconify-icons/lucide/chevron-down";
import chevronUpIcon from "@iconify-icons/lucide/chevron-up";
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
  warning,
  selected,
  editing,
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
  warning: string | undefined;
  selected: boolean;
  editing: EntryActions | null;
  open: boolean;
  owned: boolean;
  droppableId: string | null;
  onSelect: SelectEntry;
}) {
  const language = useUiLanguage();
  const text = useTripText();
  const expandable = !editing && Boolean(item.details.trim());
  const title = itemTitle(item, places, text);
  const marker = mapEntry(item);
  const stop = stopsByPlace.get(marker["data-map-place"]);
  const toId = marker["data-map-to"];
  const destination = toId && toId !== stop?.placeId ? stopsByPlace.get(toId) : undefined;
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
          {(stop || destination) && (
            <span className="entry-stops">
              {stop && <StopNumber stop={stop} />}
              {destination && <StopNumber stop={destination} />}
            </span>
          )}
          <time>
            {boundary === "start" && item.lodging && boundaryDate
              ? `${text("leaveAt")} ${lodgingLeaveTime(item.lodging, boundaryDate)}`
              : (item.startTime ?? (boundary ? text(boundary) : ""))}
          </time>
          <span className="entry-type-icon" aria-hidden="true">
            <Icon icon={iconForItem(item)} />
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
                {title}
              </button>
              {item.gohanUrl ||
              (item.place && (item.type === "place" || item.type === "reservation")) ? (
                <ItemVerdict item={item} />
              ) : null}
            </div>
            {item.details && (editing || !open) ? (
              <small>
                <MarkdownExcerpt source={item.details} />
              </small>
            ) : null}
            {item.transport ? <small>{transportDescription(item, places, language)}</small> : null}
            {warning ? <small className="schedule-warning">{warning}</small> : null}
          </div>
          {editing && (
            <>
              {item.reservation?.confirmation ? (
                <span className="status-pill">
                  <i aria-hidden="true" />
                  {text("confirmed")}
                </span>
              ) : null}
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
        <i className="leg-rail" />
        <span className="leg-summary">
          <Icon icon={routeIcon} aria-hidden="true" />
          {text("transport")}
        </span>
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
      <i className="leg-rail" aria-hidden="true" />
      <span className="leg-summary">
        <Icon icon={iconForTravelMode(leg.mode)} aria-hidden="true" />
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
        <span>{travelModeLabel(language, leg.mode)}</span>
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
