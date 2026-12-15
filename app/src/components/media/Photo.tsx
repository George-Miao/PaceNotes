import { useMemo, useState } from "react";
import type { PlacePhoto } from "~/features/google/google";
import styles from "./Photo.module.css";

type Source = PlacePhoto | string;

// Use one browser resource for the thumbnail, editor and picker. Generating
// another sized URL for the same photo can trigger another paid download.
const photoUrls = new WeakMap<google.maps.places.Photo, string>();

function photoUrl(source: Source) {
  if (typeof source === "string") return source;
  if ("url" in source) return source.url;
  const cached = photoUrls.get(source);
  if (cached) return cached;
  try {
    const url = source.getURI({ maxWidth: 960, maxHeight: 960 });
    photoUrls.set(source, url);
    return url;
  } catch {
    return undefined;
  }
}

export function usePhoto(source: Source | undefined, fallback?: PlacePhoto) {
  const [failed, setFailed] = useState<ReadonlySet<Source>>();
  return useMemo(() => {
    function preview(candidate: Source | undefined) {
      if (!candidate || failed?.has(candidate)) return;
      const src = photoUrl(candidate);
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
          referrerPolicy: photo && !("url" in photo) ? "strict-origin" : "no-referrer",
          onError: () => {
            if (photo && !("url" in photo) && photoUrls.get(photo) === src) photoUrls.delete(photo);
            setFailed((previous) => new Set(previous).add(candidate));
          },
        } as const,
      };
    }
    return preview(source) ?? (fallback !== source ? preview(fallback) : undefined);
  }, [source, fallback, failed]);
}

export function PhotoCredit({ photo }: { photo: PlacePhoto }) {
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
