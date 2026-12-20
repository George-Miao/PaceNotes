import type { Meta } from "@storybook/react-vite";
import { Skeleton } from "~/components/ui/Skeleton";
import styles from "./Skeleton.module.css";

export default {
  title: "Components/Shared UI/Skeleton",
  args: { scenario: "Loading" },
  argTypes: { scenario: { control: "select", options: ["Loading", "Compact", "Card"] } },
  render: ({ scenario }) => (
    <div role="status" aria-busy="true" aria-label="Loading places" className={styles.group}>
      {scenario === "Card" && <Skeleton className={styles.image} />}
      <Skeleton className={styles.title} />
      {scenario !== "Compact" && <Skeleton className={styles.detail} />}
    </div>
  ),
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Skeleton" };
