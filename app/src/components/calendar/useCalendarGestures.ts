import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CalendarSegment, CalendarStay } from "~/features/trip/calendar-layout";
import type { CalendarStartHour, Lodging, TripDay, TripItem } from "~/features/trip/model";
import {
  type CalendarSelectionBox,
  isCalendarDropPoint,
  itemVersion,
  lodgingRangeForPointer,
  type CalendarPreview as Preview,
  pointerDelta,
} from "./calendar-coordinates";
import {
  type AdjustmentAction,
  adjustmentForItem,
  changesForItemGesture,
  type DragPointer,
  type ItemChange,
  type ItemGesture,
  itemGestureMembers,
  previewsForItemGesture,
} from "./calendar-item-gestures";
import {
  beginLodgingGesture,
  initialLodgingPreview,
  type LodgingGesture,
  type LodgingPointer,
  type LodgingPreview,
  lodgingForDrop,
  lodgingPointerForGesture,
  lodgingWithLeaveTime,
  type StayGesture,
  type StayPreview,
  stayPreviewForPointer,
} from "./calendar-lodging-gestures";
import { type SelectionGesture, useCalendarSelection } from "./useCalendarSelection";
import { type TimeGuide, useCalendarViewport } from "./useCalendarViewport";

type PointerPosition = Pick<PointerEvent, "pointerId" | "clientX" | "clientY">;

type Gesture = ItemGesture | LodgingGesture | StayGesture | SelectionGesture;

type LongPress = {
  pointerId: number;
  startX: number;
  startY: number;
  timer: number;
};

type GestureMessage =
  | "calendarGestureCanceled"
  | "calendarItemLimit"
  | "calendarItemsLimit"
  | "calendarStayLimit";

type CalendarGesturesInput = {
  days: readonly TripDay[];
  focusRequest: { dayId: string; serial: number } | null;
  orderedItems: readonly TripItem[];
  layout: readonly { segments: readonly CalendarSegment[] }[];
  calendarStartHour: CalendarStartHour;
  selectedId: string | null;
  onClearSelection: () => void;
  onChangeItem: (change: ItemChange) => { clamped: boolean };
  onChangeItems: (changes: readonly ItemChange[]) => { clamped: boolean };
  onChangeLodging: (item: TripItem, lodging: Lodging) => { clamped: boolean };
  onCloseMenu: () => void;
  onLongPressItem: (segment: CalendarSegment, x: number, y: number) => void;
};

export type CalendarGestures = {
  scroller: RefObject<HTMLDivElement | null>;
  gesture: Gesture | null;
  preview: Preview | null;
  groupPreviews: readonly Preview[];
  selectedIds: ReadonlySet<string>;
  selectionBox: CalendarSelectionBox | null;
  limitMessage: GestureMessage | null;
  dragPointer: DragPointer | null;
  lodgingPreview: LodgingPreview | null;
  lodgingPointer: LodgingPointer | null;
  stayPreview: StayPreview | null;
  timeGuide: TimeGuide | null;
  beginItemGesture: (
    event: ReactPointerEvent,
    segment: CalendarSegment,
    edge: ItemGesture["edge"],
  ) => void;
  beginItemInteraction: (event: ReactPointerEvent, segment: CalendarSegment) => void;
  beginSelection: (event: ReactPointerEvent<HTMLFieldSetElement>) => void;
  startLodging: (event: ReactPointerEvent, item: TripItem, edge: LodgingGesture["edge"]) => void;
  startStay: (event: ReactPointerEvent, stay: CalendarStay) => void;
  adjustItem: (segment: CalendarSegment, action: AdjustmentAction) => void;
  handleItemKey: (event: ReactKeyboardEvent<HTMLElement>, segment: CalendarSegment) => void;
  updateTimeGuide: (event: ReactPointerEvent<HTMLElement>, dayId: string) => void;
  clearTimeGuide: (dayId: string) => void;
  dismissForMenu: () => void;
  consumeSuppressedClick: () => boolean;
  selectItem: (itemId: string) => void;
  toggleItem: (itemId: string) => void;
};

export function useCalendarGestures({
  days,
  focusRequest,
  orderedItems,
  layout,
  calendarStartHour,
  selectedId,
  onClearSelection,
  onChangeItem,
  onChangeItems,
  onChangeLodging,
  onCloseMenu,
  onLongPressItem,
}: CalendarGesturesInput): CalendarGestures {
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [groupPreviews, setGroupPreviews] = useState<readonly Preview[]>([]);
  const [limitMessage, setLimitMessage] = useState<GestureMessage | null>(null);
  const [dragPointer, setDragPointer] = useState<DragPointer | null>(null);
  const longPress = useRef<LongPress | null>(null);
  const suppressItemClick = useRef(false);
  const lastPointer = useRef<PointerPosition | null>(null);
  const [lodgingPreview, setLodgingPreview] = useState<LodgingPreview | null>(null);
  const [lodgingPointer, setLodgingPointer] = useState<LodgingPointer | null>(null);
  const [stayPreview, setStayPreview] = useState<StayPreview | null>(null);
  const dayIndex = useMemo(() => new Map(days.map((day, index) => [day.id, index])), [days]);
  const itemVersions = useMemo(
    () => new Map(orderedItems.map((item) => [item.id, itemVersion(item)])),
    [orderedItems],
  );
  const itemDragging =
    ((gesture?.type === "item" || gesture?.type === "lodging") &&
      gesture.active &&
      gesture.edge === "move") ??
    false;

  useEffect(
    () => () => {
      if (longPress.current) window.clearTimeout(longPress.current.timer);
    },
    [],
  );
  useEffect(() => {
    if (!itemDragging) return;
    document.documentElement.dataset.calendarDragging = "";
    return () => {
      delete document.documentElement.dataset.calendarDragging;
    };
  }, [itemDragging]);

  const {
    selectedIds,
    selectionBox,
    beginSelection,
    updateSelection,
    finishSelection,
    selectItem,
    toggleItem,
  } = useCalendarSelection({
    selectedId,
    onClearSelection,
    onBegin: () => {
      onCloseMenu();
      setPreview(null);
      setGroupPreviews([]);
    },
    setGesture,
  });
  const { scroller, timeGuide, updateTimeGuide, clearTimeGuide } = useCalendarViewport(
    focusRequest,
    gesture !== null,
  );

  useEffect(() => {
    if (!gesture || gesture.type === "selection") return;
    const changed =
      gesture.type === "item"
        ? gesture.members.some((member) => itemVersions.get(member.item.id) !== member.version)
        : itemVersions.get(gesture.item.id) !== gesture.version;
    if (!changed) return;
    setGesture(null);
    setPreview(null);
    setGroupPreviews([]);
    setDragPointer(null);
    setLimitMessage("calendarGestureCanceled");
    setLodgingPreview(null);
    setStayPreview(null);
    setLodgingPointer(null);
  }, [gesture, itemVersions]);

  useEffect(() => {
    const update = (event: PointerPosition) => {
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      if (gesture.type === "selection") {
        updateSelection(gesture, event, scroller.current);
        return;
      }
      const pending = longPress.current;
      if (
        pending?.pointerId === event.pointerId &&
        Math.hypot(event.clientX - pending.startX, event.clientY - pending.startY) > 8
      ) {
        window.clearTimeout(pending.timer);
        longPress.current = null;
      }
      if (gesture.type === "stay") {
        const next = stayPreviewForPointer(gesture, event, scroller.current);
        if (next) setStayPreview(next);
        return;
      }
      const moved = Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) > 4;
      if (gesture.edge === "move" && !gesture.active && !moved) return;
      if (gesture.type === "lodging") {
        if (gesture.edge === "move" && !gesture.active) {
          suppressItemClick.current = true;
          setGesture({ ...gesture, active: true });
          setLodgingPreview(initialLodgingPreview(gesture));
        }
        const range = lodgingRangeForPointer(gesture, event.clientX, scroller.current, days);
        if (range) setLodgingPreview({ item: gesture.item, ...range });
        setLodgingPointer(lodgingPointerForGesture(gesture, event));
        return;
      }
      if (gesture.edge === "move" && !gesture.active) {
        setGesture({ ...gesture, active: true });
      }
      if (moved) suppressItemClick.current = true;
      if (gesture.edge === "move") {
        setDragPointer(
          gesture.dragBox ? { ...gesture.dragBox, x: event.clientX, y: event.clientY } : null,
        );
      }
      const next = previewsForItemGesture(
        gesture,
        pointerDelta(scroller.current, event, gesture),
        days,
        calendarStartHour,
      );
      setPreview(next.primary);
      setGroupPreviews(next.group);
    };
    const move = (event: PointerEvent) => {
      lastPointer.current = {
        pointerId: event.pointerId,
        clientX: event.clientX,
        clientY: event.clientY,
      };
      update(event);
    };
    const finish = (event: PointerEvent) => {
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      lastPointer.current = null;
      if (gesture.type === "selection") {
        setGesture(null);
        finishSelection();
        return;
      }
      const pending = longPress.current;
      if (pending?.pointerId === event.pointerId) {
        window.clearTimeout(pending.timer);
        longPress.current = null;
      }
      if (suppressItemClick.current) {
        window.setTimeout(() => {
          suppressItemClick.current = false;
        }, 0);
      }
      if (gesture.type === "item") {
        const validDrop = gesture.edge !== "move" || isCalendarDropPoint(scroller.current, event);
        const nextPreviews =
          gesture.edge === "move" && groupPreviews.length > 0
            ? groupPreviews
            : preview
              ? [preview]
              : [];
        setGesture(null);
        setPreview(null);
        setGroupPreviews([]);
        setDragPointer(null);
        if (nextPreviews.length === 0) return;
        if (!validDrop) return;
        const changes = changesForItemGesture(
          gesture,
          nextPreviews,
          dayIndex,
          days,
          layout,
          calendarStartHour,
        );
        const result =
          changes.length > 1
            ? onChangeItems(changes)
            : changes[0]
              ? onChangeItem(changes[0])
              : null;
        if (result?.clamped) {
          setLimitMessage(changes.length === 1 ? "calendarItemLimit" : "calendarItemsLimit");
        }
        return;
      }
      if (gesture.type === "stay") {
        const nextMinute =
          stayPreview?.key === `${gesture.item.id}:${gesture.dayId}`
            ? stayPreview.endMinute
            : gesture.startMinute;
        setGesture(null);
        setStayPreview(null);
        const lodging = gesture.item.lodging;
        if (!lodging || nextMinute === gesture.startMinute) return;
        onChangeLodging(
          gesture.item,
          lodgingWithLeaveTime(lodging, gesture.dayId, nextMinute, calendarStartHour),
        );
        return;
      }
      const next = lodgingForDrop(gesture, event, scroller.current, days);
      setGesture(null);
      setLodgingPreview(null);
      setLodgingPointer(null);
      if (!next) return;
      const result = onChangeLodging(gesture.item, next);
      if (result.clamped) {
        setLimitMessage("calendarStayLimit");
      }
    };
    window.addEventListener("pointermove", move);
    const replay = () => {
      if (lastPointer.current) update(lastPointer.current);
    };
    const container = scroller.current;
    container?.addEventListener("scroll", replay, { passive: true });
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      container?.removeEventListener("scroll", replay);
      window.removeEventListener("pointercancel", finish);
    };
  }, [
    calendarStartHour,
    dayIndex,
    days,
    finishSelection,
    gesture,
    groupPreviews,
    layout,
    onChangeItem,
    onChangeItems,
    onChangeLodging,
    preview,
    scroller,
    stayPreview,
    updateSelection,
  ]);

  const beginItemGesture = (
    event: ReactPointerEvent,
    segment: CalendarSegment,
    edge: ItemGesture["edge"],
  ) => {
    if ((edge === "start" && segment.continuesBefore) || (edge === "end" && segment.continuesAfter))
      return;
    event.preventDefault();
    const selectedItems =
      edge === "move" && selectedIds.has(segment.item.id)
        ? orderedItems.filter(
            (item) =>
              selectedIds.has(item.id) &&
              item.type !== "note" &&
              item.type !== "lodging" &&
              item.dayId &&
              (item.id === segment.item.id || item.startTime),
          )
        : [segment.item];
    const members = itemGestureMembers(selectedItems, segment, dayIndex, calendarStartHour);
    const primary = members.find((member) => member.item.id === segment.item.id);
    if (!primary) return;
    if (edge === "move" && !selectedIds.has(segment.item.id) && !event.ctrlKey && !event.metaKey) {
      selectItem(segment.item.id);
    }
    setLimitMessage(null);
    onCloseMenu();
    setGroupPreviews([]);
    const bounds = event.currentTarget
      .closest<HTMLElement>("[data-calendar-item-id]")
      ?.getBoundingClientRect();
    setDragPointer(null);
    setGesture({
      type: "item",
      item: segment.item,
      edge,
      active: edge !== "move",
      dragBox:
        edge === "move" && bounds
          ? {
              offsetX: event.clientX - bounds.left,
              offsetY: event.clientY - bounds.top,
              width: bounds.width,
              height: bounds.height,
            }
          : null,
      pointerId: event.pointerId,
      startScrollLeft: scroller.current?.scrollLeft ?? 0,
      startScrollTop: scroller.current?.scrollTop ?? 0,
      startX: event.clientX,
      startY: event.clientY,
      startAbsolute: primary.startAbsolute,
      endAbsolute: primary.endAbsolute,
      members,
    });
  };

  const beginItemInteraction = (event: ReactPointerEvent, segment: CalendarSegment) => {
    suppressItemClick.current = false;
    if (event.pointerType !== "mouse") {
      if (longPress.current) window.clearTimeout(longPress.current.timer);
      const pointerId = event.pointerId;
      const x = event.clientX;
      const y = event.clientY;
      const timer = window.setTimeout(() => {
        if (longPress.current?.pointerId !== pointerId) return;
        longPress.current = null;
        onLongPressItem(segment, x, y);
      }, 500);
      longPress.current = {
        pointerId,
        startX: x,
        startY: y,
        timer,
      };
    }
    beginItemGesture(event, segment, "move");
  };

  const startLodging = (event: ReactPointerEvent, item: TripItem, edge: LodgingGesture["edge"]) => {
    if (edge === "move") suppressItemClick.current = false;
    const next = beginLodgingGesture(event, item, edge, scroller.current, onCloseMenu);
    if (!next) return;
    setLimitMessage(null);
    setPreview(null);
    setDragPointer(null);
    setLodgingPreview(next.active ? initialLodgingPreview(next) : null);
    setLodgingPointer(next.active ? next.pointer : null);
    setGesture(next);
  };

  const startStay = (event: ReactPointerEvent, stay: CalendarStay) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    onCloseMenu();
    setLimitMessage(null);
    selectItem(stay.item.id);
    setStayPreview({ key: stay.key, endMinute: stay.endMinute });
    setGesture({
      type: "stay",
      item: stay.item,
      dayId: stay.dayId,
      pointerId: event.pointerId,
      startY: event.clientY,
      startMinute: stay.endMinute,
      version: itemVersion(stay.item),
    });
  };

  const adjustItem = (segment: CalendarSegment, action: AdjustmentAction) => {
    const change = adjustmentForItem(segment, action, dayIndex, days, calendarStartHour);
    if (!change) return;
    const result = onChangeItem(change);
    setLimitMessage(result.clamped ? "calendarItemLimit" : null);
  };

  const handleItemKey = (event: ReactKeyboardEvent<HTMLElement>, segment: CalendarSegment) => {
    if (event.target !== event.currentTarget) return;
    const action =
      event.key === "ArrowLeft"
        ? "previous-day"
        : event.key === "ArrowRight"
          ? "next-day"
          : event.key === "ArrowUp" && event.shiftKey
            ? "shorter"
            : event.key === "ArrowDown" && event.shiftKey
              ? "longer"
              : event.key === "ArrowUp"
                ? "earlier"
                : event.key === "ArrowDown"
                  ? "later"
                  : null;
    if (!action) return;
    event.preventDefault();
    adjustItem(segment, action);
  };

  const dismissForMenu = () => {
    if (longPress.current) {
      window.clearTimeout(longPress.current.timer);
      longPress.current = null;
    }
    setGesture(null);
    setPreview(null);
    setDragPointer(null);
  };
  const consumeSuppressedClick = () => {
    if (!suppressItemClick.current) return false;
    suppressItemClick.current = false;
    return true;
  };

  return {
    scroller,
    gesture,
    preview,
    groupPreviews,
    selectedIds,
    selectionBox,
    limitMessage,
    dragPointer,
    lodgingPreview,
    lodgingPointer,
    stayPreview,
    timeGuide,
    beginItemGesture,
    beginItemInteraction,
    beginSelection,
    startLodging,
    startStay,
    adjustItem,
    handleItemKey,
    updateTimeGuide,
    clearTimeGuide,
    dismissForMenu,
    consumeSuppressedClick,
    selectItem,
    toggleItem,
  };
}
