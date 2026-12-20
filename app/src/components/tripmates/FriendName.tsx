import type { DropdownOption } from "~/components/ui/Dropdown";
import type { Friend } from "~/features/expense/model";
import { useTripText } from "~/features/trip/language";
import { brown550, cyan600, green600, indigo550, purple550, rose575 } from "~/styles/palette";
import styles from "./FriendName.module.css";

// Persisted identity colors, not theme-dependent UI colors.
const colors = [cyan600, purple550, brown550, green600, rose575, indigo550] as const;

export function tripmateColor(index: number): string {
  return colors[index % colors.length] ?? colors[0];
}

export function FriendDot({ color }: { color: string }) {
  return <span className={styles.dot} style={{ backgroundColor: color }} aria-hidden="true" />;
}

export function FriendName({ friend }: { friend: Friend }) {
  const text = useTripText();
  return (
    <span className={styles.name}>
      <FriendDot color={friend.color} />
      <span>
        {friend.name}
        {friend.archived ? <small>{text("expenseArchivedName", { name: "" })}</small> : null}
      </span>
    </span>
  );
}

export function friendDropdownOption(friend: Friend): DropdownOption {
  return {
    value: friend.id,
    label: friend.name,
    icon: <FriendDot color={friend.color} />,
  };
}
