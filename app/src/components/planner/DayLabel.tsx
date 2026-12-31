import type { ReactNode } from "react";
import { dayColor, inboxColor } from "~/features/trip/day-colors";
import { useTripText } from "~/features/trip/language";
import styles from "./DayLabel.module.css";

export function DayLabel({
  date,
  index,
  children = date,
}: {
  date: string;
  index: number;
  children?: ReactNode;
}) {
  return (
    <time className={styles.label} dateTime={date}>
      {children}
      <span aria-hidden="true" style={{ backgroundColor: dayColor(index).background }} />
    </time>
  );
}

export function InboxLabel() {
  const text = useTripText();
  return (
    <span className={styles.label}>
      {text("placesToVisit")}
      <span aria-hidden="true" style={{ backgroundColor: inboxColor.background }} />
    </span>
  );
}
