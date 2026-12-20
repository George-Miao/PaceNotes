import type { Meta } from "@storybook/react-vite";
import { HelpTooltip } from "~/components/ui/HelpTooltip";
import { useTripText } from "~/features/trip/language";

function ExampleHelp() {
  const text = useTripText();
  return (
    <HelpTooltip label={text("publicItineraryHelp")}>{text("publicItineraryHint")}</HelpTooltip>
  );
}

export default {
  title: "Components/Shared UI/Help tooltip",
  render: () => <ExampleHelp />,
} satisfies Meta;

export const Example = { name: "Help tooltip" };
