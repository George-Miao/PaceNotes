import { Icon } from "@iconify/react";
import calendarIcon from "@iconify-icons/lucide/calendar";
import clockIcon from "@iconify-icons/lucide/clock-3";
import routeIcon from "@iconify-icons/lucide/route";
import warningIcon from "@iconify-icons/lucide/triangle-alert";
import { type CSSProperties, useState } from "react";
import { formatDay } from "~/components/calendar/calendar-coordinates";
import { CalendarTimeGutter, CalendarTrack } from "~/components/calendar/Track";
import { mapEntry } from "~/components/places/map-hover";
import { DayLabel } from "~/components/planner/DayLabel";
import { DayWeather } from "~/components/planner/DayWeather";
import { iconForItem } from "~/components/planner/item-icon";
import { MarkdownPreview } from "~/components/ui/MarkdownPreview";
import type { GooglePlaceView } from "~/features/google/google";
import { type CalendarDayLayout, calendarDayMinutes } from "~/features/trip/calendar-layout";
import { formatTravelDuration, useTripText, useUiLanguage } from "~/features/trip/language";
import type { CalendarStartHour, ItineraryItem } from "~/features/trip/model";
import styles from "./Comparison.module.css";
import type { branchStops } from "./comparison-paths";
import { type ComparisonDay, sharedStops, splitTracks } from "./comparison-schedule";

export function TravelTotal({ minutes }: { minutes: number | null }) {
  const text = useTripText();
  const language = useUiLanguage();
  return (
    <div className={styles.metric}>
      <span role="img" aria-label={text("comparisonTravel")} title={text("comparisonTravel")}>
        <Icon icon={routeIcon} aria-hidden="true" />
      </span>
      <strong>
        {minutes === null
          ? text("comparisonUnknown")
          : minutes === 0
            ? text("comparisonNoTravel")
            : formatTravelDuration(minutes, language)}
      </strong>
    </div>
  );
}

function Notes({ source }: { source: string }) {
  const text = useTripText();
  const [open, setOpen] = useState(false);
  return (
    <details className={styles.notes} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{text("notes")}</summary>
      {open ? <MarkdownPreview source={source} /> : null}
    </details>
  );
}

type Track = CalendarDayLayout<ItineraryItem>;

// Crop empty hours once per day, not once per route. Equal times must line up.
function dayRange(tracks: Track[]) {
  let start = calendarDayMinutes;
  let end = 0;
  for (const { segments, routeGaps, stays } of tracks) {
    for (const segment of segments) {
      start = Math.min(start, segment.startMinute);
      end = Math.max(end, segment.endMinute);
    }
    for (const gap of routeGaps) {
      start = Math.min(start, gap.startMinute);
      end = Math.max(end, gap.startMinute + gap.durationMinutes);
    }
    for (const stay of stays) {
      start = Math.min(start, stay.endMinute - 30);
      end = Math.max(end, stay.endMinute + 15);
    }
  }
  if (start >= end) return null;
  return {
    startMinute: Math.max(0, Math.floor(start / 60) * 60),
    endMinute: Math.min(calendarDayMinutes, Math.ceil(end / 60) * 60),
  };
}

export function DayRow({
  dayIndex,
  pathKeys,
  stops,
  cells,
  tracks,
  calendarStartHour,
  places,
}: {
  dayIndex: number;
  pathKeys: string[];
  stops: ReturnType<typeof branchStops>;
  cells: ComparisonDay[];
  tracks: Track[];
  calendarStartHour: CalendarStartHour;
  places: ReadonlyMap<string, GooglePlaceView>;
}) {
  const language = useUiLanguage();
  const shared = sharedStops(cells, stops.optional);
  const range = dayRange(tracks);
  const { individual, common } = splitTracks(tracks, stops);
  const details = cells.map((data, index) =>
    data.entries.filter(
      ({ item }) =>
        item.type === "note" ||
        (item.type === "lodging" && item.id.endsWith(":end")) ||
        tracks[index]?.overflow.some((entry) => entry.id === item.id),
    ),
  );
  const wide =
    details[0]?.filter(
      ({ item }) =>
        shared.has(item.id) &&
        details.every((entries) => entries.some((e) => e.item.id === item.id)),
    ) ?? [];
  const wideIds = new Set(wide.map(({ item }) => item.id));
  return (
    <>
      <tr>
        <td aria-hidden="true" />
        {cells.map((data, index) => (
          <td key={pathKeys[index]} data-route-column={index}>
            <DayColumn data={data} dayIndex={dayIndex} track={tracks[index]} />
            {details[index]?.map(({ item }) =>
              wideIds.has(item.id) ? null : <CalendarDetail key={item.id} item={item} />,
            )}
          </td>
        ))}
      </tr>
      {wide.length ? (
        <tr>
          <td aria-hidden="true" />
          <td colSpan={cells.length} className={styles.sharedDetails}>
            <div>
              {wide.map(({ item }) => (
                <CalendarDetail key={item.id} item={item} />
              ))}
            </div>
          </td>
        </tr>
      ) : null}
      {range ? (
        <tr
          className={styles.tracks}
          style={
            {
              "--calendar-track-height": `${((range.endMinute - range.startMinute) / 60) * 4}rem`,
            } as CSSProperties
          }
        >
          <td aria-hidden="true">
            <CalendarTimeGutter calendarStartHour={calendarStartHour} range={range} />
          </td>
          <td colSpan={tracks.length}>
            <div
              className={styles.grid}
              style={{ gridTemplateColumns: `repeat(${tracks.length}, minmax(0, 1fr))` }}
            >
              {individual.map((column, index) => (
                <div key={pathKeys[index]} data-route-column={index}>
                  <CalendarTrack
                    column={column}
                    calendarStartHour={calendarStartHour}
                    range={range}
                    places={places}
                    language={language}
                  />
                </div>
              ))}
              {common ? (
                <CalendarTrack
                  shared
                  column={common}
                  calendarStartHour={calendarStartHour}
                  range={range}
                  places={places}
                  language={language}
                />
              ) : null}
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}

function DayColumn({
  data,
  dayIndex,
  track,
}: {
  data: ComparisonDay;
  dayIndex: number;
  track: Track | undefined;
}) {
  const text = useTripText();
  const language = useUiLanguage();
  const unknown = text("comparisonUnknown");
  return (
    <section className={styles.day}>
      <div className={styles.date}>
        <h3>
          <DayLabel date={data.day.date} index={dayIndex}>
            {formatDay(data.day.date, language)}
          </DayLabel>
        </h3>
        <DayWeather date={data.day.date} place={data.weatherPlace} />
      </div>
      {!data.entries.length && !track?.segments.length ? (
        <p className={styles.empty}>
          <Icon icon={calendarIcon} aria-hidden="true" />
          {text("noItems")}
        </p>
      ) : (
        <>
          <div className={styles.metric}>
            <span role="img" aria-label={text("comparisonDepart")} title={text("comparisonDepart")}>
              <Icon icon={clockIcon} aria-hidden="true" />
            </span>
            <strong>{data.departure ?? unknown}</strong>
          </div>
          <TravelTotal minutes={data.travelMinutes} />
          {data.travelMinutes === null ? (
            <p className={styles.warning}>
              <Icon icon={warningIcon} aria-hidden="true" />
              {text("comparisonMissing")}
            </p>
          ) : null}
          {data.entries.map(({ item, warnings }) =>
            warnings?.length ? (
              <p className={styles.warning} key={item.id}>
                <Icon icon={warningIcon} aria-hidden="true" />
                {item.title}: {warnings.join(" ")}
              </p>
            ) : null,
          )}
        </>
      )}
    </section>
  );
}

function CalendarDetail({ item }: { item: ItineraryItem }) {
  const text = useTripText();
  return (
    <div className={styles.calendarDetail} {...mapEntry(item)}>
      <div className={styles.entryHeading}>
        <Icon icon={iconForItem(item)} aria-hidden="true" />
        <span className="sr-only">{text(item.type)}</span>
        <strong>{item.title}</strong>
      </div>
      {item.details ? <Notes source={item.details} /> : null}
    </div>
  );
}
