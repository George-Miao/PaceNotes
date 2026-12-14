import { Icon } from "@iconify/react";
import { Dropdown } from "~/components/ui/Dropdown";
import type { GooglePlaceView } from "~/features/google/google";
import { useTripText } from "~/features/trip/language";
import {
  type Lodging,
  lodgingForDates,
  type Reservation,
  type Transport,
  type TransportMode,
  type TripDay,
  transportModes,
} from "~/features/trip/model";
import { EditorPlaceField } from "./EditorPlaceField";
import styles from "./ItemEditor.module.css";
import { iconForTransportMode } from "./item-icon";

const transportPrimaryTypes = {
  plane: ["airport", "airstrip", "heliport", "international_airport"],
  train: ["train_station", "transit_station", "subway_station"],
  bus: ["bus_station", "bus_stop", "transit_station"],
  ferry: ["ferry_terminal"],
  custom: undefined,
} as const satisfies Record<TransportMode, readonly string[] | undefined>;

export function TransportFields({
  transport,
  places,
  onChange,
}: {
  transport: Transport;
  places: ReadonlyMap<string, GooglePlaceView>;
  onChange: (value: Transport) => void;
}) {
  const text = useTripText();
  return (
    <>
      <div className="field field-wide">
        <span>{text("travelMethod")}</span>
        <Dropdown
          label={text("travelMethod")}
          value={transport.mode}
          options={transportModes.map((mode) => ({
            value: mode,
            label: text(mode),
            icon: <Icon icon={iconForTransportMode(mode)} />,
          }))}
          onChange={(mode) => onChange({ ...transport, mode: mode as Transport["mode"] })}
        />
      </div>
      {transport.mode === "custom" ? (
        <label className="field field-wide">
          <span>{text("customTravelMethod")}</span>
          <input
            maxLength={80}
            value={transport.customMode}
            onChange={(event) => onChange({ ...transport, customMode: event.target.value })}
          />
        </label>
      ) : null}
      <EditorPlaceField
        label={text("from")}
        value={transport.from}
        places={places}
        includedPrimaryTypes={transportPrimaryTypes[transport.mode]}
        optional
        onChange={(from) => onChange({ ...transport, from })}
      />
      <EditorPlaceField
        label={text("to")}
        value={transport.to}
        places={places}
        includedPrimaryTypes={transportPrimaryTypes[transport.mode]}
        optional
        onChange={(to) => onChange({ ...transport, to })}
      />
    </>
  );
}

export function ReservationFields({
  value,
  onChange,
}: {
  value: Reservation | null;
  onChange: (value: Reservation) => void;
}) {
  const text = useTripText();
  const reservation = value ?? { provider: "", confirmation: "" };
  return (
    <fieldset className="field-group field-wide">
      <legend>{text("reservation")}</legend>
      <label className="field">
        <span>{text("provider")}</span>
        <input
          value={reservation.provider}
          maxLength={200}
          onChange={(event) => onChange({ ...reservation, provider: event.target.value })}
        />
      </label>
      <label className="field">
        <span>{text("confirmation")}</span>
        <input
          value={reservation.confirmation}
          maxLength={200}
          onChange={(event) => onChange({ ...reservation, confirmation: event.target.value })}
        />
      </label>
    </fieldset>
  );
}

export function LodgingFields({
  value,
  days,
  editDate,
  onChange,
}: {
  value: Lodging | null;
  days: TripDay[];
  editDate: string | null;
  onChange: (value: Lodging) => void;
}) {
  const text = useTripText();
  const lodging = value ?? lodgingForDates(days[0]?.date ?? "", days.at(-1)?.date ?? "");
  return (
    <div className={`${styles.stayFields} field-wide`}>
      {editDate && lodging.leaveTimes[editDate] ? (
        <label className="field field-wide">
          <span>{text("leaveAt")}</span>
          <input
            type="time"
            required
            value={lodging.leaveTimes[editDate]}
            onChange={(event) => {
              if (!event.target.value) return;
              onChange({
                ...lodging,
                leaveTimes: { ...lodging.leaveTimes, [editDate]: event.target.value },
              });
            }}
          />
        </label>
      ) : null}
      <label className="field">
        <span>{text("checkInDate")}</span>
        <input
          type="date"
          value={lodging.startDate}
          onChange={(event) =>
            onChange(lodgingForDates(event.target.value, lodging.endDate, lodging.leaveTimes))
          }
        />
      </label>
      <label className="field">
        <span>{text("checkOutDate")}</span>
        <input
          type="date"
          value={lodging.endDate}
          onChange={(event) =>
            onChange(lodgingForDates(lodging.startDate, event.target.value, lodging.leaveTimes))
          }
        />
      </label>
    </div>
  );
}
