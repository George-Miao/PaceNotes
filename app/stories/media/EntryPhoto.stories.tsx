import type { Meta } from "@storybook/react-vite";
import { EntryPhoto } from "~/components/media/EntryPhoto";
import type { GooglePlaceView } from "~/features/google/google";
import { places } from "../places/fixtures";
import { item, MediaStory } from "./fixtures";

const empty = new Map<string, GooglePlaceView>();

function Preview({ scenario }: { scenario: string }) {
  return (
    <MediaStory scenario={scenario}>
      {scenario === "Thumbnail" ? (
        <div style={{ position: "relative", width: "5rem", height: "5rem" }}>
          <EntryPhoto item={item} places={places} />
        </div>
      ) : (
        <div style={{ padding: "var(--space-3)" }}>
          <EntryPhoto expanded item={item} places={scenario === "Empty" ? empty : places} />
        </div>
      )}
    </MediaStory>
  );
}

export default {
  title: "Components/Media/Entry photo",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Thumbnail", "Selected", "Uploaded", "Empty", "Uploads off"],
    },
  },
  render: Preview,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Entry photo" };
