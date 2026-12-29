import { Dialog } from "@base-ui/react/dialog";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Modal } from "~/components/ui/Modal";
import modalStyles from "~/components/ui/Modal.module.css";
import { removeOfflineTrip } from "~/features/offline/storage";
import { useTripText } from "~/features/trip/language";
import { deleteTrip } from "~/features/trip/trip.functions";

const emphasizedTitleToken = "\uE000";

export function DeleteTripDialog({
  tripId,
  title,
  onClose,
}: {
  tripId: string;
  title: string;
  onClose: () => void;
}) {
  const text = useTripText();
  const navigate = useNavigate();
  const [confirmation, setConfirmation] = useState("");
  const [before, after] = text("deleteTripBody", { title: emphasizedTitleToken }).split(
    emphasizedTitleToken,
  );

  return (
    <Modal title={text("deleteTripTitle")} onClose={onClose} stacked>
      <p>
        {before}
        <strong>{title}</strong>
        {after}
      </p>
      <input
        value={confirmation}
        onChange={(event) => setConfirmation(event.target.value)}
        aria-label={text("tripTitleConfirmation")}
      />
      <div className={modalStyles.actions}>
        <Dialog.Close className="ghost-button">{text("cancel")}</Dialog.Close>
        <button
          type="button"
          className="danger-button"
          disabled={confirmation !== title}
          onClick={async () => {
            await deleteTrip({ data: { id: tripId } });
            await removeOfflineTrip(tripId);
            await navigate({ to: "/" });
          }}
        >
          {text("deleteTrip")}
        </button>
      </div>
    </Modal>
  );
}
