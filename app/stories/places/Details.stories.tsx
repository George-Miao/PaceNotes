import type { Meta } from "@storybook/react-vite";
import { PlaceDetails } from "~/components/places/Details";
import { garden, station } from "./fixtures";

const ids: Record<string, string> = {
  "Without photo": station.placeId,
  Loading: "loading",
  Error: "retry",
};

export default {
  title: "Components/Places/Place details",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Without photo", "Loading", "Error"],
    },
  },
  render: ({ scenario }) => (
    <div data-place-preview="" style={{ maxWidth: "28rem" }}>
      <PlaceDetails placeId={ids[scenario] ?? garden.placeId} />
    </div>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Place details" };
