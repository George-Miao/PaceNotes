import { Icon } from "@iconify/react";
import copyIcon from "@iconify-icons/lucide/copy";
import trashIcon from "@iconify-icons/lucide/trash-2";
import { useCallback, useState } from "react";
import { useTripTitle } from "~/features/google/use-trip-title";
import { useTripText, useUiLanguage } from "~/features/trip/language";
import type { RecentTrip } from "./recent-trips";

export default function RecentTripCard({
  trip,
  onCopy,
  onForget,
  onDelete,
}: {
  trip: RecentTrip;
  onCopy: (href: string) => Promise<void>;
  onForget: (id: string) => void;
  onDelete: (trip: RecentTrip, displayTitle: string) => Promise<void>;
}) {
  const text = useTripText();
  const language = useUiLanguage();
  const [visible, setVisible] = useState(false);
  const observe = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      setVisible(true);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const title = useTripTitle(
    trip.title,
    visible ? (trip.destinationPlaceId ?? "") : "",
    language,
    trip.id,
  );
  return (
    <article ref={!trip.title && trip.destinationPlaceId && !visible ? observe : undefined}>
      <a href={trip.href}>
        <strong>{title}</strong>
        <span>
          {text("webOpened", {
            date: new Date(trip.openedAt).toLocaleDateString(language, { dateStyle: "medium" }),
          })}
        </span>
      </a>
      <button
        type="button"
        className="icon-button"
        aria-label={text("webCopyTrip", { title })}
        onClick={() => onCopy(trip.href)}
      >
        <Icon icon={copyIcon} />
      </button>
      <button type="button" className="ghost-button" onClick={() => onForget(trip.id)}>
        {text("webForget")}
      </button>
      <button
        type="button"
        className="icon-button danger-icon"
        aria-label={text("deleteItem", { title })}
        onClick={() => onDelete(trip, title)}
      >
        <Icon icon={trashIcon} />
      </button>
    </article>
  );
}
