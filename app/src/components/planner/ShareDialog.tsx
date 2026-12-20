import { Dialog } from "@base-ui/react/dialog";
import { useEffect, useRef, useState } from "react";
import { Modal } from "~/components/ui/Modal";
import modalStyles from "~/components/ui/Modal.module.css";
import { useTripText } from "~/features/trip/language";
import { getTripMetadata, setPublicItinerary } from "~/features/trip/trip.functions";
import { PublicItinerarySetting } from "./PublicItinerarySetting";

export default function ShareDialog({
  tripId,
  signedIn,
  onShare,
  onClose,
}: {
  tripId: string;
  signedIn: boolean;
  onShare: () => void;
  onClose: () => void;
}) {
  const text = useTripText();
  const description = useRef<HTMLParagraphElement>(null);
  const [access, setAccess] = useState<boolean | "loading" | "failed">("loading");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!signedIn || access !== "loading") return;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const trip = await getTripMetadata({ data: { id: tripId }, signal });
        if (!signal.aborted)
          setAccess(trip?.access === "signed-in" ? trip.publicItinerary : "failed");
      } catch {
        if (!signal.aborted) setAccess("failed");
      }
    }
    void load();
    return () => controller.abort();
  }, [access, signedIn, tripId]);

  async function updateAccess(enabled: boolean) {
    setAccess(enabled);
    setSaving(true);
    try {
      const result = await setPublicItinerary({ data: { id: tripId, enabled } });
      setAccess(result.enabled);
    } catch {
      // A lost response can hide a successful update. Retry reads the current access instead.
      setAccess("failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={text(signedIn ? "share" : "shareTitle")}
      initialFocus={description}
      onClose={onClose}
      canDismiss={() => !saving}
    >
      <Dialog.Description ref={description} tabIndex={-1}>
        {text(signedIn ? "webEditors" : "shareBody")}
      </Dialog.Description>
      {signedIn && (
        <PublicItinerarySetting
          value={access}
          saving={saving}
          onChange={updateAccess}
          onRetry={() => setAccess("loading")}
        />
      )}
      <div className={modalStyles.actions}>
        {!signedIn && <Dialog.Close className="ghost-button">{text("cancel")}</Dialog.Close>}
        <Dialog.Close
          className="primary-button"
          disabled={saving || (signedIn && typeof access !== "boolean")}
          onClick={onShare}
        >
          {text("copyLink")}
        </Dialog.Close>
      </div>
    </Modal>
  );
}
