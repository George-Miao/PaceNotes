import { type ComponentProps, Suspense, use, useDeferredValue } from "react";
import { noChoices } from "~/components/alternatives/useAlternatives";
import { readTripDocument, updateTripItem } from "~/features/collaboration/document";
import { itemTitle } from "~/features/google/item-title";
import { optionOwners } from "~/features/trip/alternatives";
import { EditorPanel, type EditorPosition } from "./EditorPanel";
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
  const { activateEditor, moveEditor, exiting, finishExit } = selection;
  const { closeEditor, selectItem, editorPanel, dismissEditor } = selection;

  const form = (position: EditorPosition, leaving: boolean) => {
    const { id, dayId, boundary } = position;
    const selected = snapshot.items[id];
    if (!selected) return null;
    const selectedOwner = owners.get(id);
    const selectedOption = selectedOwner ? options.get(selectedOwner) : undefined;
    const editorLodgingDate =
      selected.type === "lodging" && dayId && boundary
        ? boundary === "start"
          ? dayId
          : (snapshot.days[snapshot.days.findIndex((day) => day.id === dayId) + 1]?.date ?? null)
        : null;
    const editingPlace = selected.place ? placeViews.get(selected.place.placeId) : undefined;

    return {
      key: `${id}:${dayId}:${boundary}:${selectedOwner ?? ""}`,
      render: (closing: boolean) => (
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
              entryLabel: itemTitle(selected, placeViews, text),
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
                if (!leaving) closeEditor();
                return;
              }
              if (!leaving && Object.hasOwn(patch, "dayId")) {
                const dayId = readDisplayed().items[selected.id]?.dayId ?? null;
                moveEditor(dayId);
              }
            }}
            drawer={selection.stacked && !leaving}
            onActivate={activateEditor}
            closing={closing}
            onClose={dismissEditor}
          />
        </Suspense>
      ),
    };
  };

  const inline = (position: EditorPosition, leaving: boolean) => {
    const entry = form(position, leaving);
    return {
      ...position,
      panel: entry && (
        <EditorPanel
          key={entry.key}
          ref={editorPanel}
          exit={leaving ? position : null}
          finishExit={finishExit}
          onClosed={closeEditor}
        >
          {entry.render}
        </EditorPanel>
      ),
    };
  };
  let drawer = null;
  const panels = exiting.map((position) => inline(position, true));
  if (selection.selected) {
    const position = {
      id: selection.selected.id,
      dayId: selection.editorDay,
      boundary: selection.editorBoundary,
    };
    if (selection.stacked) drawer = form(position, false);
    else panels.push(inline(position, false));
  }

  return {
    selected: selection.selected,
    selectedId: selection.selectedId,
    closeEditor,
    dismissEditor,
    selectItem,
    drawer,
    panels,
    prepareEditor,
    removeItem,
  };
}

export type PlannerEditor = ReturnType<typeof plannerEditor>;
