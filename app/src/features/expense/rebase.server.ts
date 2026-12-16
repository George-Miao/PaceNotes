import type * as Y from "yjs";
import { applyTripCurrencyChange } from "../collaboration/document";
import type { TripSettings, TripSnapshot } from "../trip/model";
import { conversionFor } from "./exchange.server";
import type { Conversion } from "./model";
import { dateOfPayment } from "./money";
import { financialFingerprint } from "./revision";

const concurrentRates = 4;
type Revaluation = { id: string; conversion: Conversion };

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
  const expenses: Revaluation[] = [];
  const payments: Revaluation[] = [];

  function* requests() {
    let index = 0;
    for (const record of Object.values(before.expenses)) {
      if (!needsRate(record)) continue;
      yield { record, date: record.date, results: expenses, index: index++ };
    }
    index = 0;
    for (const record of Object.values(before.settlements)) {
      if (!needsRate(record)) continue;
      const date = dateOfPayment(record.paidAt, zone);
      yield { record, date, results: payments, index: index++ };
    }
  }

  // Throwing out of for...of closes the shared generator. Other workers can
  // finish their in-flight quotes but cannot start another lookup.
  const pending = requests();
  async function worker() {
    for (const { record, date, results, index } of pending) {
      const conversion = await conversionFor(
        record.amountMinor,
        record.currency,
        currency,
        date ?? record.conversion.observedDate,
      );
      conversion.requestedDate = date;
      results[index] = { id: record.id, conversion };
    }
  }
  await Promise.all(Array.from({ length: concurrentRates }, worker));

  return (document: Y.Doc, current: TripSnapshot) => {
    if (financialFingerprint(current) !== expected) return false;
    applyTripCurrencyChange(document, current, currency, expenses, payments, settings);
    return true;
  };
}
