import type { Meta } from "@storybook/react-vite";
import { useState } from "react";
import { FieldError } from "~/components/ui/FieldError";
import { Modal } from "~/components/ui/Modal";
import styles from "~/components/ui/Modal.module.css";

function EditTrip({ scenario }: { scenario: string }) {
  const [open, show] = useState(true);
  const [stacked, confirm] = useState(scenario === "Stacked");
  const [title, save] = useState("Kyoto weekend");
  const [draft, update] = useState(scenario === "Error" ? "" : title);
  return (
    <>
      <button
        className="secondary-button"
        type="button"
        onClick={() => {
          update(title);
          show(true);
        }}
      >
        {title}
      </button>
      {open && (
        <Modal title="Edit trip" wide={scenario === "Wide"} onClose={() => show(false)}>
          <label className="field">
            <span>Trip title</span>
            <input
              value={draft}
              onChange={(e) => update(e.target.value)}
              aria-invalid={!draft.trim()}
            />
          </label>
          {!draft.trim() && <FieldError>Enter a title.</FieldError>}
          <div className={styles.actions}>
            <button className="secondary-button" type="button" onClick={() => confirm(true)}>
              Discard
            </button>
            <button
              className="primary-button"
              type="button"
              disabled={!draft.trim()}
              onClick={() => {
                save(draft);
                show(false);
              }}
            >
              Save
            </button>
          </div>
          {stacked && (
            <Modal title="Discard changes?" stacked onClose={() => confirm(false)}>
              <p>The previous title will be kept.</p>
              <button
                className="danger-button"
                type="button"
                onClick={() => {
                  confirm(false);
                  show(false);
                }}
              >
                Discard changes
              </button>
            </Modal>
          )}
        </Modal>
      )}
    </>
  );
}
export default {
  title: "Components/Shared UI/Modal",
  args: { scenario: "Interactive" },
  argTypes: {
    scenario: { control: "select", options: ["Interactive", "Wide", "Stacked", "Error"] },
  },
  render: ({ scenario }) => <EditTrip scenario={scenario} />,
} satisfies Meta<{ scenario: string }>;

export const Example = { name: "Modal" };
