import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import PhotoPicker, { type Saving } from "~/components/media/PhotoPicker";
import { useEntryMedia } from "~/features/media/context";
import { soba } from "../places/fixtures";
import { item, MediaStory } from "./fixtures";

function Choices({ scenario }: { scenario: string }) {
  const [saving, setSaving] = useState<Saving>();
  const { media } = useEntryMedia(item.id);
  const loading = scenario === "Loading";
  const photos = loading || scenario === "Empty" ? undefined : soba.photos;
  const selected = media.image?.kind === "upload" ? undefined : photos?.[media.image?.index ?? 0];
  return (
    <div style={{ display: "grid", gap: "var(--space-4)" }}>
      <PhotoPicker
        itemId={item.id}
        placeId={soba.placeId}
        photos={photos}
        selected={selected}
        loadingPlace={loading}
        saving={saving}
        setSaving={setSaving}
        onSaved={() => setSaving(undefined)}
      />
    </div>
  );
}

export default {
  title: "Components/Media/Photo picker",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: [
        "Populated",
        "Loading",
        "Empty",
        "Selected",
        "Uploaded",
        "Storage full",
        "Uploads off",
      ],
    },
  },
  render: ({ scenario }) => (
    <MediaStory scenario={scenario}>
      <Choices scenario={scenario} />
    </MediaStory>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Photo picker" };
