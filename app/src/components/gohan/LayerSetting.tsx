import { Dialog } from "@base-ui/react/dialog";
import { Icon } from "@iconify/react";
import settingsIcon from "@iconify-icons/lucide/settings-2";
import { useRef, useState } from "react";
import { Modal } from "~/components/ui/Modal";
import modalStyles from "~/components/ui/Modal.module.css";
import { useGohan } from "~/features/gohan/context";
import { useTripText } from "~/features/trip/language";

export function LayerSetting({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const text = useTripText();
  return (
    <label>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />{" "}
      {text("gohanLayer")}
    </label>
  );
}

// Visitors may change their map, but must never mount the trip editor.
export function VisitorSettings() {
  const gohan = useGohan();
  const text = useTripText();
  const [draft, setDraft] = useState<boolean | null>(null);
  const modal = useRef<Dialog.Root.Actions>(null);
  if (!gohan) return null;
  return (
    <>
      <button
        type="button"
        className="icon-button"
        aria-label={text("tripSettings")}
        aria-haspopup="dialog"
        onClick={() => setDraft(gohan.layerEnabled)}
      >
        <Icon icon={settingsIcon} />
      </button>
      {draft !== null && (
        <Modal
          title={text("tripSettings")}
          actionsRef={modal}
          onClose={() => setDraft(null)}
          canDismiss={() =>
            draft === gohan.layerEnabled || window.confirm(text("discardTripSettings"))
          }
        >
          <LayerSetting checked={draft} onChange={setDraft} />
          <div className={modalStyles.actions}>
            <Dialog.Close className="ghost-button">{text("cancel")}</Dialog.Close>
            <button
              type="button"
              className="primary-button"
              onClick={() => {
                gohan.saveLayer(draft);
                modal.current?.close();
              }}
            >
              {text("saveSettings")}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
