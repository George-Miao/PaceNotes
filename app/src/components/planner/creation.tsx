import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { AlternativeActions } from "~/components/alternatives/Controls";
import scopeStyles from "~/components/alternatives/EntryScope.module.css";
import { addTripItem, addTripItemWithNextTravelMode } from "~/features/collaboration/document";
import type { GooglePlaceSelection } from "~/features/google/google";
import type { RouteLeg } from "~/features/routing/route-legs";
import { itemForCreate, lodgingForDates, type TripItem } from "~/features/trip/model";
import {
  defaultTravelModeForPlacement,
  findBestPlaceInsertion,
} from "~/features/trip/place-placement";
import { addDateDays } from "~/features/trip/temporal";
import type { PlannerData } from "./usePlannerData";
import type { PlannerSchedule } from "./usePlannerSchedule";
import type { PlannerTrip } from "./usePlannerSession";
import type { PlannerNavigation } from "./usePlannerView";

const PlaceSearch = lazy(() =>
  import("~/components/places/Search").then(({ PlaceSearch }) => ({ default: PlaceSearch })),
);

const emptyItems: TripItem[] = [];
const emptyLegs: RouteLeg[] = [];

export function useCreationDraft(paused: boolean, timePrompt: PlannerSchedule["timePrompt"]) {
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

  useEffect(() => {
    if (!creation || timePrompt || paused) return;
    const dismissOutside = (event: PointerEvent) => {
      const keepsSearchOpen = event
        .composedPath()
        .some(
          (target) =>
            target instanceof Element &&
            (target.matches("gmp-place-autocomplete") ||
              target.closest(
                ".place-search, [data-place-trigger], .pac-container, [data-gohan-panel]",
              )),
        );
      if (!keepsSearchOpen && !document.querySelector("[data-gohan-picking]")) cancelCreation();
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector("[data-gohan-picking]")) return;
      if (
        event.target instanceof Element &&
        event.target.closest(
          '[role="combobox"][aria-expanded="true"], [role="listbox"], [data-gohan-panel]',
        )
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

  return { creation, setCreation, creationEpoch, cancelCreation, addMenuDay, setAddMenuDay };
}

export function plannerCreation(
  trip: PlannerTrip,
  data: PlannerData,
  draft: ReturnType<typeof useCreationDraft>,
  navigation: PlannerNavigation,
  closeEditor: () => void,
  schedule: PlannerSchedule["schedule"],
) {
  const { document, snapshot, readDisplayed, displayed, owners, text } = trip;
  const { options, dayPlans, routeLegs, placeViews } = data;
  const { creation, setCreation, creationEpoch, cancelCreation, addMenuDay, setAddMenuDay } = draft;
  const { setNavigationDay, setActiveDay, currentDay, jumpToInbox } = navigation;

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
      title: text(type === "note" ? "newNote" : "newTransport"),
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
    const dayId = currentDay() ?? snapshot.days[0]?.id;
    if (!dayId) return;
    beginPlace("place", dayId, "", true, "top");
  };
  const addDayItem = (type: TripItem["type"], dayId: string) => {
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
  const addOptionItem: NonNullable<AlternativeActions["add"]> = (optionId, dayId, type) => {
    if (type === "note" || type === "transport") addTypedItem(type, dayId, "", optionId);
    else beginPlace(type, dayId, "", false, "day", optionId);
  };

  const addPlace = async (place: GooglePlaceSelection, gohanUrl?: string) => {
    if (!creation || creationEpoch.current !== creation.token) return;
    const target = creation;
    const finishCreation = () => {
      if (creationEpoch.current !== target.token) return;
      creationEpoch.current += 1;
      setCreation((current) => (current?.token === target.token ? null : current));
    };
    const creationType = target.type;
    const placementDay = creationType === "lodging" ? target.checkInDate : target.dayId;
    const item = itemForCreate(creationType, placementDay, {
      place: place.reference,
      ...(gohanUrl ? { gohanUrl } : {}),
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
    placeOnDay(place, item, placementDay, target.optionId, finishCreation);
  };

  const addRestaurant = (
    place: GooglePlaceSelection,
    gohanUrl: string,
    dayId: string | null,
    showItem: (item: TripItem) => void,
  ) => {
    const item = itemForCreate("place", dayId, {
      place: place.reference,
      gohanUrl,
      travelMode: snapshot.defaultTravelMode,
    });
    if (dayId) {
      placeOnDay(place, item, dayId, undefined, (added) => {
        if (added) showItem(added);
      });
    } else {
      schedule(item, (resolved) => {
        addTripItem(document, resolved, undefined, displayed);
        showItem(resolved);
      });
    }
  };

  const placeOnDay = (
    place: GooglePlaceSelection,
    item: TripItem,
    placementDay: string,
    optionId: string | undefined,
    finish: (added: TripItem | null) => void,
  ) => {
    const latestSnapshot = readDisplayed();
    if (
      !latestSnapshot.days.some((day) => day.id === placementDay) ||
      (optionId && !latestSnapshot.choices?.some((c) => c.options.some((o) => o.id === optionId)))
    ) {
      finish(null);
      return;
    }
    const placementPlan = dayPlans.find((plan) => plan.day.id === placementDay);
    const placementItems = placementPlan?.items ?? emptyItems;
    const previousBoundaryEntry = placementPlan?.start.findLast(
      (entry) => entry.place && placeViews.has(entry.place.placeId),
    );
    const nextBoundaryEntry = placementPlan?.end.find(
      (entry) => entry.place && placeViews.has(entry.place.placeId),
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
      location: place.location,
      locations: placeViews,
      travelTimes: routeLegs.get(placementDay) ?? emptyLegs,
      date: placementDay,
      timeZone: latestSnapshot.timeZone,
    });
    const previousItem =
      placementItems.findLast((candidate, index) => index < visibleIndex && candidate.place) ??
      previousBoundaryEntry;
    const previousPlace = previousItem?.place
      ? placeViews.get(previousItem.place.placeId)
      : undefined;
    const nextItem =
      placementItems.find((candidate, index) => index >= visibleIndex && candidate.place) ??
      nextBoundaryEntry;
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
        optionId && nextTravelMode && owners.get(nextTravelMode.id) !== optionId
          ? null
          : nextTravelMode;
      addTripItemWithNextTravelMode(
        document,
        resolved,
        adjustedNext,
        destinationIndex,
        displayed,
        optionId,
      );
      finish(resolved);
    });
  };

  const renderCreationSearch = () => {
    if (!creation) return null;
    const target = creation;
    const scope = target.optionId ? options.get(target.optionId) : null;
    return (
      <Suspense key={target.token} fallback={<span className="spinner" />}>
        <PlaceSearch
          scope={
            scope ? (
              <strong className={scopeStyles.scope}>
                {text("alternativeDayOnly", { option: scope.name })}
              </strong>
            ) : null
          }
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
      </Suspense>
    );
  };

  return {
    creation,
    addRestaurant,
    cancelCreation,
    addMenuDay,
    setAddMenuDay,
    searchPlaces,
    addDayItem,
    addCalendarItem,
    addOptionItem,
    renderCreationSearch,
  };
}

export type PlannerCreation = ReturnType<typeof plannerCreation>;
