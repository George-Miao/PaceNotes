import { lazy, Suspense, useCallback, useMemo, useState } from "react";
import type { AlternativeActions, AlternativePanel } from "~/components/alternatives/Controls";
import { noChoices } from "~/components/alternatives/useAlternatives";
import { Modal } from "~/components/ui/Modal";
import {
  applyAlternativeChange,
  readTripDocument,
  removeTripItem,
  selectTripRoute,
} from "~/features/collaboration/document";
import { itemTitle } from "~/features/google/item-title";
import type { TripChoice } from "~/features/trip/alternatives";
import { LocalTimeError, type TripItem } from "~/features/trip/model";
import type { PlannerCreation } from "./creation";
import { usePlannerAction } from "./usePlannerAction";
import type { PlanContent, PlanData, PlannerPlan } from "./usePlannerData";
import type { PlannerSchedule } from "./usePlannerSchedule";
import type { PlannerSession, PlannerTrip } from "./usePlannerSession";
import type { PlannerSelection } from "./usePlannerView";

const ChoiceSelector = lazy(() =>
  import("~/components/alternatives/Controls").then(({ ChoiceSelector }) => ({
    default: ChoiceSelector,
  })),
);
const AlternativeManager = lazy(() => import("~/components/alternatives/Manager"));
const AlternativeComparison = lazy(() => import("~/components/alternatives/Comparison"));

export function usePlannerAlternatives(
  trip: PlannerTrip,
  alternatives: PlannerSession["alternatives"],
  data: PlanData,
  { selectedId, closeEditor, stacked }: PlannerSelection,
  { addOptionItem, cancelCreation }: PlannerCreation,
  setTimePrompt: PlannerSchedule["setTimePrompt"],
) {
  const { document, snapshot, canonicalSnapshot, choices, owners, pausedRef, text } = trip;
  const { selected: selectShared, local } = alternatives;
  const [alternativeError, setAlternativeError] = useState<
    "alternativeFailure" | "alternativeLimit" | "alternativeReservationTime" | null
  >(null);

  const dismissItem = () => {
    closeEditor();
    cancelCreation();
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
          : text("deleteItem", { title: itemTitle(item, data.placeViews, text) }),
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

  const browser = usePlanAlternatives(
    trip,
    alternatives,
    data,
    { stacked, closeEditor: dismissItem },
    trip.paused ? null : { change: changeAlternative, add: addOptionItem },
  );
  return {
    ...browser,
    changeAlternative,
    removeItem,
    deleteEverywhere,
    setAlternativeError,
    dialogs: (
      <>
        {browser.dialogs}
        {alternativeError ? (
          <Modal stacked title={text("alternatives")} onClose={() => setAlternativeError(null)}>
            <p role="alert">{text(alternativeError)}</p>
          </Modal>
        ) : null}
      </>
    ),
  };
}

export function usePlanAlternatives(
  { snapshot, choices, displayed, offline = false }: PlannerPlan,
  { show, changed, showSelected }: PlannerSession["alternatives"],
  { allItems, placeViews, rememberPreview }: PlanContent,
  { stacked, closeEditor: dismissItem }: Pick<PlannerSelection, "stacked" | "closeEditor">,
  editing: Pick<Required<AlternativeActions>, "change" | "add"> | null,
) {
  const [panel, setPanel] = useState<AlternativePanel | null>(null);
  const showOption = usePlannerAction((next: AlternativeActions["displayed"]) => {
    dismissItem();
    show(next);
  });
  const open = usePlannerAction((next: AlternativePanel) => {
    dismissItem();
    setPanel(next);
  });
  const change = usePlannerAction(
    (request: Parameters<NonNullable<AlternativeActions["change"]>>[0]) => editing?.change(request),
  );
  const add = usePlannerAction((...args: Parameters<NonNullable<AlternativeActions["add"]>>) => {
    setPanel(null);
    editing?.add(...args);
  });
  const editable = !!editing;
  const actions = useMemo<AlternativeActions>(
    () => ({
      choices,
      displayed,
      show: showOption,
      offline,
      open,
      ...(editable ? { change, add } : {}),
    }),
    [choices, displayed, showOption, offline, open, editable, change, add],
  );
  const renderSelectors = useCallback(
    (group: TripChoice[] | undefined, dayId: string, compact = false) =>
      group?.map((choice) => (
        <ChoiceSelector
          key={choice.id}
          actions={actions}
          choice={choice}
          dayId={dayId}
          compact={compact}
        />
      )),
    [actions],
  );

  return {
    actions,
    renderSelectors,
    panelOpen: panel !== null,
    showSelected:
      changed && choices.length
        ? () => {
            dismissItem();
            showSelected();
          }
        : null,
    dialogs: panel ? (
      <Suspense fallback={null}>
        {panel.kind === "compare" && rememberPreview ? (
          <AlternativeComparison
            stacked={stacked}
            actions={actions}
            choiceId={panel.choiceId}
            items={allItems}
            days={snapshot.days}
            timeZone={snapshot.timeZone}
            calendarStartHour={snapshot.calendarStartHour}
            onPreview={rememberPreview}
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
    ) : null,
  };
}

export type PlanAlternatives = ReturnType<typeof usePlanAlternatives>;
export type PlannerAlternatives = ReturnType<typeof usePlannerAlternatives>;
