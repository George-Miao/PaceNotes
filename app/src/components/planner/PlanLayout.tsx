import { useLoaderData } from "@tanstack/react-router";
import { lazy, type ReactNode, Suspense, useRef } from "react";
import { useGohan } from "~/features/gohan/context";
import { PlannerCalendar } from "./Calendar";
import type { PlannerCreation } from "./creation";
import type { PlannerEditor } from "./editor";
import { PlannerHeader } from "./Header";
import { PlannerMap } from "./Map";
import { PanelResizer, useSheetResize } from "./PanelResizer";
import type { PlanAlternatives, PlannerAlternatives } from "./usePlannerAlternatives";
import type { PlanData, PlannerPlan } from "./usePlannerData";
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
  const { text } = trip;
  const { navigation, display, selection, map, focusDayRoute } = planner;
  const { view, setView } = display;
  const { plannerContent, navigationDay, cancelDayJump, itineraryRef, trackVisibleDay } =
    navigation;
  const { sheetHeight, resizeSheet } = useSheetResize(setView);
  const plannerRef = useRef<HTMLElement>(null);
  const editing = session?.trip.paused ? null : session;
  const content = { trip, data, navigation, selection };

  const layout = (
    <WeatherProvider snapshot={trip.snapshot} data={data}>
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
          editing={session}
          alternatives={alternatives}
        />
        <PlannerBody
          view={view}
          hasDetails={map.mapPlaceId !== null}
          hasEditor={Boolean(editing && selection.selected)}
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
            />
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
                    editing={editing}
                    renderSelectors={alternatives.renderSelectors}
                  />
                ) : plannerContent === "itinerary" ? (
                  <PlannerItinerary
                    {...content}
                    editing={session}
                    alternatives={alternatives}
                    focusDayRoute={focusDayRoute}
                  />
                ) : null}
                {children}
              </div>
            </Suspense>
          </section>
          <PanelResizer
            plannerRef={plannerRef}
            view={view}
            onToggle={() => setView((current) => (current === "map" ? "split" : "map"))}
          />
          <PlannerMap
            trip={trip}
            data={data}
            map={map}
            selection={selection}
            editing={editing}
            searchLabel={text(gohanEnabled ? "addPlace" : "searchGooglePlaces")}
          />
        </PlannerBody>
        {alternatives.dialogs}
        {editing?.settingsDialog}
      </main>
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
