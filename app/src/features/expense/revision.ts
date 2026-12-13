import type { TripSnapshot } from "../trip/model";

/** A rebase must not overwrite a ledger or settings edit made during the rate lookup. */
export function financialFingerprint(snapshot: TripSnapshot): string {
  return JSON.stringify({
    currency: snapshot.currency,
    startDate: snapshot.startDate,
    endDate: snapshot.endDate,
    timeZone: snapshot.timeZone,
    tripLanguage: snapshot.tripLanguage,
    distanceUnit: snapshot.distanceUnit,
    defaultTravelMode: snapshot.defaultTravelMode,
    calendarStartHour: snapshot.calendarStartHour,
    expenses: Object.entries(snapshot.expenses).sort(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0,
    ),
    settlements: Object.entries(snapshot.settlements).sort(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0,
    ),
  });
}
