import { restaurantForItem, useGohan } from "~/features/gohan/context";
import type { Verdict } from "~/features/gohan/model";
import { useTripText } from "~/features/trip/language";
import type { TripItem } from "~/features/trip/model";
import styles from "./Verdict.module.css";

export const verdicts = {
  must: { icon: "🔥", label: "gohanBrowseMust" },
  ok: { icon: "👌", label: "gohanBrowseOk" },
  filler: { icon: "🍙", label: "gohanBrowseFiller" },
  bad: { icon: "💩", label: "gohanBrowseBad" },
  unrated: { icon: "🍚", label: "gohanBrowseUnrated" },
} as const;

export function VerdictBadge({ verdict }: { verdict: Verdict | null }) {
  const text = useTripText();
  const { icon, label } = verdicts[verdict ?? "unrated"];
  return (
    <span className={styles.badge} data-verdict={verdict}>
      <span aria-hidden="true">{icon}</span>
      {text(label)}
    </span>
  );
}

export function ItemVerdict({ item }: { item: TripItem }) {
  const restaurant = restaurantForItem(useGohan(), item);
  return restaurant ? <VerdictBadge verdict={restaurant.verdict} /> : null;
}
