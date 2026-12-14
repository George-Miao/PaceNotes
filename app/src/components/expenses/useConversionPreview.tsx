import { type ReactNode, useEffect, useState } from "react";
import { convertExpense } from "~/features/expense/exchange.functions";
import type { Expense } from "~/features/expense/model";
import { revalueAtRate } from "~/features/expense/money";
import { useTripText } from "~/features/trip/language";
import { MoneyDisplay } from "./helpers";

export function useConversionPreview(
  expense: Expense | null,
  amount: number | null,
  source: string,
  currency: string,
  conversionDate: string | null,
): ReactNode {
  const text = useTripText();
  const previewKey =
    amount !== null && amount > 0 ? `${amount}:${source}:${currency}:${conversionDate ?? ""}` : "";
  const storedRate =
    expense &&
    !expense.conversion.stale &&
    expense.currency === source &&
    expense.date === conversionDate
      ? expense.conversion.rate
      : null;
  const [ratePreview, setRatePreview] = useState<{
    key: string;
    amountMinor: number | null;
  } | null>(null);
  useEffect(() => {
    if (!previewKey || amount === null || source === currency || storedRate !== null) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void convertExpense(amount, source, currency, conversionDate)
        .then((result) => {
          if (active) setRatePreview({ key: previewKey, amountMinor: result.amountMinor });
        })
        .catch(() => {
          if (active) setRatePreview({ key: previewKey, amountMinor: null });
        });
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [amount, conversionDate, currency, source, previewKey, storedRate]);
  let previewMinor = source === currency ? amount : null;
  if (amount !== null && amount > 0 && storedRate !== null) {
    try {
      previewMinor = revalueAtRate(amount, source, currency, storedRate);
    } catch {
      previewMinor = null;
    }
  } else if (ratePreview?.key === previewKey) {
    previewMinor = ratePreview.amountMinor;
  }
  let conversionPreview: ReactNode = null;
  if (amount !== null && amount > 0) {
    if (previewMinor !== null) {
      conversionPreview = <MoneyDisplay amountMinor={previewMinor} currency={currency} />;
    } else if (ratePreview?.key === previewKey) {
      conversionPreview = text("expenseRateUnavailable");
    } else {
      conversionPreview = (
        <>
          <span className="spinner" aria-hidden="true" />
          <span className="sr-only">{text("expenseConverting")}</span>
        </>
      );
    }
  }
  return conversionPreview;
}
