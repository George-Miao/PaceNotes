import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import { useCallback, useRef, useState } from "react";
import type { TripItem, TripSnapshot } from "~/features/trip/model";
import type { EditorMotion, EditorPosition } from "./EditorPanel";
import type { ViewMode } from "./PanelResizer";
import { usePlannerNavigation } from "./usePlannerNavigation";

const noExits: EditorPosition[] = [];

export function usePlannerView(
  snapshot: Pick<TripSnapshot, "days" | "items" | "timeZone"> &
    Partial<Pick<TripSnapshot, "expenses">>,
  cancelCreation?: () => void,
) {
  const stacked = useMediaQuery("(max-width: 48rem)", {});
  const [view, setView] = useState<ViewMode>("list");
  const toggleMap = () => setView((current) => (current === "split" ? "list" : "split"));
  const setPlannerVisible = (visible: boolean) => {
    setView((current) => (current === "list" ? current : visible ? "split" : "map"));
  };
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusedExpenseId, setFocusedExpenseId] = useState<string | null>(null);
  const [editorDay, setEditorDay] = useState<string | null>(null);
  const [editorBoundary, setEditorBoundary] = useState<"start" | "end" | null>(null);
  const [mapPlaceId, setMapPlaceId] = useState<string | null>(null);
  const [mapDayFocus, setMapDayFocus] = useState<{ dayId: string; serial: number } | null>(null);
  const editorPanel = useRef<EditorMotion>(null);
  const [exiting, setExiting] = useState(noExits);
  const finishExit = useCallback((position: EditorPosition) => {
    setExiting((list) =>
      list.includes(position) ? list.filter((entry) => entry !== position) : list,
    );
  }, []);
  const closeEditor = useCallback(() => {
    setMapPlaceId(null);
    setSelectedId(null);
    setEditorDay(null);
    setEditorBoundary(null);
    setExiting(noExits);
  }, []);

  const dismissEditor = () => {
    if (editorPanel.current) editorPanel.current.dismiss();
    else closeEditor();
  };

  const finishDismissal = useCallback(() => {
    if (editorPanel.current?.closing) closeEditor();
    else setExiting(noExits);
  }, [closeEditor]);
  const navigation = usePlannerNavigation({
    snapshot,
    allowExpenses: snapshot.expenses !== undefined,
    view,
    setPlannerVisible,
    closeEditor,
    finishDismissal: stacked ? closeEditor : finishDismissal,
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
    if (!stacked && editorPanel.current && selectedId) {
      // Reopening a row cancels just that exit, including a particular night
      // of a stay that also appears on other days.
      const previous = { id: selectedId, dayId: editorDay, boundary: editorBoundary };
      setExiting((list) => [
        ...list.filter(
          (entry) => entry.id !== id || entry.dayId !== targetDay || entry.boundary !== boundary,
        ),
        previous,
      ]);
    }
    if (dayId) {
      setNavigationDay(null);
      setActiveDay(dayId);
      mapDestinationDay.current = dayId;
    }
    setMapDayFocus(null);
    setSelectedId(id);
    setEditorDay(targetDay);
    setEditorBoundary(boundary);
    setMapPlaceId(snapshot.items[id]?.place?.placeId ?? null);
    if (view === "map") setPlannerVisible(true);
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
    setPlannerVisible(true);
  };
  const selectMapPlace = (placeId: string | null, orderedItems: TripItem[]) => {
    if (plannerContent === "expenses" && snapshot.expenses && placeId) {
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
        if (view === "map") setPlannerVisible(true);
        return;
      }
      if (item) {
        changePlannerContent("itinerary");
        selectItem(item.id);
        return;
      }
    }
    if (stacked || (placeId && placeId !== mapPlaceId)) closeEditor();
    setMapPlaceId(placeId);
  };

  return {
    navigation,
    display: { view, toggleMap, setPlannerVisible, stacked },
    selection: {
      stacked,
      selected,
      selectedId,
      editorDay,
      editorBoundary,
      editorPanel,
      exiting,
      finishExit,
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
