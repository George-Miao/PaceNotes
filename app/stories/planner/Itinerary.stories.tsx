import type { Meta, StoryObj } from "@storybook/react-vite";
import { fireEvent } from "storybook/test";
import { DateTabs } from "~/components/planner/DateTabs";
import PlannerItinerary from "~/components/planner/Itinerary";
import { PlannerMap } from "~/components/planner/Map";
import { train } from "./fixtures";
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
export const EntryMenu = {
  name: "Entry menu",
  args: { narrow: true },
  play: async ({ canvas }) => {
    const entry = await canvas.findByRole("button", { name: train.title });
    entry.focus();
    await fireEvent.keyDown(entry, { key: "ContextMenu" });
  },
} satisfies StoryObj<{ scenario: string; narrow: boolean }>;
export const LongTrip = {
  name: "Long trip on mobile",
  args: { scenario: "Long trip", narrow: true },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: /Sat\s+24/ }));
  },
} satisfies StoryObj<{ scenario: string; narrow: boolean }>;
