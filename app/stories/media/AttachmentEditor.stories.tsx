import type { Meta } from "@storybook/react-vite";
import { AttachmentEditor } from "~/components/media/AttachmentEditor";
import { item, MediaStory } from "./fixtures";

export default {
  title: "Components/Media/Attachment editor",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Empty", "At limit", "Storage full", "Uploads off"],
    },
  },
  render: ({ scenario }) => (
    <MediaStory scenario={scenario}>
      <AttachmentEditor itemId={item.id} />
    </MediaStory>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Attachment editor" };
