import {
  DragDropContext,
  type DraggableLocation,
  Droppable,
  type DroppableProvided,
  type DropResult,
} from "@hello-pangea/dnd";
import {
  lazy,
  Profiler,
  type ProfilerOnRenderCallback,
  type ReactNode,
  Suspense,
  useRef,
} from "react";
import type { GooglePlaceView } from "~/features/google/google";
import type { MapStop, RouteLeg } from "~/features/routing/route-legs";
import { routeContinuations } from "~/features/trip/day-plan";
import { useTripText } from "~/features/trip/language";
import type { DistanceUnit, TripItem } from "~/features/trip/model";
import type { PlannerEditor } from "./editor";
import { type EntryActions, ItineraryEntry, TransportLeg } from "./ItineraryEntry";
import { hasOfflineDetails, OfflineDetails } from "./OfflineDetails";
import type { PlannerSelection } from "./usePlannerView";

const MarkdownPreview = lazy(() =>
  import("~/components/ui/MarkdownPreview").then(({ MarkdownPreview }) => ({
    default: MarkdownPreview,
  })),
);

export type ItineraryDrop = {
  itemId: string;
  sourceId: string;
  sourceIndex: number;
  destinationId: string;
  destinationIndex: number;
};

export function ItineraryDragArea({
  children,
  onDrop,
  onDragStateChange,
}: {
  children: ReactNode;
  onDrop: (drop: ItineraryDrop) => void;
  onDragStateChange: (dragging: boolean) => void;
}) {
  const text = useTripText();
  const position = ({ droppableId, index }: DraggableLocation) => ({
    list: droppableId === "inbox" ? text("placesToVisit") : droppableId.slice("day:".length),
    position: index + 1,
  });
  const dragHeight = useRef(0);
  const originTop = useRef(0);
  const sourceUnit = useRef<HTMLElement | null>(null);
  const sourceUnitHeight = useRef(0);
  const dragLeg = useRef<{ height: number; offset: number } | null>(null);
  const targetGap = useRef<HTMLElement | null>(null);
  const preview = useRef<HTMLElement | null>(null);
  const findList = (id: string) =>
    [...document.querySelectorAll<HTMLElement>(".itinerary-list")].find(
      (element) => element.dataset.rfdDroppableId === id,
    );
  const clearPreview = () => {
    targetGap.current?.style.removeProperty("margin-top");
    targetGap.current = null;
    preview.current?.removeAttribute("data-drop-preview");
    preview.current?.removeAttribute("data-origin-preview");
    preview.current?.removeAttribute("data-transport-drop-preview");
    sourceUnit.current?.style.removeProperty("min-height");
    preview.current?.style.removeProperty("--drop-preview-top");
    preview.current?.style.removeProperty("--drop-preview-height");
    preview.current?.style.removeProperty("--drop-preview-leg-height");
    preview.current?.style.removeProperty("--drop-preview-leg-offset");
    preview.current?.style.removeProperty("padding-bottom");
    preview.current = null;
  };
  const showPreview = (list: HTMLElement, top: number) => {
    list.style.setProperty("--drop-preview-top", `${top}px`);
    list.style.setProperty("--drop-preview-height", `${dragHeight.current}px`);
    if (dragLeg.current) {
      list.style.setProperty("--drop-preview-leg-height", `${dragLeg.current.height}px`);
      list.style.setProperty("--drop-preview-leg-offset", `${dragLeg.current.offset}px`);
      list.setAttribute("data-transport-drop-preview", "");
    }
    list.setAttribute("data-drop-preview", "");
    preview.current = list;
  };
  const showOrigin = (sourceId: string) => {
    const list = findList(sourceId);
    if (!list || !dragHeight.current) return;
    sourceUnit.current?.style.setProperty("min-height", `${sourceUnitHeight.current}px`);
    list.setAttribute("data-origin-preview", "");
    showPreview(list, originTop.current);
  };
  const handleDragEnd = (result: DropResult) => {
    clearPreview();
    dragHeight.current = 0;
    originTop.current = 0;
    sourceUnit.current = null;
    sourceUnitHeight.current = 0;
    dragLeg.current = null;
    onDragStateChange(false);
    if (!result.destination) return;
    if (
      result.source.droppableId === result.destination.droppableId &&
      result.source.index === result.destination.index
    )
      return;
    onDrop({
      itemId: result.draggableId,
      sourceId: result.source.droppableId,
      sourceIndex: result.source.index,
      destinationId: result.destination.droppableId,
      destinationIndex: result.destination.index,
    });
  };
  const content = (
    <DragDropContext
      dragHandleUsageInstructions={text("dragInstructions")}
      onBeforeCapture={({ draggableId }) => {
        const entry = [...document.querySelectorAll<HTMLElement>("[data-rfd-draggable-id]")].find(
          (element) => element.dataset.rfdDraggableId === draggableId,
        );
        const box = entry?.getBoundingClientRect();
        const list = entry?.closest<HTMLElement>(".itinerary-list");
        dragHeight.current = box?.height ?? 0;
        originTop.current = box && list ? box.top - list.getBoundingClientRect().top : 0;
        sourceUnit.current = entry?.closest<HTMLElement>(".itinerary-unit") ?? null;
        sourceUnitHeight.current = sourceUnit.current?.getBoundingClientRect().height ?? 0;
        const leg = sourceUnit.current?.querySelector<HTMLElement>(".transport-leg");
        const legBox = leg?.getBoundingClientRect();
        dragLeg.current =
          box && legBox ? { height: legBox.height, offset: box.top - legBox.top } : null;
        onDragStateChange(true);
      }}
      onDragStart={({ source }, { announce }) => {
        announce(text("dragStart", position(source)));
        showOrigin(source.droppableId);
      }}
      onDragUpdate={({ source, destination }, { announce }) => {
        announce(destination ? text("dragPosition", position(destination)) : text("dragOutside"));
        clearPreview();
        if (!dragHeight.current) return;
        const sameList = destination?.droppableId === source.droppableId;
        if (!destination || (sameList && source.index === destination.index)) {
          showOrigin(source.droppableId);
          return;
        }
        const list = findList(destination.droppableId);
        if (!list) return;
        const units = [...list.children].filter(
          (element): element is HTMLElement =>
            element instanceof HTMLElement && element.classList.contains("itinerary-unit"),
        );
        const target = units[destination.index];
        const listTop = list.getBoundingClientRect().top;
        const top = target
          ? sameList && destination.index < source.index
            ? listTop + target.offsetTop
            : sameList && destination.index > source.index
              ? target.getBoundingClientRect().bottom
              : target.getBoundingClientRect().top
          : (units.at(-1)?.getBoundingClientRect().bottom ?? listTop);
        const legHeight = dragLeg.current?.height ?? 0;
        if (legHeight) {
          const next =
            units[
              sameList && destination.index > source.index
                ? destination.index + 1
                : destination.index
            ];
          if (next) {
            next.style.marginTop = `${legHeight}px`;
            targetGap.current = next;
          } else {
            list.style.paddingBottom = `${legHeight}px`;
          }
        }
        showPreview(list, top - listTop + legHeight);
      }}
      onDragEnd={(result, { announce }) => {
        announce(
          result.destination
            ? text("dragDropped", position(result.destination))
            : text("dragCanceled"),
        );
        handleDragEnd(result);
      }}
    >
      {children}
    </DragDropContext>
  );
  const profiler = (
    globalThis as typeof globalThis & {
      __pacenotesTestItineraryProfiler?: {
        onRender: ProfilerOnRenderCallback;
      };
    }
  ).__pacenotesTestItineraryProfiler;
  if (!profiler) return content;
  return (
    <Profiler id="itinerary" onRender={profiler.onRender}>
      {content}
    </Profiler>
  );
}

export type ItinerarySelection = Pick<
  PlannerSelection,
  "selectedId" | "editorDay" | "editorBoundary"
>;
export type SelectEntry = (
  button: HTMLButtonElement,
  item: TripItem,
  dayId: string | null,
  boundary: ItinerarySelection["editorBoundary"],
) => void;

export function ItineraryList({
  items,
  dayId,
  boundary = null,
  boundaryDate,
  endpointMode = null,
  order,
  places,
  stopsByPlace,
  legs,
  distanceUnit,
  timeZone,
  warnings,
  selection,
  onSelect,
  offline = false,
  editing,
  panels,
  empty,
  renderBefore,
  owners,
}: {
  items: TripItem[];
  dayId: string | null;
  order?: readonly string[];
  boundary?: "start" | "end" | null;
  boundaryDate?: string;
  endpointMode?: "transport" | "loose" | null;
  places: ReadonlyMap<string, GooglePlaceView>;
  stopsByPlace: ReadonlyMap<string, MapStop>;
  legs: RouteLeg[];
  distanceUnit: DistanceUnit;
  timeZone: string;
  warnings: ReadonlyMap<string, string[]>;
  selection: ItinerarySelection | null;
  onSelect: SelectEntry;
  offline?: boolean;
  editing: EntryActions | null;
  panels: PlannerEditor["panels"] | undefined;
  renderBefore?: (item: TripItem) => ReactNode;
  owners?: ReadonlyMap<string, string>;
  empty?: ReactNode;
}) {
  const endpoint =
    boundary && endpointMode ? (
      <div
        className={`route-endpoint route-endpoint-${boundary} route-endpoint-${endpointMode}`}
        aria-hidden="true"
      >
        <i className="route-endpoint-rail" />
        <i className="route-endpoint-cap" />
      </div>
    ) : null;
  if (items.length === 0 && boundary) return endpoint;
  const keys = order ?? items.map((item) => (boundary ? `${item.id}:${boundary}` : item.id));
  const continuations = routeContinuations(keys, legs);
  const legByDestination = new Map(legs.map((leg) => [leg.toId, leg]));
  const droppableId = editing
    ? dayId === null
      ? "inbox"
      : `day:${dayId}${boundary ? `:${boundary}` : ""}`
    : null;

  const renderList = (drop?: DroppableProvided) => (
    <div className="itinerary-list" ref={drop?.innerRef} {...drop?.droppableProps}>
      {items.map((item, index) => {
        const key = boundary ? `${item.id}:${boundary}` : item.id;
        const leg = legByDestination.get(key);
        const continuation = continuations.has(key);
        const selected = selection?.selectedId === item.id;
        const active =
          selected && selection.editorDay === dayId && selection.editorBoundary === boundary;
        const extra = offline && hasOfflineDetails(item);
        const expandable = !editing && (extra || Boolean(item.details.trim()));
        const expanded = active && expandable;
        const editor = panels?.find(
          (entry) => entry.id === item.id && entry.boundary === boundary && entry.dayId === dayId,
        )?.panel;
        return (
          <div
            className="itinerary-unit"
            key={item.id}
            data-first={key === keys[0] && !leg ? "" : undefined}
            data-last={key === keys.at(-1) ? "" : undefined}
          >
            {renderBefore?.(item)}
            <ItineraryEntry
              item={item}
              dayId={dayId}
              items={items}
              index={index}
              boundary={boundary}
              boundaryDate={boundaryDate}
              places={places}
              stopsByPlace={stopsByPlace}
              leg={leg}
              continuation={continuation}
              distanceUnit={distanceUnit}
              timeZone={timeZone}
              warning={warnings.get(item.id)?.join(" ")}
              selected={selected}
              expandable={expandable}
              open={editing ? active || !!editor : expanded}
              editing={editing}
              owned={owners?.has(item.id) ?? false}
              droppableId={droppableId}
              onSelect={onSelect}
            />
            {editor}
            {expanded && extra && <OfflineDetails item={item} />}
            {expanded && item.details.trim() && (
              <Suspense fallback={null}>
                <MarkdownPreview source={item.details} />
              </Suspense>
            )}
          </div>
        );
      })}
      {items.length === 0 ? empty : null}
      {drop && <TransportLeg placeholder />}
      {drop?.placeholder}
    </div>
  );

  return (
    <>
      {boundary === "start" ? endpoint : null}
      {droppableId ? (
        <Droppable droppableId={droppableId} isDropDisabled={Boolean(boundary)}>
          {renderList}
        </Droppable>
      ) : (
        renderList()
      )}
      {boundary === "end" ? endpoint : null}
    </>
  );
}
