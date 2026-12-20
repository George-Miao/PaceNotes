import { usePreferredUiLanguage } from "./browser-language";
import { createTripText, useTripText } from "./language";

export function TripLoading() {
  const text = useTripText();
  return (
    <main className="not-found" role="status">
      {text("loadingTrip")}
    </main>
  );
}

export function PageNotFound() {
  const text = createTripText(usePreferredUiLanguage());
  return (
    <main className="not-found">
      <strong>{text("pageNotFound")}</strong>
      <a href="/">{text("webBackHome")}</a>
    </main>
  );
}

export function TripNotFound() {
  const text = createTripText(usePreferredUiLanguage());
  return (
    <main className="not-found">
      <strong>{text("tripNotFound")}</strong>
      <span>{text("tripNotFoundDetail")}</span>
      <a href="/">{text("webBackHome")}</a>
    </main>
  );
}

export function TripLoadError() {
  const text = createTripText(usePreferredUiLanguage());
  return (
    <main className="not-found">
      <strong>{text("tripLoadFailed")}</strong>
      <span>{text("tripLoadFailedDetail")}</span>
      <button type="button" className="text-button" onClick={() => window.location.reload()}>
        {text("retry")}
      </button>
    </main>
  );
}

export function UpdateNotice({
  onDismiss,
  onReload,
}: {
  onDismiss: () => void;
  onReload: () => void;
}) {
  const text = createTripText(usePreferredUiLanguage());
  return (
    <div className="update-toast" role="status">
      <div className="update-toast-copy">
        <strong>{text("updateAvailable")}</strong>
        <span>{text("updateReloadDetail")}</span>
      </div>
      <button type="button" className="ghost-button" onClick={onDismiss}>
        {text("tripmateJoinLater")}
      </button>
      <button type="button" className="primary-button" onClick={onReload}>
        {text("reload")}
      </button>
    </div>
  );
}
