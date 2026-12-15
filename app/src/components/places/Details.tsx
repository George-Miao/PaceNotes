import { useEffect, useRef, useState } from "react";
import { loadPlacesLibrary } from "~/features/google/google";
import { languageTag, useTripLanguage, useTripText } from "~/features/trip/language";
import type { TripLanguage } from "~/features/trip/model";

export function PlaceDetails({ placeId }: { placeId: string }) {
  const language = useTripLanguage();
  const [attempt, setAttempt] = useState(0);
  return (
    <PlaceDetailsContent
      key={`${placeId}:${language}:${attempt}`}
      language={language}
      placeId={placeId}
      onRetry={() => setAttempt((value) => value + 1)}
    />
  );
}

function PlaceDetailsContent({
  placeId,
  language,
  onRetry,
}: {
  placeId: string;
  language: TripLanguage;
  onRetry: () => void;
}) {
  const text = useTripText();
  const hostRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let details: HTMLElement | undefined;
    const load = async () => {
      try {
        const { Place, PlaceDetailsElement } = await loadPlacesLibrary(language);
        if (signal.aborted || !hostRef.current) return;
        details = new PlaceDetailsElement();
        details.className = "google-place-details";
        const request = document.createElement("gmp-place-details-place-request");
        request.place = new Place({ id: placeId, requestedLanguage: languageTag(language) });
        const content = document.createElement("gmp-place-content-config");
        const media = document.createElement("gmp-place-media");
        media.setAttribute("lightbox-preferred", "");
        content.append(
          media,
          document.createElement("gmp-place-address"),
          document.createElement("gmp-place-type"),
          document.createElement("gmp-place-open-now-status"),
          document.createElement("gmp-place-opening-hours"),
          document.createElement("gmp-place-website"),
          document.createElement("gmp-place-phone-number"),
          document.createElement("gmp-place-rating"),
          document.createElement("gmp-place-summary"),
          document.createElement("gmp-place-reviews"),
          document.createElement("gmp-place-attribution"),
        );
        details.append(request, content);
        details.addEventListener("gmp-load", () => setStatus("ready"), { signal });
        details.addEventListener("gmp-error", () => setStatus("error"), { signal });
        hostRef.current.replaceChildren(details);
      } catch {
        if (!signal.aborted) setStatus("error");
      }
    };
    void load();
    return () => {
      controller.abort();
      details?.remove();
    };
  }, [placeId, language]);

  return (
    <div className="place-details-shell">
      {status === "loading" ? (
        <p className="place-details-status" role="status">
          {text("loadingPlaceDetails")}
        </p>
      ) : null}
      <div ref={hostRef} hidden={status === "error"} />
      {status === "error" ? (
        <div className="inline-error">
          <span>{text("placeDetailsUnavailable")}</span>
          <button type="button" onClick={onRetry}>
            {text("retry")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
