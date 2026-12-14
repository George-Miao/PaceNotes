import { useCallback, useEffect, useId, useState } from "react";
import { useTripText } from "~/features/trip/language";
import { getTripMetadata } from "~/features/trip/trip.functions";
import styles from "./TripSettingsDialog.module.css";

export function PublicItinerarySetting({
  tripId,
  value,
  onChange,
}: {
  tripId: string;
  value: boolean | "failed" | undefined;
  onChange: (value: boolean | undefined) => void;
}) {
  const text = useTripText();
  const notice = useId();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const failed = loadFailed || value === "failed";
  const unknown = enabled === null || failed;
  const readSetting = useCallback(
    async (signal?: AbortSignal) => {
      setLoadFailed(false);
      setEnabled(null);
      try {
        const trip = await getTripMetadata({ data: { id: tripId }, ...(signal ? { signal } : {}) });
        if (signal?.aborted) return;
        if (trip?.access === "signed-in") setEnabled(trip.publicItinerary);
        else setLoadFailed(true);
      } catch {
        if (!signal?.aborted) setLoadFailed(true);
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
          aria-describedby={notice}
          checked={(value ?? enabled) === true}
          disabled={unknown}
          ref={(input) => {
            if (input) input.indeterminate = unknown;
          }}
          onChange={(event) => {
            const next = event.target.checked;
            onChange(next === enabled ? undefined : next);
          }}
        />{" "}
        {text("webPublicItinerary")}
      </label>
      <p id={notice} className={styles.hint}>
        {text("alternativePublic")}
      </p>
      {failed ? (
        <p className="field-error" role="alert">
          {text("settingsSaveFailed")}{" "}
          <button
            type="button"
            className="text-button"
            onClick={() => {
              onChange(undefined);
              void readSetting();
            }}
          >
            {text("retry")}
          </button>
        </p>
      ) : null}
    </div>
  );
}
