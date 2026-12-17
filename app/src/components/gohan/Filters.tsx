import { useMemo } from "react";
import { Dropdown } from "~/components/ui/Dropdown";
import { useGohan } from "~/features/gohan/context";
import { type RestaurantFilter, verdictSchema } from "~/features/gohan/model";
import { useTripText } from "~/features/trip/language";
import styles from "./Filters.module.css";
import { verdicts } from "./Verdict";

export function Filters({
  filters,
  onChange,
}: {
  filters: RestaurantFilter;
  onChange: (filters: RestaurantFilter) => void;
}) {
  const text = useTripText();
  const catalog = useGohan()?.catalog;
  const genres = useMemo(() => {
    const names = new Set<string>();
    if (catalog) for (const place of catalog.places) if (place.genre) names.add(place.genre);
    return [
      { value: "", label: text("gohanBrowseAny") },
      ...Array.from(names)
        .sort()
        .map((value) => ({ value, label: value })),
    ];
  }, [catalog, text]);

  return (
    <div className={styles.filters}>
      <label className="field">
        <span>{text("gohanBrowseQuery")}</span>
        <input
          type="search"
          maxLength={300}
          value={filters.query ?? ""}
          onChange={(event) => onChange({ ...filters, query: event.target.value })}
        />
      </label>
      <div className="field">
        <span>{text("gohanBrowseGenre")}</span>
        <Dropdown
          compact
          label={text("gohanBrowseGenre")}
          options={genres}
          value={filters.genre ?? ""}
          onChange={(genre) => onChange({ ...filters, genre: genre || undefined })}
        />
      </div>
      <div className="field">
        <span>{text("gohanBrowseVerdict")}</span>
        <Dropdown
          compact
          label={text("gohanBrowseVerdict")}
          options={[
            { value: "", label: text("gohanBrowseAny") },
            ...verdictSchema.options.map((value) => ({
              value,
              label: text(verdicts[value].label),
              icon: verdicts[value].icon,
            })),
          ]}
          value={filters.verdict ?? ""}
          onChange={(next) =>
            onChange({ ...filters, verdict: verdictSchema.options.find((v) => v === next) })
          }
        />
      </div>
      {catalog?.user && (
        <label className={styles.wanted}>
          <input
            type="checkbox"
            checked={filters.wanted ?? false}
            onChange={(event) =>
              onChange({ ...filters, wanted: event.target.checked || undefined })
            }
          />
          {text("gohanBrowseWanted")}
        </label>
      )}
    </div>
  );
}
