import { type ReactNode, useEffect, useRef } from "react";
import type { AlternativePanel } from "~/components/alternatives/Controls";
import {
  type PlannerCreation,
  plannerCreation,
  useCreationDraft,
} from "~/components/planner/creation";
import { type PlannerEditor, plannerEditor } from "~/components/planner/editor";
import {
  type PlannerAlternatives,
  usePlannerAlternatives,
} from "~/components/planner/usePlannerAlternatives";
import { type PlannerData, usePlannerData } from "~/components/planner/usePlannerData";
import {
  type PlannerSchedule,
  TimePromptDialog,
  usePlannerSchedule,
} from "~/components/planner/usePlannerSchedule";
import {
  type PlannerSession,
  type PlannerTrip,
  usePlannerSession,
} from "~/components/planner/usePlannerSession";
import { type PlannerView, usePlannerView } from "~/components/planner/usePlannerView";
import { WeatherProvider } from "~/components/planner/WeatherContext";
import { MediaContext } from "~/features/media/context";
import { editorId, tripId } from "./fixtures";
import { TripPreview } from "./TripPreview";

function useTripComponents(signedIn: boolean) {
  const session = usePlannerSession(tripId, signedIn);
  const { trip } = session;
  const timing = usePlannerSchedule(trip);
  const draft = useCreationDraft(trip.paused, timing.timePrompt);
  const { navigation, display, selection, map, focusDayRoute } = usePlannerView(
    trip.snapshot,
    draft.cancelCreation,
  );
  const data = usePlannerData(trip, selection.selected);
  const additions = plannerCreation(
    trip,
    data,
    draft,
    navigation,
    selection.closeEditor,
    timing.schedule,
  );
  const alternatives = usePlannerAlternatives(
    trip,
    session.alternatives,
    data,
    selection,
    additions,
    timing.setTimePrompt,
  );
  // Isolated cards don't mount the map that hosts the mobile drawer. Keep their editors inline.
  const editor = plannerEditor(
    trip,
    data,
    { ...selection, stacked: false },
    alternatives,
    trip.snapshot.friends[editorId]?.id ?? null,
  );
  return {
    session,
    trip,
    data,
    display,
    navigation,
    selection,
    map,
    alternatives,
    focusDayRoute,
    editing: { trip, editor, additions, timing },
  };
}

export type Sample = Pick<
  PlannerView,
  "navigation" | "display" | "selection" | "map" | "focusDayRoute"
> & {
  session: PlannerSession;
  trip: PlannerTrip;
  data: PlannerData;
  alternatives: PlannerAlternatives;
  editing: {
    trip: PlannerTrip;
    additions: PlannerCreation;
    editor: PlannerEditor;
    timing: PlannerSchedule;
  };
};

type Props = {
  scenario: string;
  panel?: AlternativePanel;
  selectedId?: string;
  children: (sample: Sample) => ReactNode;
};

export function TripComponents(props: Props) {
  return (
    <TripPreview scenario={props.scenario}>
      <ConnectedComponents {...props} />
    </TripPreview>
  );
}

function ConnectedComponents({ scenario, panel, selectedId, children }: Props) {
  const sample = useTripComponents(scenario !== "Link-only");
  const { trip, data, alternatives, editing, selection } = sample;
  const initialized = useRef(false);
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;
    if (panel) alternatives.actions.open(panel);
    const item = selectedId && trip.snapshot.items[selectedId];
    if (item) selection.selectItem(item.id, item.dayId, item.lodging ? "end" : null);
  }, [alternatives.actions, panel, selectedId, selection, trip.snapshot]);
  return (
    <MediaContext value={{ tripId, uploadsEnabled: true, entries: trip.canonicalSnapshot.media }}>
      <WeatherProvider snapshot={trip.snapshot} data={data}>
        {children(sample)}
        {alternatives.dialogs}
        <TimePromptDialog time={editing.timing} trip={trip} stacked={alternatives.panelOpen} />
      </WeatherProvider>
    </MediaContext>
  );
}
