import { type ComponentProps, Suspense, use, useDeferredValue } from "react";
import { noChoices } from "~/components/alternatives/useAlternatives";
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

type EditorModule = typeof import("./ItemEditor");
let loaded: EditorModule | undefined;
let loading: Promise<EditorModule> | undefined;

function loadEditor() {
  loading ??= import("./ItemEditor").then((module) => {
    loaded = module;
    return module;
  });
  return loading;
}

function prepareEditor() {
  if (loading) return;
  // A failed hover preload must not block a later click.
  void loadEditor().catch(() => {
    loading = undefined;
  });
}

function ItemEditor(props: ComponentProps<EditorModule["ItemEditor"]>) {
  // Keep the skeleton visible during a cold import without delaying reveal
  // for Suspense. Once warm, render the final layout on the first frame.
  const ready = useDeferredValue(true, !!loaded);
  if (!ready) return <ItemEditorSkeleton item={props.item} />;
  const { ItemEditor: Form } = loaded ?? use(loadEditor());
  return <Form {...props} />;
}

export function plannerEditor(
  trip: PlannerTrip,
  { placeViews, options, ledger }: PlannerData,
  selection: PlannerSelection,
  { removeItem, deleteEverywhere, setAlternativeError }: PlannerAlternatives,
  selectedFriendId: string | null,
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
                selectedOption
                  ? {
                      option: selectedOption.name,
                      shared: optionOwners(choices, selected.id).length > 1,
                      onRemove: () => removeItem(selected),
                      onDelete: () => deleteEverywhere(selected),
                    }
                  : null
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
