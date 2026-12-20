import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { MapPlaceDetails } from "~/components/places/MapPlaceDetails";
import { soba } from "./fixtures";
import { useEditActions } from "./MapPreview";

function Preview({ scenario }: { scenario: string }) {
  const stacked = useMediaQuery("(max-width: 48rem)", {});
  const [open, setOpen] = useState(true);
  const actions = useEditActions(scenario);
  const id = scenario === "Error" ? "retry" : scenario === "Loading" ? "loading" : soba.placeId;
  return (
    <div style={{ position: "relative", height: "85dvh", maxWidth: "40rem" }}>
      {open ? (
        <MapPlaceDetails
          ref={null}
          stacked={stacked}
          editor={null}
          placeId={id}
          countryHint="JP"
          editActions={actions}
          autoFocus
          onClose={() => setOpen(false)}
        />
      ) : (
        <button type="button" className="secondary-button" onClick={() => setOpen(true)}>
          {soba.displayName}
        </button>
      )}
    </div>
  );
}

export default {
  title: "Components/Places/Map place details",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "On itinerary", "Visitor", "Loading", "Error"],
    },
  },
  render: Preview,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Map place details" };
