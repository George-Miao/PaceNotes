import type { Meta, StoryObj } from "@storybook/react-vite";
import { OfflinePlanner } from "~/components/planner/OfflinePlanner";
import { TripLanguageProvider, UiLanguageProvider } from "~/features/trip/language";
import { savedMap } from "../places/saved-map";
import { itinerary } from "./fixtures";
import { TripPreview, Workspace } from "./TripPreview";

export default {
  title: "Views/Planner",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: [
        "Populated",
        "Calendar",
        "Empty",
        "Overlap",
        "Long trip",
        "Link-only",
        "Join",
        "Guest",
        "Loading",
        "Unavailable",
        "Reconnecting",
        "Offline",
        "Public",
      ],
    },
  },
  render: ({ scenario }) => <Workspace scenario={scenario} calendar={scenario === "Calendar"} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Planner" };
export const Split = {
  name: "Map and itinerary",
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Map", pressed: false }));
  },
} satisfies StoryObj;
export const LongSplit = {
  ...Split,
  name: "Long trip in split view",
  args: { scenario: "Long trip" },
};
export const Loading = { args: { scenario: "Loading" } };
export const Reconnecting = { args: { scenario: "Reconnecting" } };
export const Offline = { args: { scenario: "Offline" } };

export const SavedOffline = {
  name: "Offline saved trip",
  render: ({ scenario, withMap = false }: { scenario: string; withMap?: boolean }) => {
    const snapshot = itinerary(scenario);
    delete snapshot.media;
    return (
      <TripPreview key={scenario} scenario={scenario} calendar={scenario === "Calendar"}>
        <UiLanguageProvider language="en">
          <TripLanguageProvider language={snapshot.tripLanguage ?? "en"}>
            <OfflinePlanner snapshot={snapshot} map={withMap ? savedMap : null} />
          </TripLanguageProvider>
        </UiLanguageProvider>
      </TripPreview>
    );
  },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Calendar", "Empty", "Overlap", "Long trip"],
    },
  },
};

export const SavedWithMap = {
  ...SavedOffline,
  name: "Offline saved trip with map",
  args: { withMap: true },
};
