import type * as Y from "yjs";
import { applyTripCurrencyChange } from "../collaboration/document";
import type { TripSettings, TripSnapshot } from "../trip/model";
import { conversionFor } from "./exchange.server";
import { dateOfPayment } from "./money";
import { financialFingerprint } from "./revision";

/** Fetch rates outside the transaction. Only the original ledger can use them. */
export async function prepareCurrencyChange(
  before: TripSnapshot,
  currency: string,
  settings?: TripSettings,
) {
  const expected = financialFingerprint(before);
  const zone = settings?.timeZone ?? before.timeZone;
  const needsRate = (record: { conversion: { stale: boolean } }) =>
    currency !== before.currency || record.conversion.stale;
  const [expenses, payments] = await Promise.all([
    Promise.all(
      Object.values(before.expenses)
        .filter(needsRate)
        .map(async (expense) => {
          const conversion = await conversionFor(
            expense.amountMinor,
            expense.currency,
            currency,
            expense.date ?? expense.conversion.observedDate,
          );
          conversion.requestedDate = expense.date;
          return { id: expense.id, conversion };
        }),
    ),
    Promise.all(
      Object.values(before.settlements)
        .filter(needsRate)
        .map(async (payment) => ({
          id: payment.id,
          conversion: await conversionFor(
            payment.amountMinor,
            payment.currency,
            currency,
            dateOfPayment(payment.paidAt, zone),
          ),
        })),
    ),
  ]);
  return (document: Y.Doc, current: TripSnapshot) => {
    if (financialFingerprint(current) !== expected) return false;
    applyTripCurrencyChange(document, current, currency, expenses, payments, settings);
    return true;
  };
}
