import { Dialog } from "@base-ui/react/dialog";
import { Icon } from "@iconify/react";
import calendarIcon from "@iconify-icons/lucide/calendar";
import calendarDeleteIcon from "@iconify-icons/lucide/calendar-x-2";
import coinsIcon from "@iconify-icons/lucide/coins";
import eyeIcon from "@iconify-icons/lucide/eye";
import branchIcon from "@iconify-icons/lucide/git-fork";
import listIcon from "@iconify-icons/lucide/list";
import mapIcon from "@iconify-icons/lucide/map";
import mapPinIcon from "@iconify-icons/lucide/map-pin";
import plusIcon from "@iconify-icons/lucide/plus";
import redoIcon from "@iconify-icons/lucide/redo-2";
import routeIcon from "@iconify-icons/lucide/route";
import searchIcon from "@iconify-icons/lucide/search";
import settingsIcon from "@iconify-icons/lucide/settings-2";
import shareIcon from "@iconify-icons/lucide/share-2";
import trashIcon from "@iconify-icons/lucide/trash-2";
import triangleAlertIcon from "@iconify-icons/lucide/triangle-alert";
import undoIcon from "@iconify-icons/lucide/undo-2";
import userIcon from "@iconify-icons/lucide/user";
import usersIcon from "@iconify-icons/lucide/users";
import { useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type AlternativeActions,
  type AlternativePanel,
  ChoiceNotice,
  ChoiceSelector,
} from "~/components/alternatives/AlternativeControls";
import scopeStyles from "~/components/alternatives/EntryScope.module.css";
import {
  noChoices,
  selectorsForDay,
  useAlternatives,
} from "~/components/alternatives/useAlternatives";
import { PlaceSearch } from "~/components/places/PlaceSearch";
import { TripmateJoinDialog } from "~/components/tripmates/TripmateJoinDialog";
import { Brand } from "~/components/ui/Brand";
import { Modal } from "~/components/ui/Modal";
import modalStyles from "~/components/ui/Modal.module.css";
import { WebAccountLinks } from "~/components/ui/WebAccountLinks";
import {
  addTripDay,
  addTripItem,
  addTripItemWithNextTravelMode,
  applyAlternativeChange,
  applyCalendarItemChange,
  applyCalendarItemChanges,
  type CalendarItemChange,
  createTripmate,
  deleteTripDay,
  moveTripItem,
  readTripDocument,
  removeTripItem,
  scheduleTripItem,
  selectTripRoute,
  setTripField,
  setTripOrder,
  setTripSettings,
  updateTripItem,
  validateTripSettings,
} from "~/features/collaboration/document";
import { useTripDocument } from "~/features/collaboration/use-trip-document";
import { rebaseTripCurrency } from "~/features/expense/rebase.functions";
import { financialFingerprint } from "~/features/expense/revision";
import {
  type GooglePlaceSelection,
  type GooglePlaceView,
  googleLibraryLanguage,
  resolveGooglePlace,
} from "~/features/google/google";
import { itemTitle } from "~/features/google/item-title";
import { readGooglePlacementTravelTimes } from "~/features/google/place-placement-routes";
import { buildDayRouteExport, type DayRouteExportReason } from "~/features/google/route-export";
import { useGooglePlaceViews } from "~/features/google/use-place-views";
import { useTripTitle } from "~/features/google/use-trip-title";
import type { MapStop, RouteLeg } from "~/features/routing/route-legs";
import {
  activeChoices,
  choiceDays,
  itemsInOrder,
  optionOwners,
  placedItem,
  projectTrip,
  rangeImpact,
  selectOption,
  type TripChoice,
} from "~/features/trip/alternatives";
import { preferredUiLanguage, uiLanguageStorageKey } from "~/features/trip/browser-language";
import { calendarOrder } from "~/features/trip/calendar-layout";
import { buildDayPlans } from "~/features/trip/day-plan";
import { createTripText, TripLanguageProvider, UiLanguageProvider } from "~/features/trip/language";
import {
  effectiveTripLanguage,
  itemForCreate,
  itemTimeIssue,
  LocalTimeError,
  type Lodging,
  lodgingForDates,
  reorder,
  type TimeChoice,
  type TripItem,
  type TripLanguage,
} from "~/features/trip/model";
import {
  defaultTravelModeForPlacement,
  findBestPlaceInsertion,
  nearestPlaceDay,
} from "~/features/trip/place-placement";
import { addDateDays } from "~/features/trip/temporal";
import { deleteTrip } from "~/features/trip/trip.functions";
import { DayAddControl, type DayAddItemType } from "./DayAddControl";
import { DayLabel } from "./DayLabel";
import { ItemEditorSkeleton } from "./ItemEditorSkeleton";
import type { ItineraryDrop } from "./ItineraryList";
import { PanelResizer, useSheetResize, type ViewMode } from "./PanelResizer";
import { PlannerHeaderActions } from "./PlannerHeaderActions";
import { buildRouteStops, placeReferences, usePlannerRoutes } from "./planner-routes";
import { buildScheduleWarnings, timeForPosition } from "./planner-schedule";
import { TitleField } from "./TitleField";
import { usePlannerNavigation } from "./usePlannerNavigation";
import { useTripCurrency } from "./useTripCurrency";

const noWarnings = new Map<string, string[]>();
const emptyItems: TripItem[] = [];
const emptyLegs: RouteLeg[] = [];
const emptyStops: MapStop[] = [];
const AlternativeManager = lazy(() => import("~/components/alternatives/AlternativeManager"));
const AlternativeComparison = lazy(() => import("~/components/alternatives/AlternativeComparison"));
// Calendar and expense links do not need the itinerary drag and drop runtime.
const ItineraryDragArea = lazy(() =>
  import("./ItineraryList").then(({ ItineraryDragArea }) => ({ default: ItineraryDragArea })),
);
const ItineraryList = lazy(() =>
  import("./ItineraryList").then(({ ItineraryList }) => ({ default: ItineraryList })),
);
const Calendar = lazy(() =>
  import("~/components/calendar/Calendar").then(({ Calendar }) => ({ default: Calendar })),
);
const TripSettingsDialog = lazy(() =>
  import("./TripSettingsDialog").then(({ TripSettingsDialog }) => ({
    default: TripSettingsDialog,
  })),
);
// Editing UI loads only after selecting an item.
const ItemEditor = lazy(async () => {
  const module = await import("./ItemEditor");
  return { default: module.ItemEditor };
});
// Expenses load only when the workspace opens, outside the initial planner bundle.
const ExpensesWorkspace = lazy(async () => {
  const module = await import("~/components/expenses/ExpensesWorkspace");
  return { default: module.ExpensesWorkspace };
});
// Tripmate details stay outside the initial planner bundle.
const TripmatesDialog = lazy(async () => {
  const module = await import("~/components/expenses/TripmatesDialog");
  return { default: module.TripmatesDialog };
});
// The map is a deliberate lazy boundary so list planning does not load its renderer.
const TripMap = lazy(async () => {
  const module = await import("~/components/places/TripMap");
  return { default: module.TripMap };
});
type CalendarChange = {
  item: TripItem;
  dayId: string;
  startTime: string | null;
  durationMinutes: number;
  orderBeforeId?: string | null;
  extendThrough?: string;
};

const emphasizedTitleToken = "\uE000";
const guestIdentity = "guest";

export function Planner({ tripId, signedIn }: { tripId: string; signedIn: boolean }) {
  const navigate = useNavigate();
  const {
    document,
    snapshot: canonicalSnapshot,
    syncState,
    hasSynced,
    collaborators,
    setPresenceIdentity,
    undo: undoEdit,
    redo: redoEdit,
    canUndo,
    canRedo,
  } = useTripDocument(tripId, signedIn);
  const choices = canonicalSnapshot.choices ?? noChoices;
  const {
    displayed,
    show,
    selected: selectShared,
    local,
    changed,
    showSelected,
  } = useAlternatives(choices);
  const [panel, setPanel] = useState<AlternativePanel | null>(null);
  const [alternativeError, setAlternativeError] = useState<
    "alternativeFailure" | "alternativeLimit" | "alternativeReservationTime" | null
  >(null);
  const { snapshot, owners } = useMemo(() => {
    const owners = new Map<string, string>();
    return { snapshot: projectTrip(canonicalSnapshot, displayed, owners), owners };
  }, [canonicalSnapshot, displayed]);
  const undo = useCallback(() => {
    undoEdit();
    local(readTripDocument(document).choices ?? noChoices);
  }, [document, local, undoEdit]);
  const redo = useCallback(() => {
    redoEdit();
    local(readTripDocument(document).choices ?? noChoices);
  }, [document, local, redoEdit]);
  const [opened, setOpened] = useState(false);
  const paused = signedIn && !hasSynced;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const [timePrompt, setTimePrompt] = useState<{
    issue: LocalTimeError;
    snapshot: typeof snapshot;
    choose: (choice: TimeChoice) => void;
  } | null>(null);
  useEffect(() => {
    if (hasSynced) setOpened(true);
  }, [hasSynced]);
  const [uiLanguage, setUiLanguage] = useState<TripLanguage>("en");
  const tripLanguage = effectiveTripLanguage(uiLanguage, snapshot.tripLanguage);
  const [view, setView] = useState<ViewMode>("split");
  const { sheetHeight, resizeSheet } = useSheetResize(setView);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [identityChoice, setIdentityChoice] = useState<string | null | undefined>(undefined);
  const [focusedExpenseId, setFocusedExpenseId] = useState<string | null>(null);
  const [editorDay, setEditorDay] = useState<string | null>(null);
  const [editorBoundary, setEditorBoundary] = useState<"start" | "end" | null>(null);
  const [mapPlaceId, setMapPlaceId] = useState<string | null>(null);
  const [mapDayFocus, setMapDayFocus] = useState<{ dayId: string; serial: number } | null>(null);
  const [creation, setCreation] = useState<{
    dayId: string;
    anchor: "day" | "top";
    optionId?: string;
    type: "place" | "reservation" | "lodging";
    token: number;
    startTime: string;
    checkInDate: string;
    checkOutDate: string;
  } | null>(null);
  const [addMenuDay, setAddMenuDay] = useState<string | null>(null);
  const creationEpoch = useRef(0);
  const cancelCreation = useCallback(() => {
    creationEpoch.current += 1;
    setCreation(null);
  }, []);
  const closeEditor = () => {
    setMapPlaceId(null);
    setSelectedId(null);
    setEditorDay(null);
    setEditorBoundary(null);
  };
  const {
    plannerContent,
    activeDay,
    setActiveDay,
    navigationDay,
    setNavigationDay,
    calendarFocusRequest,
    currentDay,
    mapDestinationDay,
    itineraryRef,
    inboxRef,
    dayHeights,
    visibleDays,
    inboxOpen,
    setInboxOpen,
    inboxActive,
    changePlannerContent,
    selectCalendarDay,
    resetDayJump,
    trackVisibleDay,
    cancelDayJump,
    jumpToDay,
    jumpToInbox,
  } = usePlannerNavigation({
    snapshot,
    view,
    setView,
    closeEditor,
    cancelCreation,
  });
  const [itineraryDragging, setItineraryDragging] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tripmatesOpen, setTripmatesOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [deleteText, setDeleteText] = useState("");
  const plannerRef = useRef<HTMLElement>(null);
  const [titleDraft, setTitleDraft] = useState<string | null>(null);
  const titleEdit = useRef({ initial: "", cancelled: false });
  const text = createTripText(uiLanguage);
  const title = useTripTitle(snapshot.title, snapshot.destination.placeId, tripLanguage);
  const onlineTripmates = [...new Set(collaborators.map((person) => person.tripmateId))].flatMap(
    (id) => {
      const friend = snapshot.friends[id];
      return friend && !friend.archived ? [friend] : [];
    },
  );
  const selectedFriendId =
    identityChoice && identityChoice !== guestIdentity ? identityChoice : null;
  const identityLoaded = identityChoice !== undefined;
  const selectedTripmate = selectedFriendId ? snapshot.friends[selectedFriendId] : null;
  const tripmateId = selectedTripmate?.id;
  const tripmateName = selectedTripmate?.name;
  const tripmateColor = selectedTripmate?.color;
  const tripmateArchived = selectedTripmate?.archived;
  const needsIdentity =
    (hasSynced || opened) &&
    identityLoaded &&
    identityChoice !== guestIdentity &&
    (!selectedTripmate || selectedTripmate.archived);
  const [deleteBodyBeforeTitle, deleteBodyAfterTitle] = text("deleteTripBody", {
    title: emphasizedTitleToken,
  }).split(emphasizedTitleToken);

  useEffect(() => {
    if (needsIdentity) setTripmatesOpen(false);
  }, [needsIdentity]);

  useEffect(() => {
    setUiLanguage(preferredUiLanguage());
  }, []);

  const selectTripmate = useCallback(
    (id: string | null) => {
      const choice = id ?? guestIdentity;
      setIdentityChoice(choice);
      localStorage.setItem(`pacenotes-tripmate:${tripId}`, choice);
    },
    [tripId],
  );

  useEffect(() => {
    setIdentityChoice(localStorage.getItem(`pacenotes-tripmate:${tripId}`));
  }, [tripId]);

  useEffect(() => {
    if (!hasSynced || !identityLoaded) return;
    if (selectedFriendId && (!tripmateId || tripmateArchived)) {
      setPresenceIdentity(null);
      localStorage.removeItem(`pacenotes-tripmate:${tripId}`);
      setIdentityChoice(null);
      return;
    }
    setPresenceIdentity(
      tripmateId && tripmateName && tripmateColor
        ? { tripmateId, name: tripmateName, color: tripmateColor }
        : null,
    );
  }, [
    hasSynced,
    identityLoaded,
    selectedFriendId,
    tripmateId,
    tripmateName,
    tripmateColor,
    tripmateArchived,
    tripId,
    setPresenceIdentity,
  ]);

  useEffect(() => {
    window.document.title = `${title} - PaceNotes`;
  }, [title]);

  useEffect(() => {
    const loadedLanguage = googleLibraryLanguage();
    if (loadedLanguage && loadedLanguage !== tripLanguage && syncState === "synced") {
      location.reload();
    }
  }, [syncState, tripLanguage]);

  useEffect(() => {
    if (!snapshot.id) return;
    const recent = readRecentTrips().filter((trip) => trip.id !== snapshot.id);
    recent.unshift({
      id: snapshot.id,
      title: snapshot.title,
      destinationPlaceId: snapshot.destination.placeId,
      href: location.href,
      openedAt: new Date().toISOString(),
    });
    localStorage.setItem("pacenotes-recent-trips", JSON.stringify(recent.slice(0, 12)));
  }, [snapshot.id, snapshot.title, snapshot.destination.placeId]);

  useEffect(() => {
    if (paused) return;
    const handleKey = (event: KeyboardEvent) => {
      if (
        (!event.ctrlKey && !event.metaKey) ||
        event.altKey ||
        event.isComposing ||
        event.defaultPrevented
      )
        return;
      if (
        event
          .composedPath()
          .some(
            (target) =>
              target instanceof HTMLElement &&
              (target.isContentEditable ||
                target.matches(
                  "input, textarea, select, [role=textbox], [role=combobox], gmp-place-autocomplete",
                )),
          )
      )
        return;
      const key = event.key.toLowerCase();
      const isUndo = key === "z" && !event.shiftKey;
      const isRedo = key === "y" || (key === "z" && event.shiftKey);
      if (!isUndo && !isRedo) return;
      event.preventDefault();
      if (isUndo && canUndo) undo();
      if (isRedo && canRedo) redo();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [undo, redo, canUndo, canRedo, paused]);

  useEffect(() => {
    if (!creation || timePrompt || paused) return;
    const dismissOutside = (event: PointerEvent) => {
      const keepsSearchOpen = event
        .composedPath()
        .some(
          (target) =>
            target instanceof Element &&
            (target.matches("gmp-place-autocomplete") ||
              target.closest(".place-search, [data-place-trigger], .pac-container")),
        );
      if (!keepsSearchOpen) cancelCreation();
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (
        event.target instanceof Element &&
        event.target.closest('[role="combobox"][aria-expanded="true"]')
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      cancelCreation();
    };
    window.addEventListener("pointerdown", dismissOutside);
    window.addEventListener("keydown", dismissOnEscape, true);
    return () => {
      window.removeEventListener("pointerdown", dismissOutside);
      window.removeEventListener("keydown", dismissOnEscape, true);
    };
  }, [creation, cancelCreation, paused, timePrompt]);

  const orderedItems = useMemo(() => itemsInOrder(snapshot), [snapshot]);
  const allItems = useMemo(
    () => (canonicalSnapshot === snapshot ? orderedItems : itemsInOrder(canonicalSnapshot)),
    [canonicalSnapshot, snapshot, orderedItems],
  );
  const ledger = useMemo(() => {
    if (!choices.length) return snapshot;
    const items = { ...canonicalSnapshot.items, ...snapshot.items };
    for (const choice of choices)
      for (const option of choice.options)
        for (const p of option.placements) {
          const item = items[p.itemId];
          if (item && !item.dayId) items[p.itemId] = placedItem(item, p);
        }
    return { ...canonicalSnapshot, items };
  }, [choices, canonicalSnapshot, snapshot]);
  const options = useMemo(
    () =>
      new Map(
        choices.flatMap((choice) => choice.options.map((option) => [option.id, option] as const)),
      ),
    [choices],
  );
  const optionNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const [id, optionId] of owners) {
      const option = options.get(optionId);
      if (option) names.set(id, option.name);
    }
    return names;
  }, [owners, options]);
  const selectedOwner = selectedId ? owners.get(selectedId) : undefined;
  const selectedOption = selectedOwner ? options.get(selectedOwner) : undefined;
  const selected = selectedId ? (snapshot.items[selectedId] ?? null) : null;
  const editorLodgingDate =
    selected?.type === "lodging" && editorDay && editorBoundary
      ? editorBoundary === "start"
        ? editorDay
        : (snapshot.days[snapshot.days.findIndex((day) => day.id === editorDay) + 1]?.date ?? null)
      : null;
  const activeRouteDay = (selectedId ? editorDay : null) ?? activeDay;
  const mapPlacement = useMemo(() => {
    if (!mapPlaceId) return null;
    const item = orderedItems.find(
      (candidate) =>
        candidate.type === "place" &&
        candidate.dayId !== null &&
        candidate.place?.placeId === mapPlaceId,
    );
    if (!item?.dayId) return null;
    const dayIndex = snapshot.days.findIndex((day) => day.id === item.dayId);
    return dayIndex < 0 ? null : { itemId: item.id, dayNumber: dayIndex + 1 };
  }, [mapPlaceId, orderedItems, snapshot.days]);
  const dayPlans = useMemo(
    () => buildDayPlans(orderedItems, snapshot.days, snapshot.calendarStartHour),
    [orderedItems, snapshot.days, snapshot.calendarStartHour],
  );
  const activePlan = dayPlans.find((plan) => plan.day.id === activeRouteDay);
  const dayItems = activePlan?.items ?? emptyItems;
  const inboxItems = useMemo(() => {
    const days = new Set(snapshot.days.map((day) => day.id));
    return orderedItems.filter((item) => item.dayId === null || !days.has(item.dayId));
  }, [orderedItems, snapshot.days]);
  const editingPlaceId = selected?.place?.placeId;
  const placeIds = useMemo(
    () => [
      snapshot.destination.placeId,
      ...allItems.flatMap(placeReferences),
      ...(selected ? placeReferences(selected) : []),
    ],
    [allItems, selected, snapshot.destination.placeId],
  );
  const { places: placeViews, error: placeViewError } = useGooglePlaceViews(placeIds, tripLanguage);
  useTripCurrency(document, snapshot, placeViews, paused);
  const { stops, routeData, routeLegs, transports } = usePlannerRoutes(
    dayPlans,
    inboxItems,
    orderedItems,
    placeViews,
    snapshot,
    tripLanguage,
  );
  const legs = routeLegs.get(activeRouteDay ?? "") ?? emptyLegs;
  const itemWarnings = useMemo(
    () =>
      buildScheduleWarnings(
        dayItems,
        legs,
        activeRouteDay ?? snapshot.startDate,
        snapshot.timeZone,
        uiLanguage,
        snapshot.calendarStartHour,
      ),
    [
      activeRouteDay,
      dayItems,
      legs,
      snapshot.startDate,
      snapshot.timeZone,
      uiLanguage,
      snapshot.calendarStartHour,
    ],
  );
  const editingPlace = editingPlaceId ? placeViews.get(editingPlaceId) : undefined;
  const focusDayRoute = (dayId: string) => {
    setMapPlaceId(null);
    setView((current) => (current === "list" ? "split" : current));
    setMapDayFocus((request) => ({
      dayId,
      serial: (request?.serial ?? 0) + 1,
    }));
  };

  if (!snapshot.id || (paused && !opened)) {
    return (
      <UiLanguageProvider language={uiLanguage}>
        <TripLanguageProvider language={tripLanguage}>
          <main className="planner-loading">
            <span className="spinner" aria-hidden="true" />
            <strong>{text("loadingTrip")}</strong>
            <span>
              {syncState === "offline" ? text("syncUnavailable") : text("connectingPlan")}
            </span>
          </main>
        </TripLanguageProvider>
      </UiLanguageProvider>
    );
  }

  const selectItem = (
    id: string,
    dayId?: string | null,
    boundary: "start" | "end" | null = null,
  ) => {
    const targetDay = dayId === undefined ? (snapshot.items[id]?.dayId ?? null) : dayId;
    if (selectedId === id && editorDay === targetDay && editorBoundary === boundary) {
      closeEditor();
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
  const readDisplayed = () => projectTrip(readTripDocument(document), displayed);
  const dismissItem = () => {
    closeEditor();
    cancelCreation();
  };
  const openAlternative = (next: AlternativePanel) => {
    dismissItem();
    setPanel(next);
  };
  const changeRoute: AlternativeActions["show"] = (next) => {
    dismissItem();
    show(next);
  };
  const changeAlternative: NonNullable<AlternativeActions["change"]> = (change) => {
    if (pausedRef.current) return false;
    try {
      if (change.kind === "select") {
        selectShared(selectTripRoute(document, change.optionIds));
        return true;
      }
      applyAlternativeChange(document, change);
      if (change.kind === "removeOption" || change.kind === "collapse")
        local(readTripDocument(document).choices ?? noChoices);
      return true;
    } catch (error) {
      if (error instanceof LocalTimeError && change.kind === "assign") {
        setTimePrompt({
          issue: error,
          snapshot,
          choose: (timeChoice) => changeAlternative({ ...change, timeChoice }),
        });
        return error.offsets ? undefined : false;
      }
      if (!(error instanceof RangeError)) throw error;
      setAlternativeError(
        change.kind === "assign" && change.newId && canonicalSnapshot.order.length >= 500
          ? "alternativeLimit"
          : "alternativeFailure",
      );
      return false;
    }
  };
  const deleteEverywhere = (item: TripItem) => {
    const names = choices.flatMap((choice) =>
      choice.options
        .filter((option) => option.placements.some((p) => p.itemId === item.id))
        .map((option) => `${choice.name}: ${option.name}`),
    );
    if (
      !confirm(
        names.length
          ? text("alternativeDeleteConfirm", { options: names.join(", ") })
          : text("deleteItem", { title: itemTitle(item, placeViews) }),
      )
    )
      return;
    removeTripItem(document, item.id);
    if (selectedId === item.id) closeEditor();
  };
  const removeItem = (item: TripItem) => {
    const optionId = owners.get(item.id);
    if (!optionId) return deleteEverywhere(item);
    changeAlternative({ kind: "remove", optionId, itemId: item.id });
    if (selectedId === item.id) closeEditor();
  };
  const renderEditor = () =>
    selected ? (
      <Suspense fallback={<ItemEditorSkeleton item={selected} />}>
        <ItemEditor
          key={`${selected.id}:${editorLodgingDate ?? ""}:${selectedOwner ?? ""}`}
          scope={
            choices.length ? (
              <div className={scopeStyles.scope}>
                <strong>
                  {selectedOption
                    ? text("alternativeSchedule", { option: selectedOption.name })
                    : text("alternativeAll")}
                </strong>
                {selectedOwner ? (
                  <>
                    {optionOwners(choices, selected.id).length > 1 ? (
                      <span>{text("alternativeShared")}</span>
                    ) : null}
                    <button
                      type="button"
                      className="ghost-button"
                      onClick={() => removeItem(selected)}
                    >
                      {text("alternativeRemove")}
                    </button>
                    <button
                      type="button"
                      className={`ghost-button ${scopeStyles.delete}`}
                      onClick={() => deleteEverywhere(selected)}
                    >
                      {text("alternativeDelete")}
                    </button>
                  </>
                ) : null}
              </div>
            ) : null
          }
          item={selected}
          days={snapshot.days}
          timeZone={snapshot.timeZone}
          paused={paused}
          lodgingDate={editorLodgingDate}
          places={placeViews}
          defaultTitle={
            selected.place ? editingPlace?.displayName || text("placeFallback") : selected.title
          }
          costControl={{
            document,
            snapshot: ledger,
            places: placeViews,
            itemId: selected.id,
            entryLabel: itemTitle(selected, placeViews),
            selectedFriendId,
          }}
          onSave={(patch) => {
            if (pausedRef.current) return;
            if (selectedOwner) {
              const latest = readTripDocument(document);
              if (
                !optionOwners(latest.choices ?? noChoices, selected.id).some(
                  (option) => option.id === selectedOwner,
                )
              )
                return;
            }
            try {
              updateTripItem(document, selected.id, patch, displayed);
            } catch (error) {
              if (!(error instanceof RangeError)) throw error;
              setAlternativeError(
                patch.type === "reservation" ? "alternativeReservationTime" : "alternativeFailure",
              );
              closeEditor();
              return;
            }
            if (Object.hasOwn(patch, "dayId")) {
              const dayId = readDisplayed().items[selected.id]?.dayId ?? null;
              setEditorDay(dayId);
              if (dayId) setActiveDay(dayId);
            }
          }}
          onActivate={() => {
            if (editorDay) setActiveDay(editorDay);
          }}
          onClose={closeEditor}
        />
      </Suspense>
    ) : null;
  const renderEditorAfter = (
    item: TripItem,
    dayId: string | null,
    boundary: "start" | "end" | null = null,
  ) =>
    plannerContent !== "calendar" &&
    selected?.id === item.id &&
    editorDay === dayId &&
    editorBoundary === boundary
      ? renderEditor()
      : null;

  const schedule = <T,>(item: TripItem, commit: (resolved: TripItem) => T): T | undefined => {
    if (pausedRef.current) return;
    const issue = itemTimeIssue(item, snapshot.timeZone);
    if (issue && (!issue.offsets || !item.timeChoice)) {
      setTimePrompt({
        issue,
        snapshot,
        choose: (timeChoice) => commit({ ...item, timeChoice }),
      });
      return;
    }
    return commit(item);
  };

  const applyVisibleOrder = (source: number, destination: number, visible: TripItem[]) => {
    const changedItems = reorder(visible, source, destination);
    const changed = changedItems.map((item) => item.id);
    const visibleIds = new Set(visible.map((item) => item.id));
    let cursor = 0;
    const next = snapshot.order.map((id) => (visibleIds.has(id) ? (changed[cursor++] ?? id) : id));
    const moved = changedItems[destination];
    if (!moved?.startTime || !moved.dayId) {
      setTripOrder(document, next, displayed);
      return;
    }
    const startTime = timeForPosition(changedItems, destination, snapshot.calendarStartHour);
    if (startTime === moved.startTime) {
      setTripOrder(document, next, displayed);
      return;
    }
    schedule({ ...moved, startTime, timeChoice: null }, (resolved) => {
      scheduleTripItem(document, moved.id, startTime, next, resolved.timeChoice, displayed);
    });
  };
  const applyDayDrop = ({
    itemId,
    sourceId,
    sourceIndex,
    destinationId,
    destinationIndex,
  }: ItineraryDrop) => {
    const source = dayPlans.find((plan) => `day:${plan.day.id}` === sourceId);
    const destination = dayPlans.find((plan) => `day:${plan.day.id}` === destinationId);
    const sourceItems = source ? source.items : sourceId === "inbox" ? inboxItems : null;
    const destinationItems = destination
      ? destination.items
      : destinationId === "inbox"
        ? inboxItems
        : null;
    if (!sourceItems || !destinationItems) return;
    if (sourceId === destinationId) {
      applyVisibleOrder(sourceIndex, destinationIndex, sourceItems);
      return;
    }
    const moved = sourceItems[sourceIndex];
    if (!moved || moved.id !== itemId) return;
    if (!destination && owners.has(moved.id)) {
      removeItem(moved);
      return;
    }
    if (moved.type === "reservation" && !destination) return;
    const withMoved = destinationItems.toSpliced(destinationIndex, 0, moved);
    const next = snapshot.order.filter((id) => id !== moved.id);
    const before = destinationItems[destinationIndex]?.id;
    const after = destinationItems.at(-1)?.id;
    const insertion = before ? next.indexOf(before) : after ? next.indexOf(after) + 1 : next.length;
    next.splice(insertion, 0, moved.id);
    const destinationDay = destination?.day.id ?? null;
    const previousItem =
      withMoved
        .slice(0, destinationIndex)
        .toReversed()
        .find((candidate) => candidate.place) ??
      destination?.start.toReversed().find((candidate) => candidate.place);
    const previousPlace = previousItem?.place
      ? placeViews.get(previousItem.place.placeId)
      : undefined;
    const movedPlace = moved.place ? placeViews.get(moved.place.placeId) : undefined;
    const placedTravelMode =
      moved.type === "place" && sourceId === "inbox" && destinationDay && movedPlace
        ? defaultTravelModeForPlacement(previousPlace, movedPlace, snapshot.defaultTravelMode)
        : undefined;
    const startTime =
      destinationDay && moved.startTime
        ? moved.type === "reservation" && !moved.dayId
          ? moved.startTime
          : timeForPosition(withMoved, destinationIndex, snapshot.calendarStartHour)
        : null;
    schedule({ ...moved, dayId: destinationDay, startTime, timeChoice: null }, (resolved) => {
      moveTripItem(
        document,
        moved.id,
        destinationDay,
        startTime,
        next,
        placedTravelMode,
        resolved.timeChoice,
        displayed,
      );
    });
  };
  const changeCalendarItems = (changes: readonly CalendarChange[]) => {
    let working = snapshot;
    const mutations: CalendarItemChange[] = [];
    // A group gesture writes once, only after every new local time is valid.
    const prepareNext = (): { clamped: boolean } => {
      const change = changes[mutations.length];
      if (!change) {
        const result = applyCalendarItemChanges(document, mutations, working.order, displayed);
        const first = changes[0];
        if (first) selectCalendarDay(first.dayId);
        return result;
      }
      const { dayId, startTime, durationMinutes, item } = change;
      const moved = dayId !== item.dayId || startTime !== item.startTime;
      const timeChoice = moved ? null : (item.timeChoice ?? null);
      return (
        schedule({ ...item, dayId, startTime, durationMinutes, timeChoice }, (resolved) => {
          if (moved) {
            if (working === snapshot) working = { ...snapshot, items: { ...snapshot.items } };
            working.items[item.id] = resolved;
            working.order = calendarOrder(working, resolved, change.orderBeforeId);
          }
          mutations.push({
            id: item.id,
            patch: { dayId, startTime, durationMinutes, timeChoice: resolved.timeChoice ?? null },
            ...(change.extendThrough ? { extendThrough: change.extendThrough } : {}),
          });
          return prepareNext();
        }) ?? { clamped: false }
      );
    };
    return prepareNext();
  };
  const changeCalendarItem = (change: CalendarChange) => changeCalendarItems([change]);
  const makeCalendarItemFlexible = (item: TripItem) => {
    applyCalendarItemChange(
      document,
      {
        id: item.id,
        patch: { startTime: null, durationMinutes: 0, timeChoice: null },
      },
      displayed,
    );
  };
  const duplicateCalendarItem = (item: TripItem) => {
    const latest = readDisplayed();
    const source = latest.items[item.id];
    if (!source) return;
    const sourceIndex = latest.order.indexOf(source.id);
    schedule({ ...source, id: crypto.randomUUID() }, (resolved) => {
      addTripItem(
        document,
        resolved,
        sourceIndex < 0 ? undefined : sourceIndex + 1,
        displayed,
        owners.get(item.id),
      );
    });
  };
  const moveCalendarNote = (noteId: string, dayId: string, afterItemId: string | null) => {
    const note = snapshot.items[noteId];
    if (note?.type !== "note") return;
    const next = snapshot.order.filter((id) => id !== noteId);
    const firstDayIndex = next.findIndex((id) => snapshot.items[id]?.dayId === dayId);
    const insertion = afterItemId
      ? next.indexOf(afterItemId) + 1
      : firstDayIndex >= 0
        ? firstDayIndex
        : next.length;
    next.splice(insertion, 0, noteId);
    applyCalendarItemChange(
      document,
      {
        id: noteId,
        patch: { dayId, startTime: null, durationMinutes: 0 },
        order: next,
      },
      displayed,
    );
    selectCalendarDay(dayId);
  };
  const changeCalendarLodging = (item: TripItem, lodging: Lodging) => {
    const dayId = lodging.startDate;
    return (
      schedule({ ...item, dayId, lodging, startTime: null, timeChoice: null }, (resolved) => {
        const result = applyCalendarItemChange(
          document,
          {
            id: item.id,
            patch: { dayId, startTime: null, lodging, timeChoice: resolved.timeChoice ?? null },
            extendThrough: lodging.endDate,
          },
          displayed,
        );
        selectCalendarDay(dayId);
        return result;
      }) ?? { clamped: false }
    );
  };

  const moveVisible = (id: string, delta: -1 | 1, visible: TripItem[]) => {
    const source = visible.findIndex((item) => item.id === id);
    const destination = source + delta;
    if (destination < 0 || destination >= visible.length) return;
    applyVisibleOrder(source, destination, visible);
  };
  const calendarItemsFor = (item: TripItem) =>
    dayPlans.find((plan) => plan.day.id === item.dayId)?.items ?? [];
  const canMoveCalendarItem = (item: TripItem, delta: -1 | 1) => {
    const items = calendarItemsFor(item);
    const source = items.findIndex((candidate) => candidate.id === item.id);
    const destination = source + delta;
    return source >= 0 && destination >= 0 && destination < items.length;
  };
  const moveCalendarItem = (item: TripItem, delta: -1 | 1) =>
    moveVisible(item.id, delta, calendarItemsFor(item));
  const beginPlace = (
    type: "place" | "reservation" | "lodging",
    dayId: string,
    startTime = "",
    toggle = true,
    anchor: "day" | "top" = "day",
    optionId?: string,
  ) => {
    closeEditor();
    setNavigationDay(null);
    setActiveDay(dayId);
    setAddMenuDay(null);
    const token = creationEpoch.current + 1;
    creationEpoch.current = token;
    setCreation(
      toggle &&
        type === "place" &&
        creation?.dayId === dayId &&
        creation.type === type &&
        creation.anchor === anchor
        ? null
        : {
            dayId,
            type,
            token,
            anchor,
            startTime,
            ...(optionId ? { optionId } : {}),
            checkInDate: dayId,
            checkOutDate: addDateDays(dayId, 1),
          },
    );
  };
  const addTypedItem = (
    type: "note" | "transport",
    dayId: string,
    startTime = "",
    optionId?: string,
  ) => {
    const item = itemForCreate(type, dayId, {
      travelMode: snapshot.defaultTravelMode,
      ...(startTime ? { startTime } : {}),
    });
    schedule(item, (resolved) => {
      addTripItem(document, resolved, undefined, displayed, optionId);
      closeEditor();
      setNavigationDay(null);
      setActiveDay(dayId);
      setAddMenuDay(null);
      cancelCreation();
    });
  };
  const searchPlaces = () => {
    const dayId = currentDay ?? snapshot.days[0]?.id;
    if (!dayId) return;
    beginPlace("place", dayId, "", true, "top");
  };
  const addDayItem = (type: DayAddItemType, dayId: string) => {
    if (type === "note" || type === "transport") {
      addTypedItem(type, dayId);
      return;
    }
    beginPlace(type, dayId);
  };
  const addCalendarItem = (
    type: "place" | "reservation" | "lodging" | "transport",
    dayId: string,
    startTime: string | null,
  ) => {
    if (type === "transport") {
      addTypedItem(type, dayId, startTime ?? "");
      return;
    }
    beginPlace(type, dayId, startTime ?? "", false);
  };
  const actions: AlternativeActions = {
    choices,
    displayed,
    show: changeRoute,
    open: openAlternative,
    change: changeAlternative,
    add: (optionId, dayId, type) => {
      setPanel(null);
      if (type === "note" || type === "transport") addTypedItem(type, dayId, "", optionId);
      else beginPlace(type, dayId, "", false, "day", optionId);
    },
  };
  const renderSelectors = (group: TripChoice[] | undefined, dayId: string, compact = false) =>
    group?.map((choice) => (
      <ChoiceSelector
        key={choice.id}
        actions={actions}
        choice={choice}
        dayId={dayId}
        compact={compact}
      />
    ));
  const calendarSelectors = new Map<string, React.ReactNode>();
  if (plannerContent === "calendar" && choices.length) {
    const byDay = new Map<string, TripChoice[]>();
    for (const choice of activeChoices(choices, displayed)) {
      for (const day of choiceDays(choices, choice.id)) {
        const group = byDay.get(day);
        if (group) group.push(choice);
        else byDay.set(day, [choice]);
      }
    }
    for (const [day, group] of byDay) calendarSelectors.set(day, renderSelectors(group, day, true));
  }
  const addPlace = async (place: GooglePlaceSelection) => {
    if (!creation) return;
    const target = creation;
    const finishCreation = () => {
      if (creationEpoch.current !== target.token) return;
      creationEpoch.current += 1;
      setCreation((current) => (current?.token === target.token ? null : current));
    };
    const creationType = target.type;
    const placementDay = creationType === "lodging" ? target.checkInDate : target.dayId;
    const placementPlan = dayPlans.find((plan) => plan.day.id === placementDay);
    const placementItems = placementPlan?.items ?? emptyItems;
    const item = itemForCreate(creationType, placementDay, {
      place: place.reference,
      travelMode: snapshot.defaultTravelMode,
      ...(creationType === "reservation"
        ? {
            startTime: target.startTime,
            reservation: { provider: "", confirmation: "" },
          }
        : creationType === "place" && target.startTime
          ? { startTime: target.startTime }
          : {}),
      ...(creationType === "lodging"
        ? {
            durationMinutes: 0,
            lodging: lodgingForDates(target.checkInDate, target.checkOutDate),
          }
        : {}),
    });
    if (creationType !== "place") {
      schedule(item, (resolved) => {
        addTripItem(document, resolved, undefined, displayed, target.optionId);
        finishCreation();
        if (resolved.lodging && readDisplayed().items[resolved.id]?.dayId === null) {
          jumpToInbox();
        }
      });
      return;
    }
    const candidateStop = {
      id: item.id,
      latitude: place.location.latitude,
      longitude: place.location.longitude,
      travelMode: item.travelMode,
    };
    const previousBoundaryEntry = placementPlan?.start
      .toReversed()
      .find((entry) => entry.place && placeViews.has(entry.place.placeId));
    const nextBoundaryEntry = placementPlan?.end.find(
      (entry) => entry.place && placeViews.has(entry.place.placeId),
    );
    const placementMapItems = [
      ...(placementPlan?.start.map((entry) => ({ item: entry, key: `${entry.id}:start` })) ?? []),
      ...placementItems.map((entry) => ({ item: entry, key: entry.id })),
      ...(placementPlan?.end.map((entry) => ({ item: entry, key: `${entry.id}:end` })) ?? []),
    ];
    const placementStops = buildRouteStops(
      placementMapItems,
      placeViews,
      snapshot.days,
      placementDay,
      tripLanguage,
      snapshot.timeZone,
    );
    if (creationEpoch.current !== target.token) return;
    const placementRoutes = await readGooglePlacementTravelTimes(
      placementStops,
      candidateStop,
      tripLanguage,
    );
    if (creationEpoch.current !== target.token) return;
    const latestSnapshot = readDisplayed();
    if (
      !latestSnapshot.days.some((day) => day.id === placementDay) ||
      (target.optionId &&
        !latestSnapshot.choices?.some((c) => c.options.some((o) => o.id === target.optionId)))
    ) {
      finishCreation();
      return;
    }
    const currentLegs = routeLegs.get(placementDay) ?? emptyLegs;
    const currentRoutes = currentLegs.flatMap((leg) =>
      leg.durationMinutes === null
        ? []
        : [
            {
              fromId: leg.fromId,
              toId: leg.toId,
              mode: leg.mode,
              minutes: leg.durationMinutes,
            },
          ],
    );
    const visibleIndex = findBestPlaceInsertion({
      items: placementItems,
      ...(previousBoundaryEntry
        ? {
            previousBoundary: { ...previousBoundaryEntry, id: `${previousBoundaryEntry.id}:start` },
          }
        : {}),
      ...(nextBoundaryEntry
        ? { nextBoundary: { ...nextBoundaryEntry, id: `${nextBoundaryEntry.id}:end` } }
        : {}),
      item,
      travelTimes: [...currentRoutes, ...placementRoutes],
      date: placementDay,
      timeZone: snapshot.timeZone,
    });
    const previousItem =
      placementItems
        .slice(0, visibleIndex)
        .toReversed()
        .find((candidate) => candidate.place) ?? previousBoundaryEntry;
    const previousPlace = previousItem?.place
      ? placeViews.get(previousItem.place.placeId)
      : undefined;
    const nextItem =
      placementItems.slice(visibleIndex).find((candidate) => candidate.place) ?? nextBoundaryEntry;
    const nextPlace = nextItem?.place ? placeViews.get(nextItem.place.placeId) : undefined;
    const nextTravelMode =
      nextItem && nextPlace
        ? {
            id: nextItem.id,
            travelMode: defaultTravelModeForPlacement(
              place.location,
              nextPlace,
              latestSnapshot.defaultTravelMode,
            ),
          }
        : null;
    const placedItem = {
      ...item,
      travelMode: defaultTravelModeForPlacement(
        previousPlace,
        place.location,
        latestSnapshot.defaultTravelMode,
      ),
    };
    const beforeId = placementItems[visibleIndex]?.id;
    const latestOrder = latestSnapshot.order;
    const beforeIndex = beforeId ? latestOrder.indexOf(beforeId) : -1;
    const dayIds = new Set(placementItems.map((dayItem) => dayItem.id));
    const lastDayIndex = latestOrder.findLastIndex((id) => dayIds.has(id));
    const destinationIndex =
      beforeIndex >= 0 ? beforeIndex : lastDayIndex >= 0 ? lastDayIndex + 1 : latestOrder.length;
    schedule(placedItem, (resolved) => {
      const adjustedNext =
        target.optionId && nextTravelMode && owners.get(nextTravelMode.id) !== target.optionId
          ? null
          : nextTravelMode;
      addTripItemWithNextTravelMode(
        document,
        resolved,
        adjustedNext,
        destinationIndex,
        displayed,
        target.optionId,
      );
      finishCreation();
    });
  };
  const addMapPlace = async (placeId: string) => {
    let targetPlace: GooglePlaceView | null = null;
    try {
      targetPlace = await resolveGooglePlace(placeId, tripLanguage);
    } catch {
      // Adding the place still works when Google cannot resolve its coordinates.
    }
    const latestSnapshot = readDisplayed();
    const fallbackDay = latestSnapshot.days.some((day) => day.id === mapDestinationDay.current)
      ? mapDestinationDay.current
      : null;
    const dayIds = new Set(latestSnapshot.days.map((day) => day.id));
    const candidates = targetPlace
      ? latestSnapshot.order.flatMap((id) => {
          const item = latestSnapshot.items[id];
          if (!item?.place || !item.dayId || !dayIds.has(item.dayId)) return [];
          const place = placeViews.get(item.place.placeId);
          return place
            ? [
                {
                  dayId: item.dayId,
                  latitude: place.latitude,
                  longitude: place.longitude,
                },
              ]
            : [];
        })
      : [];
    const destinationDay = targetPlace
      ? (nearestPlaceDay(targetPlace, candidates) ?? fallbackDay)
      : fallbackDay;
    const latestOrderedItems = latestSnapshot.order.flatMap((id) => {
      const orderedItem = latestSnapshot.items[id];
      return orderedItem ? [orderedItem] : [];
    });
    const destinationPlan = destinationDay
      ? buildDayPlans(
          latestOrderedItems,
          latestSnapshot.days,
          latestSnapshot.calendarStartHour,
        ).find((plan) => plan.day.id === destinationDay)
      : undefined;
    const previousItem =
      destinationPlan?.items.toReversed().find((candidate) => candidate.place) ??
      destinationPlan?.start.toReversed().find((candidate) => candidate.place);
    const previousPlace = previousItem?.place
      ? placeViews.get(previousItem.place.placeId)
      : undefined;
    const nextItem = destinationPlan?.end.find((candidate) => candidate.place);
    const nextPlace = nextItem?.place ? placeViews.get(nextItem.place.placeId) : undefined;
    const nextTravelMode =
      targetPlace && nextItem && nextPlace
        ? {
            id: nextItem.id,
            travelMode: defaultTravelModeForPlacement(
              targetPlace,
              nextPlace,
              latestSnapshot.defaultTravelMode,
            ),
          }
        : null;
    const item = itemForCreate("place", destinationDay, {
      place: { placeId },
      travelMode: targetPlace
        ? defaultTravelModeForPlacement(
            previousPlace,
            targetPlace,
            latestSnapshot.defaultTravelMode,
          )
        : latestSnapshot.defaultTravelMode,
    });
    addTripItemWithNextTravelMode(document, item, nextTravelMode, undefined, displayed);
    if (destinationDay) jumpToDay(destinationDay);
    else jumpToInbox();
    setSelectedId(item.id);
    setEditorDay(destinationDay);
    setEditorBoundary(null);
    setMapPlaceId(placeId);
    setView("split");
  };
  const removeMapPlaceFromDay = (itemId: string) => {
    const optionId = owners.get(itemId);
    if (optionId) changeAlternative({ kind: "remove", itemId, optionId });
    else
      moveTripItem(document, itemId, null, null, snapshot.order, undefined, undefined, displayed);
    if (selectedId === itemId) closeEditor();
    else setMapPlaceId(null);
  };
  const renderCreationSearch = () => {
    if (!creation) return null;
    const target = creation;
    const scope = target.optionId ? options.get(target.optionId) : null;
    return (
      <>
        {scope ? (
          <strong className={scopeStyles.scope}>
            {text("alternativeDayOnly", { option: scope.name })}
          </strong>
        ) : null}
        <PlaceSearch
          title={
            target.type === "place"
              ? text("addPlace")
              : target.type === "reservation"
                ? text("addReservation")
                : text("addLodging")
          }
          bias={placeViews.get(snapshot.destination.placeId)}
          onAdd={addPlace}
          {...(target.type === "reservation"
            ? {
                schedule: {
                  type: "reservation" as const,
                  date: target.dayId,
                  startTime: target.startTime,
                  onStartTimeChange: (startTime: string) =>
                    setCreation((current) =>
                      current?.token === target.token ? { ...current, startTime } : current,
                    ),
                },
              }
            : target.type === "lodging"
              ? {
                  schedule: {
                    type: "lodging" as const,
                    checkInDate: target.checkInDate,
                    checkOutDate: target.checkOutDate,
                    onCheckInDateChange: (checkInDate: string) =>
                      setCreation((current) => {
                        if (current?.token !== target.token) return current;
                        const checkOutDate =
                          checkInDate && current.checkOutDate <= checkInDate
                            ? addDateDays(checkInDate, 1)
                            : current.checkOutDate;
                        return { ...current, checkInDate, checkOutDate };
                      }),
                    onCheckOutDateChange: (checkOutDate: string) =>
                      setCreation((current) =>
                        current?.token === target.token ? { ...current, checkOutDate } : current,
                      ),
                  },
                }
              : {})}
        />
      </>
    );
  };
  const share = async () => {
    const firstShare = localStorage.getItem(`pacenotes-shared-${tripId}`) !== "true";
    if (firstShare) {
      setShareOpen(true);
      return;
    }
    await copyOrShare(title);
  };
  const confirmShare = async () => {
    localStorage.setItem(`pacenotes-shared-${tripId}`, "true");
    setShareOpen(false);
    await copyOrShare(title);
  };
  const removeDay = (dayId: string, count: number) => {
    const first = dayId === snapshot.startDate;
    if (!first && dayId !== snapshot.endDate) return;
    const neighbor = first ? snapshot.days[1] : snapshot.days.at(-2);
    if (!neighbor) return;
    const impact = rangeImpact(
      canonicalSnapshot,
      first ? neighbor.id : snapshot.startDate,
      first ? snapshot.endDate : neighbor.id,
    );
    const message = text("deleteDayConfirm", { count: choices.length ? impact.inboxCount : count });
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
    closeEditor();
  };
  const addDayAtEdge = (edge: "before" | "after") => {
    const date = addTripDay(document, edge);
    if (!date) return;
    cancelCreation();
    setAddMenuDay(null);
    setNavigationDay(null);
    setActiveDay(date);
    closeEditor();
  };

  return (
    <UiLanguageProvider language={uiLanguage}>
      <TripLanguageProvider language={tripLanguage}>
        <main
          ref={plannerRef}
          data-map-scope
          className="planner"
          inert={paused}
          style={{ "--sheet-height": `${sheetHeight}dvh` } as React.CSSProperties}
        >
          <header className="planner-header">
            <div className="planner-header-title">
              <Brand compact />
              <TitleField
                label={text("tripTitle")}
                value={titleDraft ?? title}
                maxLength={200}
                onFocus={() => {
                  if (titleDraft !== null) return;
                  titleEdit.current = { initial: title, cancelled: false };
                  setTitleDraft(title);
                }}
                onChange={(event) => setTitleDraft(event.target.value)}
                onBlur={() => {
                  if (pausedRef.current) return;
                  if (
                    titleDraft !== null &&
                    !titleEdit.current.cancelled &&
                    titleDraft.trim() !== titleEdit.current.initial
                  ) {
                    setTripField(document, "title", titleDraft.trim());
                  }
                  setTitleDraft(null);
                }}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === "Enter" || event.key === "Escape") {
                    event.preventDefault();
                    titleEdit.current.cancelled = event.key === "Escape";
                    event.currentTarget.blur();
                  }
                }}
              />
            </div>
            <div className="planner-view-tools">
              <fieldset
                className="content-tabs"
                aria-label={`${text("itinerary")} / ${text("calendar")} / ${text("expenses")}`}
              >
                <legend>{text("plannerView")}</legend>
                <button
                  type="button"
                  aria-pressed={view !== "map" && plannerContent === "itinerary"}
                  onClick={() => changePlannerContent("itinerary")}
                >
                  <Icon icon={listIcon} />
                  {text("itinerary")}
                </button>
                <button
                  type="button"
                  aria-pressed={view !== "map" && plannerContent === "calendar"}
                  onClick={() => changePlannerContent("calendar")}
                >
                  <Icon icon={calendarIcon} />
                  {text("calendar")}
                </button>
                <button
                  type="button"
                  aria-pressed={view !== "map" && plannerContent === "expenses"}
                  onClick={() => changePlannerContent("expenses")}
                >
                  <Icon icon={coinsIcon} />
                  {text("expenses")}
                </button>
              </fieldset>
              <span className="planner-view-separator" aria-hidden="true" />
              <fieldset className="view-tabs">
                <legend>{text("plannerView")}</legend>
                <button
                  type="button"
                  aria-label={text("map")}
                  title={text("map")}
                  aria-pressed={view !== "list"}
                  disabled={view === "map"}
                  onClick={() => setView((current) => (current === "split" ? "list" : "split"))}
                >
                  <Icon icon={mapIcon} />
                  <span className="map-view-label">{text("map")}</span>
                </button>
              </fieldset>
            </div>
            <div className="planner-header-actions">
              <span className={`sync-state state-${syncState}`}>
                <i aria-hidden="true" />
                <span className="sync-state-label">
                  {syncState === "synced"
                    ? text("connected")
                    : syncState === "connecting"
                      ? text("connecting")
                      : text("offline")}
                </span>
              </span>
              <div className="presence-stack">
                {identityChoice === guestIdentity ? (
                  <button
                    type="button"
                    className="guest-presence"
                    aria-label={text("tripmateGuest")}
                    title={text("tripmateGuest")}
                    aria-haspopup="dialog"
                    onClick={() => setJoinOpen(true)}
                  >
                    <Icon icon={userIcon} aria-hidden="true" />
                  </button>
                ) : null}
                {onlineTripmates.slice(0, 4).map((person) => (
                  <span
                    key={person.id}
                    style={{ "--person-color": person.color } as React.CSSProperties}
                    title={person.name}
                  >
                    {initials(person.name)}
                  </span>
                ))}
              </div>
              <span className="sr-only" role="status">
                {text("tripmatesOnline", { count: onlineTripmates.length })}
              </span>
              <PlannerHeaderActions
                moreLabel={text("moreActions")}
                actions={[
                  {
                    label: text("undo"),
                    icon: undoIcon,
                    shortcuts: "Control+Z Meta+Z",
                    disabled: !canUndo,
                    onClick: undo,
                  },
                  {
                    label: text("redo"),
                    icon: redoIcon,
                    shortcuts: "Control+Y Control+Shift+Z Meta+Shift+Z",
                    disabled: !canRedo,
                    onClick: redo,
                  },
                  {
                    label: text("alternatives"),
                    icon: branchIcon,
                    onClick: () => openAlternative({ kind: "list" }),
                  },
                  {
                    label: text("tripmates"),
                    icon: usersIcon,
                    disabled: !hasSynced || !identityLoaded || needsIdentity,
                    onClick: () => setTripmatesOpen(true),
                  },
                  {
                    label: text("tripSettings"),
                    icon: settingsIcon,
                    onClick: () => setSettingsOpen(true),
                  },
                  {
                    label: text("deleteTrip"),
                    icon: trashIcon,
                    danger: true,
                    onClick: () => setDeleteOpen(true),
                  },
                ]}
              />
              {signedIn ? (
                <WebAccountLinks access="signed-in" returnTo={`/trips/${tripId}`} />
              ) : null}
              <button type="button" className="secondary-button" onClick={share}>
                <Icon icon={shareIcon} />
                {text("share")}
              </button>
            </div>
          </header>

          <div className="planner-tabs">
            {changed && choices.length ? (
              <ChoiceNotice
                show={() => {
                  dismissItem();
                  showSelected();
                }}
              />
            ) : null}
            <nav className="date-tabs" aria-label={text("tripDates")}>
              {snapshot.days.map((day) => (
                <button
                  key={day.id}
                  type="button"
                  data-day-tab
                  className={!inboxActive && day.id === currentDay ? "active" : ""}
                  aria-current={!inboxActive && day.id === currentDay ? "date" : undefined}
                  onClick={() => jumpToDay(day.id)}
                >
                  <span>{weekday(day.date, uiLanguage)}</span>
                  <strong>{day.date.slice(-2)}</strong>
                </button>
              ))}
              <button
                type="button"
                className={`places-tab${inboxActive ? " active" : ""}`}
                aria-label={text("placesToVisit")}
                aria-controls="places-to-visit"
                title={text("placesToVisit")}
                aria-current={inboxActive ? "true" : undefined}
                onClick={jumpToInbox}
              >
                <Icon icon={mapPinIcon} />
              </button>
            </nav>
          </div>

          <div
            className={`planner-body view-${view}${mapPlaceId ? " has-map-details" : ""}${selected ? " has-item-editor" : ""}`}
          >
            <section
              id="planner-itinerary"
              className="planner-panel"
              aria-label={text("itinerary")}
              aria-busy={navigationDay !== null}
              onWheelCapture={cancelDayJump}
              onTouchMoveCapture={cancelDayJump}
              onKeyDownCapture={(event) => {
                if (
                  ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(
                    event.key,
                  )
                )
                  cancelDayJump();
              }}
            >
              <button
                type="button"
                className="mobile-sheet-handle"
                aria-label={text("hideItinerary")}
                aria-controls="planner-itinerary"
                aria-expanded="true"
                title={text("hideItinerary")}
                onPointerDown={resizeSheet}
                onClick={(event) => {
                  if (event.detail === 0) setView("map");
                }}
              >
                <span />
              </button>
              <Suspense
                fallback={
                  <div className="planner-loading">
                    <span className="spinner" />
                  </div>
                }
              >
                <div
                  ref={itineraryRef}
                  className="planner-scroll"
                  onScroll={trackVisibleDay}
                  onPointerDownCapture={(event) => {
                    if (event.target === event.currentTarget) cancelDayJump();
                  }}
                >
                  {plannerContent === "expenses" ? (
                    <Suspense
                      fallback={
                        <div className="planner-loading">
                          <span className="spinner" />
                        </div>
                      }
                    >
                      <ExpensesWorkspace
                        document={document}
                        snapshot={ledger}
                        places={placeViews}
                        selectedFriendId={selectedFriendId}
                        onOpenItem={(id) => {
                          changePlannerContent("itinerary");
                          const hidden = !snapshot.items[id] && optionOwners(choices, id)[0];
                          if (hidden) changeRoute(selectOption(choices, displayed, hidden.id));
                          const dayId = ledger.items[id]?.dayId;
                          if (dayId) jumpToDay(dayId, true);
                          else jumpToInbox();
                          selectItem(id, dayId ?? undefined);
                        }}
                        focusExpenseId={focusedExpenseId}
                        onFocusExpense={setFocusedExpenseId}
                      />
                    </Suspense>
                  ) : null}
                  {plannerContent === "calendar" ? (
                    <Suspense fallback={<span className="spinner" />}>
                      <Calendar
                        days={snapshot.days}
                        optionNames={optionNames}
                        daySelectors={calendarSelectors}
                        orderedItems={orderedItems}
                        legsByDay={routeLegs}
                        places={placeViews}
                        language={uiLanguage}
                        calendarStartHour={snapshot.calendarStartHour}
                        editor={renderEditor()}
                        creationPanel={creation?.anchor === "day" ? renderCreationSearch() : null}
                        focusRequest={calendarFocusRequest}
                        selectedId={selectedId}
                        onSelect={(item, dayId) =>
                          selectItem(
                            item.id,
                            dayId ?? item.dayId ?? undefined,
                            item.type === "lodging" && dayId ? "start" : null,
                          )
                        }
                        onClearSelection={closeEditor}
                        onChangeItems={changeCalendarItems}
                        onChangeItem={changeCalendarItem}
                        onMoveNote={moveCalendarNote}
                        canReorderItem={canMoveCalendarItem}
                        onReorderItem={moveCalendarItem}
                        onDuplicateItem={duplicateCalendarItem}
                        onMakeFlexible={makeCalendarItemFlexible}
                        onDeleteItem={removeItem}
                        onAddItem={addCalendarItem}
                        onChangeLodging={changeCalendarLodging}
                      />
                    </Suspense>
                  ) : null}
                  {plannerContent === "itinerary" ? (
                    <ItineraryDragArea
                      onDrop={applyDayDrop}
                      onDragStateChange={setItineraryDragging}
                    >
                      <div className="planner-days">
                        {dayPlans.map((plan, dayIndex) => {
                          const dateLabel = longDate(plan.day.date, uiLanguage);
                          const editing =
                            selected && selected.dayId !== null && editorDay === plan.day.id;
                          const rendered =
                            itineraryDragging ||
                            visibleDays.has(plan.day.id) ||
                            plan.day.id === currentDay ||
                            Boolean(editing);
                          const count = plan.items.length + plan.start.length + plan.end.length;
                          const selectors =
                            rendered && choices.length
                              ? selectorsForDay(
                                  [...plan.start, ...plan.items, ...plan.end],
                                  plan.day.id,
                                  choices,
                                  displayed,
                                  allItems,
                                )
                              : undefined;
                          const before = (item: TripItem) =>
                            renderSelectors(selectors?.get(item.id), plan.day.id);
                          const itemCount =
                            plan.items.length +
                            new Set([...plan.start, ...plan.end].map((item) => item.id)).size;
                          const dayOrder = rendered
                            ? [
                                ...plan.start.map((item) => `${item.id}:start`),
                                ...plan.items.map((item) => item.id),
                                ...plan.end.map((item) => `${item.id}:end`),
                              ]
                            : [];
                          const layout = `${count}:${editing ? selected.id : ""}:${
                            creation?.dayId === plan.day.id ? creation.type : ""
                          }`;
                          const measured = dayHeights.current.get(plan.day.id);
                          const height =
                            measured?.layout === layout
                              ? `${measured.height}px`
                              : `${4.5 + 4 * count + (count ? 0 : 2)}rem`;
                          const dayLegs = routeLegs.get(plan.day.id) ?? emptyLegs;
                          const ownedRouteIds = new Set([
                            ...plan.start.map((item) => `${item.id}:start`),
                            ...plan.items.map((item) => item.id),
                            ...plan.end.map((item) => `${item.id}:end`),
                          ]);
                          const firstItem = plan.items[0];
                          const firstEnd = plan.end[0];
                          const firstVisibleRouteId =
                            firstItem?.id ?? (firstEnd ? `${firstEnd.id}:end` : null);
                          const hasLeadingTransportLeg =
                            firstVisibleRouteId !== null &&
                            dayLegs.some(
                              (leg) =>
                                leg.toId === firstVisibleRouteId && !ownedRouteIds.has(leg.fromId),
                            );
                          const dayRoute = buildDayRouteExport(
                            routeData.exportStops.get(plan.day.id) ?? emptyStops,
                            dayLegs,
                          );
                          const warnings =
                            plan.day.id === activeRouteDay
                              ? itemWarnings
                              : rendered
                                ? buildScheduleWarnings(
                                    plan.items,
                                    dayLegs,
                                    plan.day.date,
                                    snapshot.timeZone,
                                    uiLanguage,
                                    snapshot.calendarStartHour,
                                  )
                                : noWarnings;
                          return (
                            <section
                              key={plan.day.id}
                              id={`day-${plan.day.id}`}
                              data-day-id={plan.day.id}
                              data-rendered={rendered}
                              data-layout={layout}
                              className="day-section"
                              style={{
                                minHeight: rendered ? undefined : height,
                              }}
                              aria-label={dateLabel}
                            >
                              <header className="day-heading">
                                <h2>
                                  <DayLabel date={plan.day.date} index={dayIndex}>
                                    {dateLabel}
                                  </DayLabel>
                                  {dayIndex < dayPlans.length - 1 && plan.end.length === 0 ? (
                                    <small className="missing-lodging">
                                      <Icon
                                        className="missing-lodging-icon"
                                        icon={triangleAlertIcon}
                                        aria-hidden="true"
                                      />
                                      {text("noLodging")}
                                    </small>
                                  ) : null}
                                </h2>
                                <div className="day-actions">
                                  <b>{itemCount}</b>
                                  <button
                                    type="button"
                                    className="icon-button day-map-focus"
                                    aria-label={text("showDayRouteOnMap", { date: dateLabel })}
                                    title={text("showDayRouteOnMap", { date: dateLabel })}
                                    disabled={
                                      (routeData.exportStops.get(plan.day.id)?.length ?? 0) === 0
                                    }
                                    onClick={() => focusDayRoute(plan.day.id)}
                                  >
                                    <Icon icon={eyeIcon} />
                                  </button>
                                  {dayRoute.url ? (
                                    <a
                                      className="icon-button day-route-export"
                                      href={dayRoute.url}
                                      target="_blank"
                                      rel="noreferrer"
                                      aria-label={text("openDayGoogleMaps")}
                                    >
                                      <Icon icon={routeIcon} />
                                    </a>
                                  ) : (
                                    <button
                                      type="button"
                                      className="icon-button day-route-export"
                                      aria-disabled="true"
                                      aria-label={dayRouteDisabledText(
                                        uiLanguage,
                                        dayRoute.reason ?? "routes-unavailable",
                                      )}
                                    >
                                      <Icon icon={routeIcon} />
                                    </button>
                                  )}
                                  {dayIndex === 0 ? (
                                    <button
                                      type="button"
                                      className="icon-button"
                                      aria-label={text("addDayBefore", { date: dateLabel })}
                                      disabled={snapshot.days.length >= 30}
                                      onClick={() => addDayAtEdge("before")}
                                    >
                                      <Icon icon={plusIcon} />
                                    </button>
                                  ) : null}
                                  {dayIndex === snapshot.days.length - 1 ? (
                                    <button
                                      type="button"
                                      className="icon-button"
                                      aria-label={text("addDayAfter", { date: dateLabel })}
                                      disabled={snapshot.days.length >= 30}
                                      onClick={() => addDayAtEdge("after")}
                                    >
                                      <Icon icon={plusIcon} />
                                    </button>
                                  ) : null}
                                  {dayIndex === 0 || dayIndex === snapshot.days.length - 1 ? (
                                    <button
                                      type="button"
                                      className="icon-button danger-icon"
                                      aria-label={text("deleteDay", { date: dateLabel })}
                                      disabled={snapshot.days.length <= 1}
                                      onClick={() => removeDay(plan.day.id, itemCount)}
                                    >
                                      <Icon icon={calendarDeleteIcon} />
                                    </button>
                                  ) : null}
                                  <DayAddControl
                                    dayLabel={dateLabel}
                                    menuOpen={addMenuDay === plan.day.id}
                                    onMenuOpenChange={(open) => {
                                      setAddMenuDay(open ? plan.day.id : null);
                                      if (open) cancelCreation();
                                    }}
                                    onPlace={() => beginPlace("place", plan.day.id)}
                                    onAdd={(type) => addDayItem(type, plan.day.id)}
                                    onAlternative={() =>
                                      openAlternative({ kind: "new", dayId: plan.day.id })
                                    }
                                  />
                                </div>
                              </header>
                              {creation?.anchor === "day" && creation.dayId === plan.day.id
                                ? renderCreationSearch()
                                : null}
                              {rendered ? (
                                <>
                                  {!count && renderSelectors(selectors?.get(""), plan.day.id)}
                                  <ItineraryList
                                    droppableId={`day:${plan.day.id}:start`}
                                    optionNames={optionNames}
                                    renderBefore={before}
                                    boundary="start"
                                    endpointMode={
                                      routeData.predecessorDayIds.has(plan.day.id)
                                        ? hasLeadingTransportLeg
                                          ? "transport"
                                          : "loose"
                                        : null
                                    }
                                    boundaryDate={plan.day.date}
                                    items={plan.start}
                                    order={dayOrder}
                                    places={placeViews}
                                    legs={dayLegs}
                                    distanceUnit={snapshot.distanceUnit}
                                    warnings={noWarnings}
                                    selectedId={selectedId}
                                    onSelect={(id) => selectItem(id, plan.day.id, "start")}
                                    renderAfter={(item) =>
                                      renderEditorAfter(item, plan.day.id, "start")
                                    }
                                    onDelete={removeItem}
                                    onTravelMode={(id, travelMode) =>
                                      updateTripItem(document, id, { travelMode }, displayed)
                                    }
                                  />
                                  <ItineraryList
                                    droppableId={`day:${plan.day.id}`}
                                    optionNames={optionNames}
                                    renderBefore={before}
                                    items={plan.items}
                                    order={dayOrder}
                                    places={placeViews}
                                    legs={dayLegs}
                                    warnings={warnings}
                                    distanceUnit={snapshot.distanceUnit}
                                    selectedId={selectedId}
                                    onSelect={(id) => selectItem(id, plan.day.id)}
                                    renderAfter={(item) => renderEditorAfter(item, plan.day.id)}
                                    onDelete={removeItem}
                                    onMove={(id, delta) => moveVisible(id, delta, plan.items)}
                                    empty={
                                      count === 0 ? (
                                        <div
                                          className="day-empty"
                                          role="img"
                                          aria-label={text("noItems")}
                                          title={text("noItems")}
                                        >
                                          <Icon icon={calendarIcon} aria-hidden="true" />
                                        </div>
                                      ) : (
                                        <div
                                          className={`day-drop-target${plan.end.length > 0 ? " day-drop-target-compact" : ""}`}
                                        />
                                      )
                                    }
                                    onTravelMode={(id, travelMode) =>
                                      updateTripItem(document, id, { travelMode }, displayed)
                                    }
                                  />
                                  <ItineraryList
                                    droppableId={`day:${plan.day.id}:end`}
                                    optionNames={optionNames}
                                    renderBefore={(item) =>
                                      plan.start.includes(item) ? null : before(item)
                                    }
                                    boundary="end"
                                    items={plan.end}
                                    boundaryDate={plan.day.date}
                                    places={placeViews}
                                    order={dayOrder}
                                    legs={dayLegs}
                                    distanceUnit={snapshot.distanceUnit}
                                    warnings={noWarnings}
                                    selectedId={selectedId}
                                    onSelect={(id) => selectItem(id, plan.day.id, "end")}
                                    renderAfter={(item) =>
                                      renderEditorAfter(item, plan.day.id, "end")
                                    }
                                    onDelete={removeItem}
                                    onTravelMode={(id, travelMode) =>
                                      updateTripItem(document, id, { travelMode }, displayed)
                                    }
                                  />
                                  {count > 0 && renderSelectors(selectors?.get(""), plan.day.id)}
                                </>
                              ) : null}
                            </section>
                          );
                        })}
                      </div>
                      <section id="places-to-visit" ref={inboxRef} className="inbox-section">
                        <button
                          type="button"
                          className="inbox-heading"
                          onClick={() => setInboxOpen((value) => !value)}
                          aria-expanded={inboxOpen}
                        >
                          <span>{text("placesToVisit")}</span>
                          <b>{inboxItems.length}</b>
                        </button>
                        {inboxOpen ? (
                          <ItineraryList
                            droppableId="inbox"
                            items={inboxItems}
                            places={placeViews}
                            legs={[]}
                            distanceUnit={snapshot.distanceUnit}
                            warnings={noWarnings}
                            selectedId={selectedId}
                            onSelect={(id) => selectItem(id, null)}
                            renderAfter={(item) => renderEditorAfter(item, null)}
                            onDelete={removeItem}
                            empty={<div className="day-drop-target" />}
                            onMove={(id, delta) => moveVisible(id, delta, inboxItems)}
                            onTravelMode={(id, travelMode) =>
                              updateTripItem(document, id, { travelMode }, displayed)
                            }
                          />
                        ) : null}
                      </section>
                    </ItineraryDragArea>
                  ) : null}
                </div>
              </Suspense>
            </section>
            <PanelResizer
              plannerRef={plannerRef}
              view={view}
              onToggle={() => setView((current) => (current === "map" ? "split" : "map"))}
            />
            <section className="map-panel" aria-label={text("map")}>
              <div className="map-search-tools">
                <button
                  type="button"
                  className="secondary-button planner-search-button"
                  data-place-trigger
                  aria-label={text("searchGooglePlaces")}
                  title={text("searchGooglePlaces")}
                  aria-expanded={creation?.type === "place" && creation.anchor === "top"}
                  onClick={searchPlaces}
                >
                  <Icon icon={searchIcon} />
                </button>
                {creation?.anchor === "top" ? (
                  <div className="map-global-search">{renderCreationSearch()}</div>
                ) : null}
              </div>
              {placeViewError ? <p className="map-error">{placeViewError}</p> : null}
              <Suspense
                fallback={
                  <div className="map-shell">
                    <span className="spinner" />
                  </div>
                }
              >
                <TripMap
                  tripId={tripId}
                  alternatives={{
                    items: allItems,
                    choices,
                    displayed,
                    days: snapshot.days,
                    calendarStartHour: snapshot.calendarStartHour,
                    timeZone: snapshot.timeZone,
                    places: placeViews,
                  }}
                  destination={placeViews.get(snapshot.destination.placeId)}
                  transports={transports}
                  stops={stops}
                  routes={routeLegs}
                  dayRouteStops={routeData.exportStops}
                  dayFocus={mapDayFocus}
                  selectedId={selectedId}
                  editingPlace={editingPlace}
                  selectedPlaceId={mapPlaceId}
                  editActions={{
                    placement: mapPlacement,
                    add: addMapPlace,
                    remove: removeMapPlaceFromDay,
                  }}
                  onSelectPlace={(placeId) => {
                    if (plannerContent === "expenses" && placeId) {
                      const item = orderedItems.find(
                        (candidate) =>
                          candidate.place?.placeId === placeId ||
                          candidate.transport?.from?.placeId === placeId ||
                          candidate.transport?.to?.placeId === placeId,
                      );
                      const linked =
                        item &&
                        Object.values(snapshot.expenses).find(
                          (expense) => expense.itemId === item.id,
                        );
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
                  }}
                />
              </Suspense>
            </section>
          </div>

          {panel ? (
            <Suspense fallback={null}>
              {panel.kind === "compare" ? (
                <AlternativeComparison
                  actions={actions}
                  choiceId={panel.choiceId}
                  items={allItems}
                  days={snapshot.days}
                  timeZone={snapshot.timeZone}
                  calendarStartHour={snapshot.calendarStartHour}
                  places={placeViews}
                  close={() => setPanel(null)}
                />
              ) : (
                <AlternativeManager
                  actions={actions}
                  panel={panel}
                  items={allItems}
                  days={snapshot.days}
                  places={placeViews}
                  close={() => setPanel(null)}
                />
              )}
            </Suspense>
          ) : null}
          {alternativeError ? (
            <Modal stacked title={text("alternatives")} onClose={() => setAlternativeError(null)}>
              <p role="alert">{text(alternativeError)}</p>
            </Modal>
          ) : null}
          {settingsOpen ? (
            <Suspense fallback={null}>
              <TripSettingsDialog
                snapshot={canonicalSnapshot}
                publicViewTripId={signedIn ? tripId : null}
                paused={paused}
                settings={{
                  startDate: snapshot.startDate,
                  endDate: snapshot.endDate,
                  timeZone: snapshot.timeZone,
                  uiLanguage,
                  tripLanguage: snapshot.tripLanguage,
                  distanceUnit: snapshot.distanceUnit,
                  defaultTravelMode: snapshot.defaultTravelMode,
                  calendarStartHour: snapshot.calendarStartHour,
                }}
                currency={snapshot.currency}
                onCurrencyChange={async (currency, settings) => {
                  validateTripSettings(document, settings);
                  const result = await rebaseTripCurrency({
                    data: {
                      tripId,
                      currency,
                      expected: financialFingerprint(canonicalSnapshot),
                      settings,
                    },
                  });
                  return result.changed;
                }}
                onClose={() => setSettingsOpen(false)}
                onSave={(settings, currencyChanged) => {
                  const { uiLanguage: nextUiLanguage, ...documentSettings } = settings;
                  if (!currencyChanged) setTripSettings(document, documentSettings);
                  localStorage.setItem(uiLanguageStorageKey, nextUiLanguage);
                  setUiLanguage(nextUiLanguage);
                  if (
                    !currentDay ||
                    currentDay < settings.startDate ||
                    currentDay > settings.endDate
                  ) {
                    setNavigationDay(null);
                    setActiveDay(settings.startDate);
                  }
                }}
              />
            </Suspense>
          ) : null}
          {tripmatesOpen && (hasSynced || opened) && identityLoaded && !needsIdentity ? (
            <Suspense fallback={null}>
              <TripmatesDialog
                document={document}
                snapshot={snapshot}
                selectedFriendId={selectedFriendId}
                onSelectFriend={(id) => {
                  selectTripmate(id);
                  if (!id) setTripmatesOpen(false);
                }}
                onClose={() => setTripmatesOpen(false)}
              />
            </Suspense>
          ) : null}
          {needsIdentity || (identityChoice === guestIdentity && joinOpen) ? (
            <TripmateJoinDialog
              friends={snapshot.friends}
              onSelect={(id) => {
                selectTripmate(id);
                setJoinOpen(false);
              }}
              onCreate={(name, color) => {
                const id = crypto.randomUUID();
                createTripmate(document, { id, name, color, archived: false });
                selectTripmate(id);
                setJoinOpen(false);
              }}
              onLater={() => {
                selectTripmate(null);
                setJoinOpen(false);
              }}
            />
          ) : null}
          {timePrompt ? (
            <Modal
              stacked={panel !== null}
              title={text("timeChoice")}
              onClose={() => setTimePrompt(null)}
            >
              <p role="alert">
                {timePrompt.snapshot !== snapshot
                  ? text("tripChanged")
                  : text(timePrompt.issue.offsets ? "repeatedTime" : "missingTime", {
                      date: timePrompt.issue.date,
                      time: timePrompt.issue.time,
                      zone: timePrompt.issue.timeZone,
                    })}
              </p>
              <div className={modalStyles.actions}>
                <button type="button" className="ghost-button" onClick={() => setTimePrompt(null)}>
                  {text("cancel")}
                </button>
                {timePrompt.snapshot === snapshot && timePrompt.issue.offsets
                  ? (["earlier", "later"] as const).map((choice, index) => (
                      <button
                        type="button"
                        key={choice}
                        className="secondary-button"
                        disabled={paused}
                        onClick={() => {
                          setTimePrompt(null);
                          timePrompt.choose(choice);
                        }}
                      >
                        {text(choice === "earlier" ? "earlierTime" : "laterTime", {
                          offset: timePrompt.issue.offsets?.[index] ?? "",
                        })}
                      </button>
                    ))
                  : null}
              </div>
            </Modal>
          ) : null}
          {shareOpen ? (
            <Modal
              title={text(signedIn ? "share" : "shareTitle")}
              onClose={() => setShareOpen(false)}
            >
              <p>{text(signedIn ? "webEditors" : "shareBody")}</p>
              <div className={modalStyles.actions}>
                <button type="button" className="ghost-button" onClick={() => setShareOpen(false)}>
                  {text("cancel")}
                </button>
                <button type="button" className="primary-button" onClick={confirmShare}>
                  {text("copyLink")}
                </button>
              </div>
            </Modal>
          ) : null}
          {deleteOpen ? (
            <Modal
              title={text("deleteTripTitle")}
              onClose={() => {
                setDeleteOpen(false);
                setDeleteText("");
              }}
            >
              <p>
                {deleteBodyBeforeTitle}
                <strong>{title}</strong>
                {deleteBodyAfterTitle}
              </p>
              <input
                value={deleteText}
                onChange={(event) => setDeleteText(event.target.value)}
                aria-label={text("tripTitleConfirmation")}
              />
              <div className={modalStyles.actions}>
                <button type="button" className="ghost-button" onClick={() => setDeleteOpen(false)}>
                  {text("cancel")}
                </button>
                <button
                  type="button"
                  className="danger-button"
                  disabled={deleteText !== title}
                  onClick={async () => {
                    await deleteTrip({ data: { id: tripId } });
                    await navigate({ to: "/" });
                  }}
                >
                  {text("deleteTrip")}
                </button>
              </div>
            </Modal>
          ) : null}
        </main>
        {paused ? (
          <Dialog.Root open disablePointerDismissal>
            <Dialog.Portal className={modalStyles.portal}>
              <Dialog.Backdrop
                className={modalStyles.backdrop}
                style={{ background: "var(--raised)" }}
              />
              <Dialog.Popup className={modalStyles.modal}>
                <Dialog.Title>{text("loadingTrip")}</Dialog.Title>
                <Dialog.Description role="status">
                  {syncState === "offline" ? text("syncUnavailable") : text("connectingPlan")}
                </Dialog.Description>
              </Dialog.Popup>
            </Dialog.Portal>
          </Dialog.Root>
        ) : null}
      </TripLanguageProvider>
    </UiLanguageProvider>
  );
}

async function copyOrShare(title: string): Promise<void> {
  if (navigator.share) {
    try {
      await navigator.share({ title, url: location.href });
      return;
    } catch (error) {
      if ((error as DOMException).name === "AbortError") return;
    }
  }
  await navigator.clipboard.writeText(location.href);
}

function readRecentTrips(): Array<{
  id: string;
  title: string;
  destinationPlaceId?: string;
  href: string;
  openedAt: string;
}> {
  try {
    return JSON.parse(localStorage.getItem("pacenotes-recent-trips") ?? "[]");
  } catch {
    return [];
  }
}

function dayRouteDisabledText(language: TripLanguage, reason: DayRouteExportReason): string {
  const text = createTripText(language);
  if (reason === "not-enough-places") return text("dayRouteFewPlaces");
  if (reason === "open-gap") return text("dayRouteGap");
  if (reason === "mixed-modes") return text("dayRouteMixedModes");
  return text("dayRouteUnavailable");
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}

function weekday(date: string, language: TripLanguage): string {
  return new Intl.DateTimeFormat(language, { weekday: "short", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

function longDate(date: string, language: TripLanguage): string {
  return new Intl.DateTimeFormat(language, {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}
