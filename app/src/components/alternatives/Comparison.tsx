import { Dialog } from "@base-ui/react/dialog";
import { Icon } from "@iconify/react";
import eyeIcon from "@iconify-icons/lucide/eye";
import eyeOffIcon from "@iconify-icons/lucide/eye-off";
import xIcon from "@iconify-icons/lucide/x";
import { lazy, memo, Suspense, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { placeReferences } from "~/components/planner/planner-routes";
import { MarkdownPreview } from "~/components/ui/MarkdownPreview";
import modal from "~/components/ui/Modal.module.css";
import type { GooglePlaceView } from "~/features/google/google";
import { useGooglePlaceViews } from "~/features/google/use-place-views";
import {
  activeChoices,
  choiceDays,
  projectItems,
  type TripChoice,
} from "~/features/trip/alternatives";
import { buildCalendarLayout } from "~/features/trip/calendar-layout";
import { buildDayPlans, type DayPlan, routeEntries } from "~/features/trip/day-plan";
import { useTripLanguage, useTripText, useUiLanguage } from "~/features/trip/language";
import type { CalendarStartHour, ItineraryItem, TripDay } from "~/features/trip/model";
import { useComparisonRoutes } from "./alternative-routes";
import styles from "./Comparison.module.css";
import { DayRow, TravelTotal } from "./ComparisonDay";
import { type AlternativeActions, SelectRoute } from "./Controls";
import { branchStops, comparisonDayIds, comparisonPaths, routeBatchSize } from "./comparison-paths";
import { comparisonSchedule } from "./comparison-schedule";

const TripMap = lazy(() =>
  import("~/components/places/TripMap").then(({ TripMap }) => ({ default: TripMap })),
);

type Props = {
  stacked: boolean;
  actions: AlternativeActions;
  choiceId: string;
  items: ItineraryItem[];
  days: TripDay[];
  timeZone: string;
  calendarStartHour: CalendarStartHour;
  onPreview: (optionIds: string[], places: ReadonlyMap<string, GooglePlaceView>) => void;
  close: () => void;
  anonymous?: boolean;
};

export default function AlternativeComparison(props: Props) {
  const text = useTripText();
  const choice = props.actions.choices.find((choice) => choice.id === props.choiceId);
  return (
    <Dialog.Root
      defaultOpen
      onOpenChangeComplete={(open) => {
        if (!open) props.close();
      }}
    >
      <Dialog.Portal className={modal.portal}>
        <Dialog.Backdrop forceRender className={modal.backdrop} />
        <Dialog.Popup
          render={(props, state) => <div {...props} inert={!state.open} />}
          data-map-scope
          aria-modal="true"
          className={`${modal.modal} ${styles.dialog}`}
        >
          <header className={modal.header}>
            <div>
              <Dialog.Title>{text("alternativeCompare")}</Dialog.Title>
              <Dialog.Description className={styles.description}>
                {choice ? `${choice.name} · ${props.timeZone}` : text("tripChanged")}
              </Dialog.Description>
            </div>
            <Dialog.Close className="icon-button" aria-label={text("closeDialog")}>
              <Icon icon={xIcon} aria-hidden="true" />
            </Dialog.Close>
          </header>
          {choice ? <Comparison key={choice.id} {...props} choice={choice} /> : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Comparison({
  stacked,
  actions,
  choice,
  items,
  days,
  timeZone,
  calendarStartHour,
  onPreview,
  anonymous = !actions.change,
}: Props & { choice: TripChoice }) {
  const text = useTripText();
  const { choices, displayed, change } = actions;
  // Keep the same columns under the pointer when the editor confirms a route.
  const [pinned] = useState(displayed);
  const [limit, setLimit] = useState(routeBatchSize);
  const [hiddenPaths, setHiddenPaths] = useState(() => new Set<string>());
  const [highlighted, setHighlighted] = useState<number | null>(null);
  const table = useRef<HTMLTableElement>(null);
  const { paths: columns, more } = useMemo(
    () => comparisonPaths(choices, pinned, choice, limit),
    [choices, pinned, choice, limit],
  );
  const stops = useMemo(() => branchStops(choices, choice.id), [choices, choice.id]);
  const showing = useMemo(
    () =>
      activeChoices(choices, displayed).includes(choice)
        ? columns.findIndex((path) =>
            path.steps.every(({ choice, option }) => displayed[choice.id] === option.id),
          )
        : -1,
    [choices, displayed, choice, columns],
  );
  const pathKeys = useMemo(
    () => columns.map(({ steps }) => JSON.stringify(steps.map(({ option }) => option.id))),
    [columns],
  );
  const hidden = useMemo(() => {
    const indices = new Set<number>();
    for (const [index, key] of pathKeys.entries()) if (hiddenPaths.has(key)) indices.add(index);
    return indices;
  }, [pathKeys, hiddenPaths]);
  function toggleRoute(index: number) {
    const key = pathKeys[index];
    if (key === undefined) return;
    setHiddenPaths((previous) => {
      const next = new Set(previous);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }
  const schedules = useMemo(
    () => columns.map(({ selection }) => projectItems(items, choices, selection)),
    [columns, items, choices],
  );
  const paths = useMemo(
    () => schedules.map((schedule) => buildDayPlans(schedule, days, calendarStartHour)),
    [schedules, days, calendarStartHour],
  );
  const dayIds = useMemo(
    () => comparisonDayIds(paths, choiceDays(choices, choice.id)),
    [paths, choices, choice.id],
  );
  // Use the rendered columns, not every option in the branch. Include borrowed
  // overnight stops even when the preceding day has no comparison row.
  const placeIds = useMemo(() => {
    const included = new Set(dayIds);
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const path of paths) {
      for (const [index, plan] of path.entries()) {
        if (!included.has(plan.day.id)) continue;
        for (const { item } of routeEntries(path[index - 1], plan).entries) {
          if (seen.has(item.id)) continue;
          seen.add(item.id);
          ids.push(...placeReferences(item));
        }
      }
    }
    return ids;
  }, [paths, dayIds]);
  const { places } = useGooglePlaceViews(placeIds, useTripLanguage());
  // The main map only needs to refresh its cached overlays when this dialog closes.
  const remember = useEffectEvent(() => {
    if (!places.size) return;
    const options = new Set<string>();
    for (const { selection } of columns)
      for (const choice of activeChoices(choices, selection))
        options.add(selection[choice.id] ?? choice.selectedId);
    onPreview([...options], places);
  });
  useEffect(() => () => remember(), []);
  const { routes, mapProps, hasMap } = useComparisonRoutes({
    paths,
    dayIds,
    current: Math.max(0, showing),
    hidden,
    highlighted,
    places,
    days,
    timeZone,
    anonymous,
  });

  return (
    <>
      <div className={styles.overview}>
        {hasMap ? (
          <div className={styles.map}>
            <Suspense fallback={<span className="spinner" />}>
              <TripMap {...mapProps} stacked={stacked} />
            </Suspense>
          </div>
        ) : routes.some((route) => route.missing.size > 0) ? (
          <p role="status">{text("mapUnavailable")}</p>
        ) : null}
        <ul className={styles.legend} aria-label={text("comparisonLegend")}>
          {routes.map(({ color, matches }, index) => {
            // Coincident routes use the same polyline and swatch. Keep each schedule reachable.
            if (matches.some((other) => other < index)) return null;
            return (
              <li key={pathKeys[index]}>
                <span className={styles.swatch} style={{ backgroundColor: color }} />
                {[index, ...matches].map((column) => {
                  const path = columns[column];
                  if (!path) return null;
                  return (
                    <button
                      type="button"
                      key={path.number}
                      className="ghost-button"
                      title={path.steps.map(({ option }) => option.name).join(" / ")}
                      data-hidden={hidden.has(column) || undefined}
                      onClick={() =>
                        table.current?.tHead?.rows[0]?.cells[column + 1]?.scrollIntoView({
                          inline: "start",
                          block: "nearest",
                        })
                      }
                    >
                      {text("comparisonRoute", { number: path.number })}
                    </button>
                  );
                })}
              </li>
            );
          })}
        </ul>
        {columns.length > 1 ? <p className={styles.hint}>{text("comparisonScroll")}</p> : null}
      </div>
      <div
        className={styles.viewport}
        onScroll={
          more
            ? (event) => {
                const { scrollLeft, clientWidth, scrollWidth } = event.currentTarget;
                if (scrollLeft + 2 * clientWidth >= scrollWidth) setLimit(limit + routeBatchSize);
              }
            : undefined
        }
      >
        <table
          className={styles.table}
          ref={table}
          aria-label={choice.name}
          style={{
            minWidth: `calc(var(--gutter) + ${columns.length} * min(16rem, 80vw))`,
          }}
          onPointerOver={(event) => {
            if (event.pointerType === "touch" || !(event.target instanceof Element)) return;
            const cell = event.target.closest<HTMLElement>("[data-route-column]");
            setHighlighted(cell ? Number(cell.dataset.routeColumn) : null);
          }}
          onPointerLeave={() => setHighlighted(null)}
        >
          <thead>
            <tr>
              <td aria-hidden="true" />
              {columns.map((path, index) => {
                const visible = !hidden.has(index);
                const label = text("comparisonShowOnMap", { number: path.number });
                return (
                  <th scope="col" key={pathKeys[index]} data-route-column={index}>
                    <div className={styles.heading}>
                      <span
                        className={styles.swatch}
                        style={{ backgroundColor: routes[index]?.color }}
                      />
                      <strong>{text("comparisonRoute", { number: path.number })}</strong>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={label}
                        title={label}
                        aria-pressed={visible}
                        disabled={!hasMap}
                        onClick={() => toggleRoute(index)}
                      >
                        <Icon icon={visible ? eyeIcon : eyeOffIcon} aria-hidden="true" />
                      </button>
                      {change ? (
                        <SelectRoute
                          number={path.number}
                          selected={path.selected}
                          onSelect={() =>
                            change({
                              kind: "select",
                              optionIds: path.steps.map(({ option }) => option.id),
                            })
                          }
                        />
                      ) : null}
                    </div>
                    <div className={styles.selected}>
                      {[
                        index === showing ? text("alternativeShowing") : null,
                        path.selected ? text("alternativeSelected") : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <ScheduleRows
            choiceId={choice.id}
            variants={columns}
            stops={stops}
            pathKeys={pathKeys}
            paths={paths}
            schedules={schedules}
            routes={routes}
            dayIds={dayIds}
            days={days}
            calendarStartHour={calendarStartHour}
            timeZone={timeZone}
            places={places}
          />
        </table>
      </div>
    </>
  );
}

type ScheduleProps = Pick<Props, "choiceId" | "days" | "calendarStartHour" | "timeZone"> & {
  places: ReadonlyMap<string, GooglePlaceView>;
  variants: ReturnType<typeof comparisonPaths>["paths"];
  stops: ReturnType<typeof branchStops>;
  pathKeys: string[];
  paths: DayPlan[][];
  schedules: ItineraryItem[][];
  routes: ReturnType<typeof useComparisonRoutes>["routes"];
  dayIds: string[];
};

const ScheduleRows = memo(function ScheduleRows({
  choiceId,
  variants,
  stops,
  pathKeys,
  paths,
  schedules,
  routes,
  dayIds,
  days,
  calendarStartHour,
  timeZone,
  places,
}: ScheduleProps) {
  const language = useUiLanguage();
  const columns = useMemo(
    () =>
      routes.map((route, index) =>
        comparisonSchedule(paths[index] ?? [], dayIds, route, {
          language,
          places,
          timeZone,
          calendarStartHour,
        }),
      ),
    [routes, paths, dayIds, language, places, timeZone, calendarStartHour],
  );
  const layouts = useMemo(
    () =>
      routes.map((route, index) =>
        buildCalendarLayout(days, schedules[index] ?? [], route.legs, calendarStartHour),
      ),
    [routes, days, schedules, calendarStartHour],
  );
  return (
    <tbody>
      <tr>
        <td aria-hidden="true" />
        {variants.map((path, index) => (
          <td key={pathKeys[index]} data-route-column={index}>
            {dayIds.length > 1 ? <TravelTotal minutes={columns[index]?.total ?? null} /> : null}
            {path.steps.map(({ choice: step, option }) => (
              <div className={styles.option} key={step.id}>
                {step.id !== choiceId ? <span>{step.name}</span> : null}
                <strong>{option.name}</strong>
                {option.note ? (
                  <div className={styles.notes}>
                    <MarkdownPreview source={option.note} />
                  </div>
                ) : null}
              </div>
            ))}
          </td>
        ))}
      </tr>
      {dayIds.map((id, index) => {
        const dayIndex = days.findIndex((day) => day.id === id);
        return (
          <DayRow
            key={id}
            dayIndex={dayIndex}
            pathKeys={pathKeys}
            stops={stops}
            cells={columns.flatMap((column) => column.days[index] ?? [])}
            tracks={layouts.flatMap((layout) => layout[dayIndex] ?? [])}
            calendarStartHour={calendarStartHour}
            places={places}
          />
        );
      })}
    </tbody>
  );
});
