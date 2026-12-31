import { useLoaderData } from "@tanstack/react-router";
import { lazy, type ReactNode, Suspense, useRef } from "react";
import { useGohan } from "~/features/gohan/context";
import { useSavedMap } from "~/features/offline/use-saved-map";
import { PlannerCalendar } from "./Calendar";
import type { PlannerCreation } from "./creation";
import type { PlannerEditor } from "./editor";
import { PlannerHeader } from "./Header";
import { PlannerMap } from "./Map";
import { PanelResizer, useSheetResize } from "./PanelResizer";
import { SavedMapPanel } from "./SavedMap";
import type { PlanAlternatives, PlannerAlternatives } from "./usePlannerAlternatives";
import type { PlanContent, PlanData, PlannerPlan } from "./usePlannerData";
import type { PlannerSchedule } from "./usePlannerSchedule";
import type { PlannerSession, PlannerTrip } from "./usePlannerSession";
import type { TripmateControls } from "./usePlannerTripmates";
import type { PlannerView } from "./usePlannerView";
import type { TripDialogControls } from "./useTripDialogs";
import { WeatherProvider } from "./WeatherContext";

const GohanProvider = lazy(() => import("~/features/gohan/provider"));
const PlannerItinerary = lazy(() => import("./Itinerary"));

type Editing = {
  session: PlannerSession;
  trip: PlannerTrip;
  editor: PlannerEditor;
  additions: PlannerCreation;
  timing: PlannerSchedule;
  tripmates: TripmateControls;
  dialogs: TripDialogControls;
  settingsDialog: ReactNode;
  changeAlternative: PlannerAlternatives["changeAlternative"];
};

export function PlanLayout({
  trip,
  title,
  data,
  planner,
  alternatives,
  editing: session,
  children,
}: {
  trip: PlannerPlan;
  title: string;
  data: PlanData;
  planner: PlannerView;
  alternatives: PlanAlternatives;
  editing: Editing | null;
  children?: ReactNode;
}) {
  const { gohanEnabled, gohanConnectable } = useLoaderData({ from: "__root__" });
  const editing = session?.trip.paused ? null : session;
  const saved = useSavedMap(session?.trip.paused ? trip.snapshot.id : undefined);
  const layout = (
    <WeatherProvider snapshot={trip.snapshot} data={data}>
      <PlannerFrame
        trip={trip}
        title={title}
        data={data}
        planner={planner}
        alternatives={alternatives}
        editing={session}
        hasDetails={!saved && planner.map.mapPlaceId !== null}
        mapPanel={
          saved ? (
            <SavedMapPanel map={saved} planner={planner} data={data} trip={trip} />
          ) : (
            <PlannerMap
              visible={planner.display.view !== "list"}
              trip={trip}
              data={data}
              map={planner.map}
              selection={planner.selection}
              editing={editing}
              searchLabel={trip.text(gohanEnabled ? "addPlace" : "searchGooglePlaces")}
            />
          )
        }
      >
        {children}
      </PlannerFrame>
    </WeatherProvider>
  );
  if (!gohanEnabled) return layout;
  return (
    <Suspense
      fallback={
        <main className="planner-loading">
          <span className="spinner" />
        </main>
      }
    >
      <GohanProvider
        key={trip.snapshot.id}
        planner={planner}
        items={data.orderedItems}
        editing={editing}
        connectable={gohanConnectable && Boolean(editing?.session.settings.signedIn)}
      >
        {layout}
      </GohanProvider>
    </Suspense>
  );
}

export function PlannerFrame({
  trip,
  title,
  data,
  planner,
  alternatives,
  editing,
  mapPanel,
  hasDetails = false,
  children,
}: {
  trip: PlannerPlan;
  title: string;
  data: PlanContent;
  planner: PlannerView;
  alternatives: PlanAlternatives;
  editing: Editing | null;
  mapPanel: ReactNode;
  hasDetails?: boolean;
  children?: ReactNode;
}) {
  const { navigation, display, selection } = planner;
  const { view, setPlannerVisible } = display;
  const hidePlanner = () => setPlannerVisible(false);
  const { sheetHeight, resizeSheet } = useSheetResize(hidePlanner);
  const plannerRef = useRef<HTMLElement>(null);
  const hasMap = Boolean(mapPanel);
  const editable = editing && !editing.trip.paused;
  const { text } = trip;
  return (
    <main
      ref={plannerRef}
      data-map-scope
      className="planner"
      style={{ "--sheet-height": `${sheetHeight}dvh` } as React.CSSProperties}
    >
      <PlannerHeader
        trip={trip}
        title={title}
        navigation={navigation}
        display={display}
        editing={editing}
        alternatives={alternatives}
        hasMap={hasMap}
      />
      <PlannerBody
        view={hasMap ? view : "list"}
        hasDetails={hasDetails}
        hasEditor={Boolean(editable && selection.selected)}
      >
        <PlannerPanel
          trip={trip}
          data={data}
          planner={planner}
          alternatives={alternatives}
          editing={editing}
          handle={
            hasMap && (
              <button
                type="button"
                className="mobile-sheet-handle"
                aria-label={text("hideItinerary")}
                aria-controls="planner-itinerary"
                aria-expanded="true"
                title={text("hideItinerary")}
                onPointerDown={resizeSheet}
                onClick={(event) => {
                  if (event.detail === 0) hidePlanner();
                }}
              />
            )
          }
        >
          {children}
        </PlannerPanel>
        {hasMap && (
          <PanelResizer
            plannerRef={plannerRef}
            view={view}
            onToggle={() => setPlannerVisible(view === "map")}
          />
        )}
        {mapPanel}
      </PlannerBody>
      {alternatives.dialogs}
      {editable && editing.settingsDialog}
    </main>
  );
}

function PlannerPanel({
  trip,
  data,
  planner,
  alternatives,
  editing,
  handle,
  children,
}: {
  trip: PlannerPlan;
  data: PlanContent;
  planner: PlannerView;
  alternatives: PlanAlternatives;
  editing: Editing | null;
  handle?: ReactNode;
  children?: ReactNode;
}) {
  const { navigation, selection, focusDayRoute } = planner;
  const { plannerContent, navigationDay, cancelDayJump, itineraryRef, trackVisibleDay } =
    navigation;
  const content = { trip, data, navigation, selection };
  return (
    <section
      id="planner-itinerary"
      className="planner-panel"
      aria-label={trip.text("itinerary")}
      aria-busy={navigationDay !== null}
      onWheelCapture={cancelDayJump}
      onTouchMoveCapture={cancelDayJump}
      onKeyDownCapture={(event) => {
        if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key))
          cancelDayJump();
      }}
    >
      {handle}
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
          {plannerContent === "calendar" ? (
            <PlannerCalendar
              {...content}
              editing={editing?.trip.paused ? null : editing}
              renderSelectors={alternatives.renderSelectors}
            />
          ) : plannerContent === "itinerary" ? (
            <PlannerItinerary
              {...content}
              editing={editing}
              alternatives={alternatives}
              focusDayRoute={focusDayRoute}
            />
          ) : null}
          {children}
        </div>
      </Suspense>
    </section>
  );
}

function PlannerBody({
  view,
  hasDetails,
  hasEditor,
  children,
}: {
  view: PlannerView["display"]["view"];
  hasDetails: boolean;
  hasEditor: boolean;
  children: ReactNode;
}) {
  const gohan = useGohan();
  return (
    <div
      className={`planner-body view-${view}${hasDetails || gohan?.selected ? " has-map-details" : ""}${hasEditor ? " has-item-editor" : ""}`}
    >
      {children}
    </div>
  );
}
