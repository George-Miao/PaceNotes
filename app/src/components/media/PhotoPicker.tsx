import { Icon } from "@iconify/react";
import checkIcon from "@iconify-icons/lucide/check";
import uploadIcon from "@iconify-icons/lucide/upload";
import { useRef, useState } from "react";
import { Skeleton } from "~/components/ui/Skeleton";
import type { PlacePhoto } from "~/features/google/google";
import { choosePhoto, uploadMedia } from "~/features/media/client";
import { useEntryMedia } from "~/features/media/context";
import { useTripText } from "~/features/trip/language";
import { PhotoCredit, usePhoto } from "./Photo";
import styles from "./PhotoPicker.module.css";

export type Saving = "mediaBusy" | "settingsSaving";

export type PickerProps = {
  itemId: string;
  placeId: string | undefined;
  photos: readonly PlacePhoto[] | undefined;
  loadingPlace: boolean;
  selected: PlacePhoto | undefined;
};

type Failure =
  | "mediaTooLarge"
  | "mediaInvalidImage"
  | "mediaLimit"
  | "mediaStorageFull"
  | "mediaFailed";

export default function PhotoPicker({
  itemId,
  placeId,
  photos,
  loadingPlace,
  selected,
  saving,
  setSaving,
  onSaved,
}: PickerProps & {
  saving: Saving | undefined;
  setSaving: (saving: Saving | undefined) => void;
  onSaved: () => void;
}) {
  const text = useTripText();
  const { tripId, media, uploadsEnabled } = useEntryMedia(itemId);
  const input = useRef<HTMLInputElement>(null);
  const [failure, setFailure] = useState<Failure>();
  const busy = Boolean(saving);
  const status = saving ?? failure;

  async function save(choice: File | Parameters<typeof choosePhoto>[2]) {
    setSaving(choice instanceof File ? "mediaBusy" : "settingsSaving");
    try {
      if (choice instanceof File) await uploadMedia(tripId, itemId, "image", choice);
      else await choosePhoto(tripId, itemId, choice);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      setSaving(undefined);
      setFailure(
        message === "mediaTooLarge" ||
          message === "mediaInvalidImage" ||
          message === "mediaLimit" ||
          message === "mediaStorageFull"
          ? message
          : "mediaFailed",
      );
      return;
    }
    onSaved();
  }

  return (
    <>
      {(uploadsEnabled || media.image) && (
        <div className={styles.controls}>
          {uploadsEnabled && (
            <>
              <input
                ref={input}
                hidden
                type="file"
                accept="image/jpeg,image/png,image/webp"
                aria-label={text("mediaUploadImage")}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void save(file);
                }}
              />
              <button
                type="button"
                className="primary-button"
                disabled={busy}
                onClick={() => input.current?.click()}
              >
                <Icon icon={uploadIcon} aria-hidden="true" />
                {text("mediaUploadImage")}
              </button>
            </>
          )}
          {media.image && (
            <button
              type="button"
              className="secondary-button"
              disabled={busy}
              onClick={() => void save({ kind: "reset" })}
            >
              {text("mediaDefaultImage")}
            </button>
          )}
          {uploadsEnabled && <span className={styles.hint}>{text("mediaImageTypes")}</span>}
        </div>
      )}
      {status && (
        <div className={busy ? styles.hint : "field-error"} role={busy ? "status" : "alert"}>
          {text(status)}
        </div>
      )}
      {placeId && (
        <fieldset className={styles.photos} disabled={busy}>
          <legend>{text("mediaPlacePhotos")}</legend>
          <div className={styles.grid} aria-busy={loadingPlace}>
            {loadingPlace && (
              <>
                <Skeleton className={styles.tile} />
                <Skeleton className={styles.tile} />
              </>
            )}
            {photos?.map((photo, index) => {
              const label = text("mediaChoosePhoto", { number: index + 1 });
              return (
                <PhotoChoice
                  key={label}
                  photo={photo}
                  label={label}
                  selected={photo === selected}
                  onChoose={() => void save({ kind: "select", placeId, index })}
                />
              );
            })}
          </div>
          <span className={styles.empty}>{text("mediaNoPhotos")}</span>
        </fieldset>
      )}
    </>
  );
}

function PhotoChoice({
  photo,
  label,
  selected,
  onChoose,
}: {
  photo: PlacePhoto;
  label: string;
  selected: boolean;
  onChoose: () => void;
}) {
  const preview = usePhoto(photo);
  const [loaded, setLoaded] = useState<string>();
  if (!preview) return null;
  const ready = loaded === preview.image.src;
  return (
    <div className={styles.choice}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={selected}
        aria-busy={!ready}
        disabled={!ready}
        onClick={onChoose}
      >
        <img
          key={preview.image.src}
          {...preview.image}
          alt=""
          data-photo-loaded={ready ? "" : undefined}
          onLoad={() => setLoaded(preview.image.src)}
        />
        {!ready && <Skeleton className={styles.placeholder} />}
        {ready && selected && <Icon icon={checkIcon} aria-hidden="true" />}
      </button>
      {ready && <PhotoCredit photo={photo} />}
    </div>
  );
}
