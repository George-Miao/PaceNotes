import type { Meta } from "@storybook/react-vite";
import { MarkdownExcerpt } from "~/components/ui/MarkdownExcerpt";
import { MarkdownPreview } from "~/components/ui/MarkdownPreview";

const notes =
  "**Kyoto Station** at 08:45. Meet by the *north* gate. [Trip details](/)\n\nBring `JR Pass` and ~~cash~~ a transit card.\n\n";
export default {
  title: "Components/Shared UI/Markdown",
  args: { scenario: "Notes" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Notes", "Empty", "Checklist", "Excerpt", "Image", "Long text"],
    },
  },
  render: ({ scenario }) =>
    scenario === "Excerpt" ? (
      <MarkdownExcerpt source={notes} />
    ) : (
      <MarkdownPreview
        source={
          scenario === "Empty"
            ? ""
            : scenario === "Checklist"
              ? "- [x] Reserve seats\n- [ ] Pick up tickets"
              : scenario === "Image"
                ? "![PaceNotes mark](/icon.svg)"
                : scenario === "Long text"
                  ? notes.repeat(12)
                  : notes
        }
      />
    ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Markdown" };
export const Excerpt = { args: { scenario: "Excerpt" } };
