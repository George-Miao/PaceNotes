import type { Meta } from "@storybook/react-vite";
import { ReviewsSkeleton } from "~/components/gohan/Loading";
import styles from "~/components/gohan/Panel.module.css";
import { Reviews } from "~/components/gohan/Reviews";
import { lunch, teaRoom } from "./actions";

function Preview({ scenario }: { scenario: string }) {
  const restaurant =
    scenario === "Empty"
      ? teaRoom
      : scenario === "Without photos"
        ? { ...lunch, reviews: lunch.reviews.map((review) => ({ ...review, photos: [] })) }
        : lunch;
  return (
    <div className={styles.panel} style={{ maxWidth: "32rem" }}>
      {scenario === "Loading" ? <ReviewsSkeleton /> : <Reviews restaurant={restaurant} />}
    </div>
  );
}

export default {
  title: "Components/Gohan/Gohan reviews",
  args: { scenario: "Populated" },
  argTypes: {
    scenario: {
      control: "select",
      options: ["Populated", "Without photos", "Empty", "Loading"],
    },
  },
  render: Preview,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Gohan reviews" };
