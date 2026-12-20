import type { Meta } from "@storybook/react-vite";
import styles from "~/components/gohan/Panel.module.css";
import { Visits } from "~/components/gohan/Visits";
import { lunch, unlinked } from "./actions";
import { GohanStory } from "./fixtures";

export default {
  title: "Components/Gohan/Gohan visits",
  args: { scenario: "Populated" },
  argTypes: { scenario: { control: "select", options: ["Populated", "Empty", "Unlinked"] } },
  render: ({ scenario }) => (
    <GohanStory scenario={scenario === "Populated" ? "With visits" : scenario}>
      {(gohan) => (
        <div className={styles.panel} style={{ maxWidth: "32rem" }}>
          <Visits
            gohan={gohan}
            restaurant={scenario === "Unlinked" ? unlinked : lunch}
            placeId={null}
            editable
            editor={null}
          />
        </div>
      )}
    </GohanStory>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Gohan visits" };
