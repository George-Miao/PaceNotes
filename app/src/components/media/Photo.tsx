import { useMemo, useState } from "react";
import styles from "./Photo.module.css";

type Source = google.maps.places.Photo | string;

function photoUrl(source: Source, size: number) {
  if (typeof source === "string") return source;
  try {
    return source.getURI({ maxWidth: size, maxHeight: size });
  } catch {
    return undefined;
  }
}

export function usePhoto(
  source: Source | undefined,
  size: number,
  fallback?: google.maps.places.Photo,
) {
  const [failed, setFailed] = useState<ReadonlySet<Source>>();
  return useMemo(() => {
    function preview(candidate: Source | undefined) {
      if (!candidate || failed?.has(candidate)) return;
      const src = photoUrl(candidate, size);
      if (!src) return;
      const photo = typeof candidate === "string" ? undefined : candidate;
      return {
        photo,
        image: {
          src,
          loading: "lazy",
          decoding: "async",
          draggable: false,
          // Send only the site origin for Google's restricted browser key.
          referrerPolicy: photo ? "strict-origin" : "no-referrer",
          onError: () => setFailed((previous) => new Set(previous).add(candidate)),
        } as const,
      };
    }
    return preview(source) ?? (fallback !== source ? preview(fallback) : undefined);
  }, [source, size, fallback, failed]);
}

export function PhotoCredit({ photo }: { photo: google.maps.places.Photo }) {
  if (!photo.authorAttributions.length) return null;
  return (
    <span className={styles.credit}>
      {photo.authorAttributions.map(({ displayName, uri }) =>
        uri?.startsWith("https://") ? (
          <a key={uri} href={uri} target="_blank" rel="noreferrer" draggable={false} dir="auto">
            {displayName}
          </a>
        ) : (
          <span key={displayName} dir="auto">
            {displayName}
          </span>
        ),
      )}
    </span>
  );
}
