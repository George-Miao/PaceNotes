import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import Picker from "~/components/gohan/Picker";
import { GooglePlacePicker } from "~/components/places/GooglePlacePicker";
import type { GooglePlaceSelection } from "~/features/google/google";
import { GohanStory } from "./fixtures";

function Preview({ scenario }: { scenario: string }) {
  const [selected, setSelected] = useState<{
    place: GooglePlaceSelection;
    link: string | undefined;
  } | null>(null);
  return (
    <div style={{ position: "relative", minHeight: "80dvh", maxWidth: "32rem" }}>
      <GohanStory scenario={scenario} picker>
        {(gohan) => (
          <div hidden={!!gohan.pick}>
            <Picker
              gohan={gohan}
              selected={selected}
              onPick={(place, link) => setSelected({ place, link })}
              onReset={() => setSelected(null)}
            >
              <GooglePlacePicker
                label="Search places in Kyoto"
                onSelect={(place) => setSelected({ place, link: undefined })}
              />
            </Picker>
          </div>
        )}
      </GohanStory>
    </div>
  );
}

export default {
  title: "Components/Gohan/Gohan picker",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Loading", "Empty", "Error", "Visitor"],
    },
  },
  render: Preview,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("tab", { name: /gohan/i }));
  },
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Gohan picker" };
