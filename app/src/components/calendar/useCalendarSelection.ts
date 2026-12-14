import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useState } from "react";
import {
  rectangleForPoints,
  rectanglesIntersect,
  type CalendarSelectionBox as SelectionBox,
} from "./calendar-coordinates";

export type SelectionGesture = {
  type: "selection";
  pointerId: number;
  startX: number;
  startY: number;
  baseIds: readonly string[];
};

export function useCalendarSelection({
  selectedId,
  onClearSelection,
  onBegin,
  setGesture,
}: {
  selectedId: string | null;
  onClearSelection: () => void;
  onBegin: () => void;
  setGesture: (gesture: SelectionGesture) => void;
}) {
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(
    () => new Set(selectedId ? [selectedId] : []),
  );
  const [selectionBox, setSelectionBox] = useState<SelectionBox | null>(null);

  useEffect(() => {
    setSelectedIds(selectedId ? new Set([selectedId]) : new Set());
  }, [selectedId]);

  const beginSelection = (event: ReactPointerEvent<HTMLFieldSetElement>) => {
    if (event.button !== 0 || event.target !== event.currentTarget) return;
    event.preventDefault();
    const baseIds = event.ctrlKey || event.metaKey ? [...selectedIds] : [];
    if (baseIds.length === 0) {
      setSelectedIds(new Set());
      onClearSelection();
    }
    onBegin();
    setSelectionBox({ left: event.clientX, top: event.clientY, width: 0, height: 0 });
    setGesture({
      type: "selection",
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      baseIds,
    });
  };

  const updateSelection = useCallback(
    (
      gesture: SelectionGesture,
      event: Pick<PointerEvent, "clientX" | "clientY">,
      container: HTMLDivElement | null,
    ) => {
      const box = rectangleForPoints(gesture.startX, gesture.startY, event.clientX, event.clientY);
      setSelectionBox(box);
      const selected = new Set(gesture.baseIds);
      const items = container?.querySelectorAll<HTMLElement>("[data-calendar-item-id]");
      for (const element of items ?? []) {
        if (rectanglesIntersect(box, element.getBoundingClientRect())) {
          const id = element.dataset.calendarItemId;
          if (id) selected.add(id);
        }
      }
      setSelectedIds(selected);
    },
    [],
  );
  const finishSelection = useCallback(() => setSelectionBox(null), []);
  const selectItem = (itemId: string) => setSelectedIds(new Set([itemId]));
  const toggleItem = (itemId: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
    if (selectedId === itemId) onClearSelection();
  };

  return {
    selectedIds,
    selectionBox,
    beginSelection,
    updateSelection,
    finishSelection,
    selectItem,
    toggleItem,
  };
}
