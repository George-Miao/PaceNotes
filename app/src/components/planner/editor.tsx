import { lazy, Suspense } from "react";
import scopeStyles from "~/components/alternatives/EntryScope.module.css";
import { noChoices } from "~/components/alternatives/useAlternatives";
import type { CostDialog } from "~/components/expenses/CostControl";
import { readTripDocument, updateTripItem } from "~/features/collaboration/document";
import { itemTitle } from "~/features/google/item-title";
import { optionOwners } from "~/features/trip/alternatives";
import type { TripItem } from "~/features/trip/model";
import { EditorPanel } from "./EditorPanel";
import { ItemEditorSkeleton } from "./ItemEditorSkeleton";
import type { PlannerAlternatives } from "./usePlannerAlternatives";
import type { PlannerData } from "./usePlannerData";
import type { PlannerTrip } from "./usePlannerSession";
import type { PlannerSelection } from "./usePlannerView";

// Editing UI loads only after selecting an item.
const ItemEditor = lazy(async () => {
  const module = await import("./ItemEditor");
  return { default: module.ItemEditor };
});

export function plannerEditor(
  trip: PlannerTrip,
  { placeViews, options, ledger }: PlannerData,
  selection: PlannerSelection,
  { removeItem, deleteEverywhere, setAlternativeError }: PlannerAlternatives,
  selectedFriendId: string | null,
  openCostDialog: (dialog: CostDialog) => void,
) {
  const { document, snapshot, owners, choices, displayed, paused, pausedRef, readDisplayed, text } =
    trip;
  const { selected, selectedId, editorDay, editorBoundary, activateEditor, moveEditor } = selection;
  const { closeEditor, selectItem, editorPanel, dismissEditor } = selection;
  const selectedOwner = selectedId ? owners.get(selectedId) : undefined;
  const selectedOption = selectedOwner ? options.get(selectedOwner) : undefined;
  const editorLodgingDate =
    selected?.type === "lodging" && editorDay && editorBoundary
      ? editorBoundary === "start"
        ? editorDay
        : (snapshot.days[snapshot.days.findIndex((day) => day.id === editorDay) + 1]?.date ?? null)
      : null;
  const editingPlaceId = selected?.place?.placeId;
  const editingPlace = editingPlaceId ? placeViews.get(editingPlaceId) : undefined;

  const renderEditor = () => {
    if (!selected) return null;
    return (
      <EditorPanel
        key={`${selected.id}:${editorLodgingDate ?? ""}:${selectedOwner ?? ""}`}
        ref={editorPanel}
        onClosed={closeEditor}
      >
        {(closing) => (
          <Suspense fallback={<ItemEditorSkeleton item={selected} />}>
            <ItemEditor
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
                openCostDialog,
                closing,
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
                    patch.type === "reservation"
                      ? "alternativeReservationTime"
                      : "alternativeFailure",
                  );
                  closeEditor();
                  return;
                }
                if (Object.hasOwn(patch, "dayId")) {
                  const dayId = readDisplayed().items[selected.id]?.dayId ?? null;
                  moveEditor(dayId);
                }
              }}
              onActivate={activateEditor}
              closing={closing}
              onClose={dismissEditor}
            />
          </Suspense>
        )}
      </EditorPanel>
    );
  };
  const renderEditorAfter = (
    item: TripItem,
    dayId: string | null,
    boundary: "start" | "end" | null = null,
  ) =>
    selected?.id === item.id && editorDay === dayId && editorBoundary === boundary
      ? renderEditor()
      : null;

  return {
    selected,
    selectedId,
    editorDay,
    closeEditor,
    dismissEditor,
    selectItem,
    renderEditor,
    renderEditorAfter,
    removeItem,
  };
}

export type PlannerEditor = ReturnType<typeof plannerEditor>;
