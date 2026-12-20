import { Icon } from "@iconify/react";
import { expenseCategories } from "~/features/expense/model";
import { categoryTotals } from "~/features/expense/money";
import { useAmountVisibility } from "~/features/expense/visibility";
import { useTripText } from "~/features/trip/language";
import type { TripSnapshot } from "~/features/trip/model";
import { categoryIcons, categoryLabel, MoneyDisplay } from "./helpers";
import styles from "./SpendingByCategory.module.css";

export function SpendingByCategory({
  snapshot,
  currency,
  stale,
}: {
  snapshot: TripSnapshot;
  currency: string;
  stale: boolean;
}) {
  const text = useTripText();
  const { visible } = useAmountVisibility();
  if (stale)
    return (
      <p role="status" className={styles.pending}>
        {text("expenseRatesRefreshing")}
      </p>
    );

  // Never reveal relative spending through the chart when amounts are masked.
  const totals = visible ? categoryTotals(snapshot) : null;
  const largest = totals ? Math.max(...Object.values(totals)) : 0;
  return (
    <dl className={styles.totals}>
      {expenseCategories.map((category) => {
        const amount = totals?.[category] ?? 0;
        return (
          <div key={category}>
            <dt>
              <Icon icon={categoryIcons[category]} aria-hidden="true" />
              {categoryLabel(category, text)}
            </dt>
            <dd>
              <MoneyDisplay amountMinor={amount} currency={currency} />
              {largest > 0 && (
                <span aria-hidden="true" className={styles.track}>
                  <span style={{ width: `${(amount / largest) * 100}%` }} />
                </span>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
