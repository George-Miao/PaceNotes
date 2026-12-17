import { Dialog } from "@base-ui/react/dialog";
import { Icon } from "@iconify/react";
import trashIcon from "@iconify-icons/lucide/trash-2";
import { useMemo, useRef, useState } from "react";
import { CurrencyDropdown } from "~/components/expenses/CurrencyDropdown";
import { LayerSetting } from "~/components/gohan/LayerSetting";
import { Dropdown, type DropdownOption } from "~/components/ui/Dropdown";
import { Modal } from "~/components/ui/Modal";
import modalStyles from "~/components/ui/Modal.module.css";
import { useGohan } from "~/features/gohan/context";
import { rangeImpact } from "~/features/trip/alternatives";
import { travelModeLabel, useTripText, useUiLanguage } from "~/features/trip/language";
import {
  type CalendarStartHour,
  calendarStartHourOptions,
  type DistanceUnit,
  distanceUnits,
  LocalTimeError,
  type TravelMode,
  type TripLanguage,
  type TripSettings,
  type TripSnapshot,
  travelModes,
  tripLanguages,
  tripSettingsSchema,
} from "~/features/trip/model";
import { addDateDays } from "~/features/trip/temporal";
import { setPublicItinerary } from "~/features/trip/trip.functions";
import { DeleteTripDialog } from "./DeleteTripDialog";
import { iconForTravelMode } from "./item-icon";
import { PublicItinerarySetting } from "./PublicItinerarySetting";
import styles from "./TripSettingsDialog.module.css";

const languageLabels: Record<TripLanguage, string> = {
  en: "English",
  "zh-CN": "简体中文",
  "zh-TW": "繁體中文",
  ja: "日本語",
  de: "Deutsch",
  es: "Español",
  fr: "Français",
  it: "Italiano",
};

export type TripSettingsForm = TripSettings & { timeZone: string; uiLanguage: TripLanguage };
type SettingsFields = TripSettingsForm & { currency: string; gohanLayer: boolean };

export function TripSettingsDialog({
  title,
  signedIn,
  paused,
  snapshot,
  settings,
  currency,
  onCurrencyChange,
  onSave,
  onClose,
}: {
  title: string;
  signedIn: boolean;
  paused: boolean;
  snapshot: TripSnapshot;
  settings: TripSettingsForm;
  currency: string | null;
  onCurrencyChange: (currency: string, settings: TripSettings) => Promise<boolean>;
  onSave: (settings: TripSettingsForm, currencyChanged: boolean) => void;
  onClose: () => void;
}) {
  const publicViewTripId = signedIn ? snapshot.id : null;
  const [deleteOpen, setDeleteOpen] = useState(false);
  const gohan = useGohan();
  const current = {
    ...settings,
    currency: currency ?? "",
    gohanLayer: gohan?.layerEnabled ?? false,
  };
  const [edits, setEdits] = useState<Partial<SettingsFields>>({});
  const [publicChange, setPublicChange] = useState<boolean | "failed">();
  const [baseline, setBaseline] = useState(current);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const language = useUiLanguage();
  const text = useTripText();
  // Untouched fields follow the shared document. Compare edited fields with their first value.
  const { currency: nextCurrency, gohanLayer, ...draft } = { ...current, ...edits };
  const editedKeys = Object.keys(edits) as (keyof SettingsFields)[];
  const settingsChanged = editedKeys.some(
    (key) => key !== "gohanLayer" && edits[key] !== current[key],
  );
  const layerChanged = gohanLayer !== current.gohanLayer;
  const dirty = settingsChanged || layerChanged || typeof publicChange === "boolean";
  const conflict = editedKeys.some(
    (key) => baseline[key] !== current[key] && edits[key] !== current[key],
  );
  const edit = <K extends keyof SettingsFields>(key: K, value: SettingsFields[K]) => {
    if (!Object.hasOwn(edits, key)) {
      setBaseline((previous) => ({ ...previous, [key]: current[key] }));
    }
    setEdits((previous) => {
      const next = { ...previous };
      if (value === current[key]) delete next[key];
      else next[key] = value;
      return next;
    });
    setSaveError(null);
  };
  const parsed = tripSettingsSchema.safeParse(draft);
  const impact = useMemo(() => {
    if (
      !parsed.success ||
      (draft.startDate <= snapshot.startDate && draft.endDate >= snapshot.endDate)
    )
      return null;
    let days = 0;
    for (const { date } of snapshot.days) {
      if (date < draft.startDate || date > draft.endDate) days++;
    }
    return { days, ...rangeImpact(snapshot, draft.startDate, draft.endDate) };
  }, [snapshot, draft.startDate, draft.endDate, parsed.success]);
  const invalidZone =
    !parsed.success && parsed.error.issues.some((issue) => issue.path[0] === "timeZone");
  const canSave = parsed.success && !conflict && !busy && !paused && publicChange !== "failed";
  const modal = useRef<Dialog.Root.Actions>(null);

  return (
    <Modal
      title={text("tripSettings")}
      actionsRef={modal}
      canDismiss={() => !busy && !paused && (!dirty || window.confirm(text("discardTripSettings")))}
      onClose={onClose}
    >
      <form
        className={modalStyles.form}
        inert={busy || paused}
        onSubmit={(event) => {
          event.preventDefault();
          if (!canSave || !parsed.success) return;
          const save = async () => {
            const currencyChanged = Boolean(nextCurrency && nextCurrency !== currency);
            if (
              currencyChanged &&
              currency &&
              !window.confirm(text("settingsCurrencyChangeConfirm", { currency: nextCurrency }))
            )
              return;
            setBusy(true);
            setSaveError(null);
            try {
              if (currencyChanged && !(await onCurrencyChange(nextCurrency, parsed.data))) {
                setSaveError(text("settingsCurrencyChanged"));
                return;
              }
              if (settingsChanged) onSave(draft, currencyChanged);
              if (layerChanged) gohan?.saveLayer(gohanLayer);
              if (publicViewTripId && typeof publicChange === "boolean") {
                try {
                  await setPublicItinerary({
                    data: { id: publicViewTripId, enabled: publicChange },
                  });
                } catch {
                  // A lost response can hide a successful update. Read the setting again on retry.
                  setPublicChange("failed");
                  return;
                }
              }
              modal.current?.close();
            } catch (error) {
              setSaveError(
                error instanceof LocalTimeError
                  ? text(error.offsets ? "zoneTimeConflict" : "missingTime", {
                      date: error.date,
                      time: error.time,
                      zone: error.timeZone,
                    })
                  : text("settingsSaveFailed"),
              );
            } finally {
              setBusy(false);
            }
          };
          void save();
        }}
      >
        <fieldset className="trip-date-range">
          <legend className="sr-only">{text("tripDates")}</legend>
          <label className="field">
            <span>{text("start")}</span>
            <input
              type="date"
              required
              value={draft.startDate}
              min={shiftDate(draft.endDate, -29)}
              max={draft.endDate}
              onChange={(event) => edit("startDate", event.target.value)}
            />
          </label>
          <label className="field">
            <span>{text("end")}</span>
            <input
              type="date"
              required
              value={draft.endDate}
              min={draft.startDate}
              max={shiftDate(draft.startDate, 29)}
              onChange={(event) => edit("endDate", event.target.value)}
            />
          </label>
        </fieldset>
        {impact ? (
          <div role="status" className={styles.impact}>
            <p>{text("settingsDateImpact", { days: impact.days, count: impact.inboxCount })}</p>
            {impact.options.length ? (
              <p>
                <strong>{text("settingsAffectedOptions")}</strong> {impact.options.join(" · ")}
              </p>
            ) : null}
          </div>
        ) : null}
        <label className="field">
          <span>{text("tripTimeZone")}</span>
          <input
            type="text"
            required
            maxLength={100}
            spellCheck={false}
            autoCapitalize="none"
            aria-invalid={invalidZone}
            value={draft.timeZone}
            onChange={(event) => edit("timeZone", event.target.value)}
          />
          {invalidZone ? (
            <span className="field-error" role="alert">
              {text("invalidTimeZone")}
            </span>
          ) : null}
        </label>
        <div className={styles.preferences}>
          <div className="field">
            <span>{text("uiLanguage")}</span>
            <Dropdown
              label={text("uiLanguage")}
              value={draft.uiLanguage}
              options={tripLanguages.map(
                (language): DropdownOption => ({
                  value: language,
                  label: languageLabels[language],
                }),
              )}
              onChange={(value) => edit("uiLanguage", value as TripLanguage)}
            />
          </div>
          <div className="field">
            <span>{text("tripLanguage")}</span>
            <Dropdown
              label={text("tripLanguage")}
              value={draft.tripLanguage ?? ""}
              options={[
                {
                  value: "",
                  label: text("followUiLanguage", {
                    language: languageLabels[draft.uiLanguage],
                  }),
                },
                ...tripLanguages.map((language) => ({
                  value: language,
                  label: languageLabels[language],
                })),
              ]}
              onChange={(value) => edit("tripLanguage", value ? (value as TripLanguage) : null)}
            />
          </div>
          <div className="field">
            <span>{text("distanceUnits")}</span>
            <Dropdown
              label={text("distanceUnits")}
              value={draft.distanceUnit}
              options={distanceUnits.map((unit) => ({
                value: unit,
                label: text(unit === "metric" ? "metricUnits" : "imperialUnits"),
              }))}
              onChange={(value) => edit("distanceUnit", value as DistanceUnit)}
            />
          </div>
          <div className="field">
            <label htmlFor="trip-currency">{text("tripCurrency")}</label>
            <CurrencyDropdown
              id="trip-currency"
              label={text("tripCurrency")}
              value={nextCurrency}
              placeholder={text("settingsChooseCurrency")}
              onChange={(value) => edit("currency", value)}
            />
          </div>
          <div className="field">
            <span>{text("defaultTransport")}</span>
            <Dropdown
              label={text("defaultTransport")}
              value={draft.defaultTravelMode}
              options={travelModes.map((mode) => ({
                value: mode,
                label: travelModeLabel(language, mode),
                icon: <Icon icon={iconForTravelMode(mode)} />,
              }))}
              onChange={(value) => edit("defaultTravelMode", value as TravelMode)}
            />
          </div>
          <div className="field">
            <span>{text("calendarDayStart")}</span>
            <Dropdown
              label={text("calendarDayStart")}
              value={String(draft.calendarStartHour)}
              options={calendarStartHourOptions.map((hour) => ({
                value: String(hour),
                label: `${String(hour).padStart(2, "0")}:00`,
              }))}
              onChange={(value) => edit("calendarStartHour", Number(value) as CalendarStartHour)}
            />
          </div>
        </div>
        {gohan && (
          <LayerSetting checked={gohanLayer} onChange={(enabled) => edit("gohanLayer", enabled)} />
        )}
        {publicViewTripId ? (
          <PublicItinerarySetting
            tripId={publicViewTripId}
            value={publicChange}
            onChange={(value) => {
              setPublicChange(value);
              setSaveError(null);
            }}
          />
        ) : null}
        {conflict || saveError ? (
          <p className="field-error" role="alert">
            {conflict ? text("tripChanged") : saveError}
          </p>
        ) : null}
        <div className={modalStyles.actions}>
          <button
            type="button"
            className={`icon-button danger-icon ${styles.deleteTrip}`}
            aria-label={text("deleteTrip")}
            aria-haspopup="dialog"
            onClick={() => setDeleteOpen(true)}
          >
            <Icon icon={trashIcon} aria-hidden="true" />
          </button>
          <Dialog.Close className="ghost-button">{text("cancel")}</Dialog.Close>
          <button type="submit" className="primary-button" disabled={!canSave}>
            {busy ? text("settingsSaving") : text("saveSettings")}
          </button>
        </div>
      </form>
      {deleteOpen && (
        <DeleteTripDialog tripId={snapshot.id} title={title} onClose={() => setDeleteOpen(false)} />
      )}
    </Modal>
  );
}

function shiftDate(date: string, days: number): string | undefined {
  try {
    return addDateDays(date, days);
  } catch {
    return undefined;
  }
}
