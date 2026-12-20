import type { Meta } from "@storybook/react-vite";
import { ItemVerdict, VerdictBadge } from "~/components/gohan/Verdict";
import { verdictSchema } from "~/features/gohan/model";
import { GohanStory, visit } from "./fixtures";

function Preview({ scenario }: { scenario: string }) {
  if (scenario === "Unrated") return <VerdictBadge verdict={null} />;
  if (scenario === "On itinerary") {
    return (
      <GohanStory scenario={scenario}>
        {() => (
          <span>
            {visit.title} <ItemVerdict item={visit} />
          </span>
        )}
      </GohanStory>
    );
  }
  return (
    <div style={{ display: "flex", gap: "var(--space-2)", flexWrap: "wrap" }}>
      {verdictSchema.options.map((verdict) => (
        <VerdictBadge key={verdict} verdict={verdict} />
      ))}
    </div>
  );
}

export default {
  title: "Components/Gohan/Gohan verdict",
  args: { scenario: "Populated" },
  argTypes: { scenario: { control: "select", options: ["Populated", "Unrated", "On itinerary"] } },
  render: Preview,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Gohan verdict" };
