import { useCallback, useRef, useState } from "react";
import type { TripItem, TripSnapshot } from "~/features/trip/model";
import type { EditorMotion } from "./EditorPanel";
import type { ViewMode } from "./PanelResizer";
import { usePlannerNavigation } from "./usePlannerNavigation";

export function usePlannerView(snapshot: TripSnapshot, cancelCreation: () => void) {
  const [view, setView] = useState<ViewMode>("split");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusedExpenseId, setFocusedExpenseId] = useState<string | null>(null);
  const [editorDay, setEditorDay] = useState<string | null>(null);
  const [editorBoundary, setEditorBoundary] = useState<"start" | "end" | null>(null);
  const [mapPlaceId, setMapPlaceId] = useState<string | null>(null);
  const [mapDayFocus, setMapDayFocus] = useState<{ dayId: string; serial: number } | null>(null);
  const editorPanel = useRef<EditorMotion>(null);
  const closeEditor = useCallback(() => {
    setMapPlaceId(null);
    setSelectedId(null);
    setEditorDay(null);
    setEditorBoundary(null);
  }, []);

  const dismissEditor = () => {
    if (editorPanel.current) editorPanel.current.dismiss();
    else closeEditor();
  };

  const finishDismissal = useCallback(() => {
    if (editorPanel.current?.closing) closeEditor();
  }, [closeEditor]);
  const navigation = usePlannerNavigation({
    snapshot,
    view,
    setView,
    closeEditor,
    finishDismissal,
    cancelCreation,
  });
  const {
    plannerContent,
    changePlannerContent,
    mapDestinationDay,
    setActiveDay,
    setNavigationDay,
    jumpToDay,
    jumpToInbox,
  } = navigation;
  const selected = selectedId ? (snapshot.items[selectedId] ?? null) : null;

  const selectItem = (
    id: string,
    dayId?: string | null,
    boundary: "start" | "end" | null = null,
  ) => {
    const targetDay = dayId === undefined ? (snapshot.items[id]?.dayId ?? null) : dayId;
    if (selectedId === id && editorDay === targetDay && editorBoundary === boundary) {
      if (editorPanel.current) editorPanel.current.toggle();
      else closeEditor();
      return;
    }
    if (dayId) {
      setNavigationDay(null);
      setActiveDay(dayId);
      mapDestinationDay.current = dayId;
    }
    setSelectedId(id);
    setEditorDay(targetDay);
    setEditorBoundary(boundary);
    const placeId = snapshot.items[id]?.place?.placeId ?? null;
    setMapPlaceId(placeId);
    if (placeId || snapshot.items[id]?.type === "transport") setView("split");
  };
  const moveEditor = (dayId: string | null) => {
    setEditorDay(dayId);
    if (dayId) setActiveDay(dayId);
  };
  const activateEditor = () => {
    if (editorDay) setActiveDay(editorDay);
  };

  const focusDayRoute = (dayId: string) => {
    setMapPlaceId(null);
    setView((current) => (current === "list" ? "split" : current));
    setMapDayFocus((request) => ({
      dayId,
      serial: (request?.serial ?? 0) + 1,
    }));
  };
  const selectNewPlace = (item: TripItem, destinationDay: string | null, placeId: string) => {
    if (destinationDay) jumpToDay(destinationDay);
    else jumpToInbox();
    setSelectedId(item.id);
    setEditorDay(destinationDay);
    setEditorBoundary(null);
    setMapPlaceId(placeId);
    setView("split");
  };
  const selectMapPlace = (placeId: string | null, orderedItems: TripItem[]) => {
    if (plannerContent === "expenses" && placeId) {
      const item = orderedItems.find(
        (candidate) =>
          candidate.place?.placeId === placeId ||
          candidate.transport?.from?.placeId === placeId ||
          candidate.transport?.to?.placeId === placeId,
      );
      const linked =
        item && Object.values(snapshot.expenses).find((expense) => expense.itemId === item.id);
      if (linked) {
        setFocusedExpenseId(linked.id);
        if (view === "map") setView("split");
        return;
      }
      if (item) {
        changePlannerContent("itinerary");
        selectItem(item.id);
        return;
      }
    }
    if (placeId && placeId !== mapPlaceId) closeEditor();
    setMapPlaceId(placeId);
  };

  return {
    navigation,
    display: { view, setView },
    selection: {
      selected,
      selectedId,
      editorDay,
      editorBoundary,
      editorPanel,
      dismissEditor,
      selectItem,
      closeEditor,
      moveEditor,
      activateEditor,
    },
    map: {
      mapPlaceId,
      mapDayFocus,
      mapDestinationDay,
      selectNewPlace,
      selectMapPlace,
      setMapPlaceId,
    },
    focusDayRoute,
    focusedExpenseId,
    setFocusedExpenseId,
  };
}

export type PlannerView = ReturnType<typeof usePlannerView>;
export type PlannerNavigation = PlannerView["navigation"];
export type PlannerSelection = PlannerView["selection"];
