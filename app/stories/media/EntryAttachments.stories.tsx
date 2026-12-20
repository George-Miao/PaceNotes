import type { Meta } from "@storybook/react-vite";
import { EntryAttachments } from "~/components/media/EntryAttachments";
import { useEntryMedia } from "~/features/media/context";
import { updateEntryMedia } from "./client";
import { item, MediaStory } from "./fixtures";

function Files({ scenario }: { scenario: string }) {
  const { tripId } = useEntryMedia(item.id);
  if (scenario === "Populated") return <EntryAttachments itemId={item.id} />;
  return (
    <EntryAttachments
      itemId={item.id}
      disabled={scenario === "Busy"}
      onDelete={({ id }) => {
        void updateEntryMedia({ data: { tripId, itemId: item.id, edit: { kind: "delete", id } } });
      }}
    />
  );
}

export default {
  title: "Components/Media/Entry attachments",
  args: { scenario: "Populated" },
  argTypes: { scenario: { control: "select", options: ["Populated", "Editable", "Busy"] } },
  render: ({ scenario }) => (
    <MediaStory scenario={scenario}>
      <Files scenario={scenario} />
    </MediaStory>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Entry attachments" };
