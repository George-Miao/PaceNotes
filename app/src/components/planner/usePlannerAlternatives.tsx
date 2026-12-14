import { lazy, Suspense, useState } from "react";
import {
  type AlternativeActions,
  type AlternativePanel,
  ChoiceSelector,
} from "~/components/alternatives/Controls";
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
import type { PlannerData } from "./usePlannerData";
import type { PlannerSchedule } from "./usePlannerSchedule";
import type { PlannerSession, PlannerTrip } from "./usePlannerSession";
import type { PlannerSelection } from "./usePlannerView";

const AlternativeManager = lazy(() => import("~/components/alternatives/Manager"));
const AlternativeComparison = lazy(() => import("~/components/alternatives/Comparison"));

export function usePlannerAlternatives(
  trip: PlannerTrip,
  alternatives: PlannerSession["alternatives"],
  { allItems, placeViews }: PlannerData,
  { selectedId, closeEditor }: PlannerSelection,
  { addOptionItem, cancelCreation }: PlannerCreation,
  setTimePrompt: PlannerSchedule["setTimePrompt"],
) {
  const { document, snapshot, canonicalSnapshot, choices, displayed, owners, pausedRef, text } =
    trip;
  const { show, selected: selectShared, local, changed, showSelected } = alternatives;
  const [panel, setPanel] = useState<AlternativePanel | null>(null);
  const [alternativeError, setAlternativeError] = useState<
    "alternativeFailure" | "alternativeLimit" | "alternativeReservationTime" | null
  >(null);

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

  const actions: Required<AlternativeActions> = {
    choices,
    displayed,
    show: changeRoute,
    open: openAlternative,
    change: changeAlternative,
    add: (optionId, dayId, type) => {
      setPanel(null);
      addOptionItem(optionId, dayId, type);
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

  return {
    actions,
    renderSelectors,
    removeItem,
    deleteEverywhere,
    setAlternativeError,
    panelOpen: panel !== null,
    showSelected:
      changed && choices.length
        ? () => {
            dismissItem();
            showSelected();
          }
        : null,
    dialogs: (
      <>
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
      </>
    ),
  };
}

export type PlannerAlternatives = ReturnType<typeof usePlannerAlternatives>;
