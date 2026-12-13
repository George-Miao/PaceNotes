import { useCallback, useEffect, useState } from "react";
import { useTripText } from "~/features/trip/language";
import { getTripMetadata, setPublicItinerary } from "~/features/trip/trip.functions";

export function PublicItinerarySetting({ tripId }: { tripId: string }) {
  const text = useTripText();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const readSetting = useCallback(
    async (signal?: AbortSignal) => {
      setFailed(false);
      setEnabled(null);
      try {
        const trip = await getTripMetadata({ data: { id: tripId }, ...(signal ? { signal } : {}) });
        if (signal?.aborted) return;
        if (trip?.access === "signed-in") setEnabled(trip.publicItinerary);
        else setFailed(true);
      } catch {
        if (!signal?.aborted) setFailed(true);
      }
    },
    [tripId],
  );
  useEffect(() => {
    const controller = new AbortController();
    void readSetting(controller.signal);
    return () => controller.abort();
  }, [readSetting]);

  return (
    <div>
      <label>
        <input
          type="checkbox"
          checked={enabled === true}
          disabled={enabled === null || saving}
          ref={(input) => {
            if (input) input.indeterminate = enabled === null;
          }}
          aria-describedby="public-itinerary-hint"
          onChange={async (event) => {
            const next = event.target.checked;
            setEnabled(next);
            setSaving(true);
            setFailed(false);
            try {
              const saved = await setPublicItinerary({ data: { id: tripId, enabled: next } });
              setEnabled(saved.enabled);
            } catch {
              // The response may have been lost after commit; re-read before showing a value.
              setEnabled(null);
              setFailed(true);
            } finally {
              setSaving(false);
            }
          }}
        />{" "}
        {text("webPublicItinerary")}
      </label>
      <p id="public-itinerary-hint" className="form-note">
        {text("webPublicHint")}
      </p>
      {saving ? <span role="status">{text("settingsSaving")}</span> : null}
      {failed ? (
        <p className="field-error" role="alert">
          {text("settingsSaveFailed")}{" "}
          <button type="button" className="text-button" onClick={() => void readSetting()}>
            {text("retry")}
          </button>
        </p>
      ) : null}
    </div>
  );
}
