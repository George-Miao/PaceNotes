import { Dialog } from "@base-ui/react/dialog";
import { useLoaderData } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { FieldError } from "~/components/ui/FieldError";
import { Modal } from "~/components/ui/Modal";
import styles from "~/components/ui/Modal.module.css";
import type { GooglePlaceView } from "~/features/google/google";
import { downloadMap, TileAccessError } from "~/features/google/tiles";
import { offlineKey } from "~/features/offline/key";
import { maxMapBytes } from "~/features/offline/map";
import { offlineMapStatus, saveOfflineMap } from "~/features/offline/storage";
import { useTripLanguage, useTripText } from "~/features/trip/language";

type Progress = { done: number; total: number };
type Failure =
  | "mapDownloadFailed"
  | "mapStorageFailed"
  | "mapAccessDenied"
  | "somePlacesUnavailable";

export function MapDownloadDialog({
  saved,
  busy,
  progress,
  failure,
  onDownload,
  onRemove,
  onCancel,
  onClose,
}: {
  saved: boolean;
  busy: boolean;
  progress: Progress | null;
  failure: Failure | null;
  onDownload: () => void;
  onRemove: () => void;
  onCancel?: () => void;
  onClose: () => void;
}) {
  const text = useTripText();
  return (
    <Modal
      title={text("offlineMap")}
      onClose={onClose}
      canDismiss={() => {
        onCancel?.();
        return true;
      }}
    >
      <p>{text("mapDownloadHint", { size: maxMapBytes / 1024 / 1024 })}</p>
      {progress ? (
        <div role="status">
          {progress.total ? (
            text("mapDownloading", progress)
          ) : (
            <>
              <span className="spinner" aria-hidden="true" /> {text("downloadMap")}
            </>
          )}
        </div>
      ) : saved ? (
        <div role="status">{text("mapSaved")}</div>
      ) : null}
      {failure && <FieldError>{text(failure)}</FieldError>}
      <div className={styles.actions}>
        {progress ? (
          <Dialog.Close className="ghost-button">{text("cancel")}</Dialog.Close>
        ) : (
          <>
            {saved && (
              <button type="button" className="ghost-button" disabled={busy} onClick={onRemove}>
                {text("removeMap")}
              </button>
            )}
            <button
              type="button"
              className="primary-button"
              disabled={busy || failure === "somePlacesUnavailable"}
              onClick={onDownload}
            >
              {text(saved ? "refreshMap" : "downloadMap")}
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}

export default function MapDownload({
  tripId,
  places,
  signedIn,
  onClose,
}: {
  tripId: string;
  places: GooglePlaceView[];
  signedIn: boolean;
  onClose: () => void;
}) {
  const { googleMapsApiKey } = useLoaderData({ from: "__root__" });
  const language = useTripLanguage();
  const [state, setState] = useState<Awaited<ReturnType<typeof offlineMapStatus>>>();
  const [progress, setProgress] = useState<Progress | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const job = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [key] = useState(offlineKey);
  useEffect(() => {
    if (Boolean(key) === signedIn) void offlineMapStatus(tripId, key).then(setState);
    else setState("unavailable");
    return () => job.current?.abort();
  }, [tripId, key, signedIn]);

  const update = async (action: "download" | "remove") => {
    if (job.current) return;
    const controller = new AbortController();
    job.current = controller;
    setBusy(true);
    if (action === "download") setProgress({ done: 0, total: 0 });
    const { signal } = controller;
    setFailure(null);
    try {
      if (key !== offlineKey()) return setState("unavailable");
      const map =
        action === "download"
          ? await downloadMap(googleMapsApiKey, places, language, signal, (done, total) => {
              if (!signal.aborted) setProgress({ done, total });
            })
          : null;
      if (signal.aborted) return;
      if (key !== offlineKey() || !(await saveOfflineMap(tripId, key, map, signal))) {
        setFailure("mapStorageFailed");
        return;
      }
      setState(map ? "saved" : "ready");
    } catch (error) {
      if (!signal.aborted)
        setFailure(error instanceof TileAccessError ? "mapAccessDenied" : "mapDownloadFailed");
    } finally {
      job.current = null;
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <MapDownloadDialog
      saved={state === "saved"}
      busy={!state || state === "unavailable" || busy}
      failure={
        state === "unavailable"
          ? "mapStorageFailed"
          : !places.length
            ? "somePlacesUnavailable"
            : failure
      }
      progress={progress}
      onDownload={() => void update("download")}
      onRemove={() => void update("remove")}
      onCancel={() => job.current?.abort()}
      onClose={onClose}
    />
  );
}
