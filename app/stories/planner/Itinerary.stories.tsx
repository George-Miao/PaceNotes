import type { Meta } from "@storybook/react-vite";
import { DateTabs } from "~/components/planner/DateTabs";
import PlannerItinerary from "~/components/planner/Itinerary";
import { PlannerMap } from "~/components/planner/Map";
import { TripComponents } from "./TripComponents";

export default {
  title: "Components/Planner/Itinerary",
  args: { scenario: "Populated", narrow: false },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Empty", "One day", "Long trip", "Overlap", "Rain route", "Offline"],
    },
  },
  render: ({ scenario, narrow }) => (
    <TripComponents scenario={scenario}>
      {(sample) => (
        <div
          className="planner"
          data-map-scope
          style={{ maxWidth: narrow ? "24rem" : "42rem", height: "calc(100dvh - 2rem)" }}
        >
          <DateTabs trip={sample.trip} navigation={sample.navigation} />
          <div
            ref={sample.navigation.itineraryRef}
            className="planner-scroll"
            onScroll={sample.navigation.trackVisibleDay}
            onWheelCapture={sample.navigation.cancelDayJump}
            onTouchMoveCapture={sample.navigation.cancelDayJump}
          >
            <PlannerItinerary {...sample} />
          </div>
          {sample.map.mapDayFocus && (
            <div style={{ display: "grid", height: "30dvh" }}>
              <PlannerMap
                trip={sample.trip}
                data={sample.data}
                map={sample.map}
                selection={sample.selection}
                editing={null}
                searchLabel={sample.trip.text("searchGooglePlaces")}
              />
            </div>
          )}
        </div>
      )}
    </TripComponents>
  ),
} satisfies Meta<{ scenario: string; narrow: boolean }>;

export const Example = { name: "Itinerary" };
export const Narrow = { args: { narrow: true } };
