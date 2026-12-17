import { Dialog } from "@base-ui/react/dialog";
import { useState } from "react";
import { Modal } from "~/components/ui/Modal";
import modalStyles from "~/components/ui/Modal.module.css";
import { moveTripItem, scheduleTripItem, setTripOrder } from "~/features/collaboration/document";
import { useTripText } from "~/features/trip/language";
import {
  itemTimeIssue,
  type LocalTimeError,
  reorder,
  type TimeChoice,
  type TripItem,
} from "~/features/trip/model";
import { defaultTravelModeForPlacement } from "~/features/trip/place-placement";
import type { ItineraryDrop } from "./ItineraryList";
import { timeForPosition } from "./planner-schedule";
import type { PlanData } from "./usePlannerData";
import type { PlannerTrip } from "./usePlannerSession";

export function usePlannerSchedule(trip: PlannerTrip) {
  const { snapshot, pausedRef, document, displayed, owners } = trip;
  const [timePrompt, setTimePrompt] = useState<{
    issue: LocalTimeError;
    snapshot: typeof snapshot;
    choose: (choice: TimeChoice) => void;
  } | null>(null);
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
      setTripOrder(document, next, displayed, moved?.id);
      return;
    }
    const startTime = timeForPosition(changedItems, destination, snapshot.calendarStartHour);
    if (startTime === moved.startTime) {
      setTripOrder(document, next, displayed, moved.id);
      return;
    }
    schedule({ ...moved, startTime, timeChoice: null }, (resolved) => {
      scheduleTripItem(document, moved.id, startTime, next, resolved.timeChoice, displayed);
    });
  };
  const moveVisible = (id: string, delta: -1 | 1, visible: TripItem[]) => {
    const source = visible.findIndex((item) => item.id === id);
    const destination = source + delta;
    if (destination < 0 || destination >= visible.length) return;
    applyVisibleOrder(source, destination, visible);
  };

  const applyDayDrop = (
    { itemId, sourceId, sourceIndex, destinationId, destinationIndex }: ItineraryDrop,
    { dayPlans, inboxItems, placeViews }: Pick<PlanData, "dayPlans" | "inboxItems" | "placeViews">,
    removeItem: (item: TripItem) => void,
  ) => {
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

  return { schedule, timePrompt, setTimePrompt, applyDayDrop, moveVisible };
}

export type PlannerSchedule = ReturnType<typeof usePlannerSchedule>;

export function TimePromptDialog({
  time: { timePrompt, setTimePrompt },
  trip: { snapshot, paused },
  stacked,
}: {
  time: Pick<PlannerSchedule, "timePrompt" | "setTimePrompt">;
  trip: Pick<PlannerTrip, "snapshot" | "paused">;
  stacked: boolean;
}) {
  const text = useTripText();
  if (!timePrompt) return null;
  return (
    <Modal stacked={stacked} title={text("timeChoice")} onClose={() => setTimePrompt(null)}>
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
        <Dialog.Close className="ghost-button">{text("cancel")}</Dialog.Close>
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
  );
}
