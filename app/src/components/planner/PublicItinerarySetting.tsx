import { useId } from "react";
import { FieldError } from "~/components/ui/FieldError";
import { HelpTooltip } from "~/components/ui/HelpTooltip";
import { useTripText } from "~/features/trip/language";

export function PublicItinerarySetting({
  value,
  saving,
  onChange,
  onRetry,
}: {
  value: boolean | "loading" | "failed";
  saving: boolean;
  onChange: (value: boolean) => void;
  onRetry: () => void;
}) {
  const text = useTripText();
  const description = useId();
  const hint = text("publicItineraryHint");
  const unknown = typeof value !== "boolean";
  return (
    <>
      <div>
        <label>
          <input
            type="checkbox"
            aria-describedby={description}
            checked={value === true}
            disabled={saving || unknown}
            ref={(input) => {
              if (input) input.indeterminate = unknown;
            }}
            onChange={(event) => onChange(event.target.checked)}
          />{" "}
          {text("webPublicItinerary")}
        </label>
        <HelpTooltip label={text("publicItineraryHelp")}>{hint}</HelpTooltip>
        <span id={description} hidden>
          {hint}
        </span>
      </div>
      {saving && <span role="status">{text("settingsSaving")}</span>}
      {value === "failed" && (
        <FieldError>
          {text("sharingUnconfirmed")}{" "}
          <button type="button" className="text-button" onClick={onRetry}>
            {text("retry")}
          </button>
        </FieldError>
      )}
    </>
  );
}
