import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import type { ListingDraft } from "~/components/gohan/ListingForm";
import { PanelSkeleton } from "~/components/gohan/Loading";
import Panel from "~/components/gohan/Panel";
import { type GohanState, gohanDetails } from "~/features/gohan/context";
import { soba } from "../places/fixtures";
import { unlinked } from "./actions";
import { GohanStory } from "./fixtures";

function Restaurant({ gohan, scenario }: { gohan: GohanState; scenario: string }) {
  const [draft, setDraft] = useState<ListingDraft | null>(null);
  const id = scenario === "Unlinked" ? null : soba.placeId;
  const details = id
    ? gohanDetails(gohan, id, gohan.editable)
    : { restaurant: gohan.byId.get(unlinked.id) ?? unlinked, saved: [], canList: false };
  if (gohan.loading || !details) return <PanelSkeleton listing={false} />;
  return (
    <Panel
      key={gohan.generation}
      gohan={gohan}
      details={details}
      placeId={id}
      countryHint="JP"
      editable={gohan.editable}
      draft={draft}
      onDraft={setDraft}
    />
  );
}

export default {
  title: "Components/Gohan/Gohan panel",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "With visits", "Unlinked", "Visitor", "Loading", "Error", "Empty"],
    },
  },
  render: ({ scenario }) => (
    <div style={{ maxWidth: "34rem" }}>
      <GohanStory scenario={scenario}>
        {(gohan) => <Restaurant gohan={gohan} scenario={scenario} />}
      </GohanStory>
    </div>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Gohan panel" };
