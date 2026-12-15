import type { Dialog } from "@base-ui/react/dialog";
import { Icon } from "@iconify/react";
import imagePlusIcon from "@iconify-icons/lucide/image-plus";
import pencilIcon from "@iconify-icons/lucide/pencil";
import { lazy, Suspense, type SyntheticEvent, useRef, useState } from "react";
import { Modal } from "~/components/ui/Modal";
import { Skeleton } from "~/components/ui/Skeleton";
import type { GooglePlaceView } from "~/features/google/google";
import { mediaUrl } from "~/features/media/client";
import { useEntryMedia } from "~/features/media/context";
import { useTripText } from "~/features/trip/language";
import type { TripItem } from "~/features/trip/model";
import { PhotoCredit, usePhoto } from "./Photo";
import styles from "./Photo.module.css";
import type { PickerProps, Saving } from "./PhotoPicker";
import picker from "./PhotoPicker.module.css";

const PhotoPicker = lazy(() => import("./PhotoPicker"));

// Native lazy loading still requests several screens of thumbnails. Share a
// tighter viewport across the itinerary and let the browser cache visible photos.
let thumbnails: IntersectionObserver | undefined;
function observeThumbnail(image: HTMLImageElement | null) {
  if (!image) return;
  thumbnails ??= new IntersectionObserver(
    (entries, observer) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting || !(target instanceof HTMLImageElement)) continue;
        observer.unobserve(target);
        if (target.dataset.src) target.src = target.dataset.src;
      }
    },
    { rootMargin: "160px" },
  );
  thumbnails.observe(image);
  return () => thumbnails?.unobserve(image);
}

function revealPhoto(event: SyntheticEvent<HTMLImageElement>) {
  event.currentTarget.dataset.photoLoaded = "";
}

export function EntryPhoto({
  item,
  places,
  expanded = false,
  loadingPlace = false,
}: {
  item: TripItem;
  places: ReadonlyMap<string, GooglePlaceView>;
  expanded?: boolean;
  loadingPlace?: boolean;
}) {
  const { tripId, media, uploadsEnabled } = useEntryMedia(item.id);
  const { image } = media;
  const placeId = item.place?.placeId;
  const photos = placeId ? places.get(placeId)?.photos : undefined;
  const selected =
    image?.kind === "upload"
      ? mediaUrl(tripId, image.id)
      : image?.kind === "place" && image.placeId === placeId
        ? photos?.[image.index]
        : undefined;
  const preview = usePhoto(selected, photos?.[0]);
  const defer = !expanded && !!preview?.photo;
  const [open, setOpen] = useState(false);
  const text = useTripText();
  const content = preview && (
    <img
      key={preview.image.src}
      {...preview.image}
      ref={defer ? observeThumbnail : undefined}
      src={defer ? undefined : preview.image.src}
      data-src={defer ? preview.image.src : undefined}
      alt=""
      onLoad={revealPhoto}
      data-entry-photo={expanded ? undefined : ""}
      className={expanded ? styles.cover : styles.thumbnail}
    />
  );
  if (!expanded) return content ?? null;
  const canEdit = uploadsEnabled || image !== null || (photos?.length ?? 0) > 1;
  if (!preview && !canEdit) return null;

  return (
    <div className={styles.editor}>
      {content}
      {preview?.photo && <PhotoCredit photo={preview.photo} />}
      {canEdit && (
        <button
          type="button"
          className={preview ? `icon-button ${styles.edit}` : `secondary-button ${styles.add}`}
          aria-label={preview ? text("mediaEditImage") : undefined}
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          <Icon icon={preview ? pencilIcon : imagePlusIcon} aria-hidden="true" />
          {!preview && text(uploadsEnabled ? "mediaUploadImage" : "mediaEditImage")}
        </button>
      )}
      {open && (
        <PhotoDialog
          itemId={item.id}
          placeId={placeId}
          photos={photos}
          loadingPlace={loadingPlace}
          selected={preview?.photo}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

function PhotoDialog({ onClose, ...props }: PickerProps & { onClose: () => void }) {
  const text = useTripText();
  const modal = useRef<Dialog.Root.Actions>(null);
  const [saving, setSaving] = useState<Saving>();
  const count = props.photos?.length ?? (props.loadingPlace ? 2 : 0);
  return (
    <Modal
      title={text("mediaEditImage")}
      wide={count > 2}
      actionsRef={modal}
      canDismiss={() => !saving}
      onClose={onClose}
    >
      <Suspense fallback={<PickerSkeleton itemId={props.itemId} count={count} />}>
        <PhotoPicker
          {...props}
          saving={saving}
          setSaving={setSaving}
          onSaved={() => modal.current?.close()}
        />
      </Suspense>
    </Modal>
  );
}

function PickerSkeleton({ itemId, count }: { itemId: string; count: number }) {
  const text = useTripText();
  const { media, uploadsEnabled } = useEntryMedia(itemId);
  return (
    <div className={picker.loading} aria-busy="true">
      {(uploadsEnabled || media.image) && <Skeleton className={picker.upload} />}
      {uploadsEnabled && <Skeleton className={picker.line} />}
      {count > 0 && (
        <>
          <Skeleton className={picker.label} />
          <div className={picker.grid}>
            {Array.from({ length: count }, (_, index) => (
              <Skeleton
                key={text("mediaChoosePhoto", { number: index + 1 })}
                className={picker.tile}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
