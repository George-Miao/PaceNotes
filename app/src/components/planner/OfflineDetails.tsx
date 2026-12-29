import { formatTravelDuration, useTripText, useUiLanguage } from "~/features/trip/language";
import type { TripItem } from "~/features/trip/model";

export function hasOfflineDetails(item: TripItem) {
  return Boolean(
    item.durationMinutes ||
      item.lodging ||
      item.reservation?.provider ||
      item.reservation?.confirmation,
  );
}

export function OfflineDetails({ item }: { item: TripItem }) {
  const text = useTripText();
  const language = useUiLanguage();
  const { lodging, durationMinutes, reservation } = item;
  return (
    <div className="markdown-preview">
      {durationMinutes > 0 && <div>{formatTravelDuration(durationMinutes, language)}</div>}
      {lodging && (
        <div>
          {lodging.startDate} - {lodging.endDate}
        </div>
      )}
      {reservation?.provider && (
        <div>
          <strong>{text("provider")}:</strong> {reservation.provider}
        </div>
      )}
      {reservation?.confirmation && (
        <div>
          <strong>{text("confirmation")}:</strong> {reservation.confirmation}
        </div>
      )}
    </div>
  );
}
