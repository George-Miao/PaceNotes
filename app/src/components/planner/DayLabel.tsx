import { dayColor } from "~/features/trip/day-colors";
import styles from "./DayLabel.module.css";

export function DayLabel({
  date,
  index,
  children = date,
}: {
  date: string;
  index: number;
  children?: string | undefined;
}) {
  return (
    <time className={styles.label} dateTime={date}>
      {children}
      <span aria-hidden="true" style={{ backgroundColor: dayColor(index).background }} />
    </time>
  );
}
