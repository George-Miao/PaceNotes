import { Dialog } from "@base-ui/react/dialog";
import { Icon } from "@iconify/react";
import pencilIcon from "@iconify-icons/lucide/pencil";
import { type ReactNode, useRef, useState } from "react";
import { Modal } from "~/components/ui/Modal";
import modalStyles from "~/components/ui/Modal.module.css";
import type { Friend } from "~/features/expense/model";
import { useTripText } from "~/features/trip/language";
import { TripmateFields } from "./Fields";
import { FriendName } from "./FriendName";
import styles from "./JoinDialog.module.css";

const colors = ["#087e9f", "#9560a6", "#b06235", "#437e5d", "#a94e75", "#566fb1"];

export function TripmateJoinDialog({
  friends,
  renderManager,
  onCreate,
  onClose,
}: {
  friends: Record<string, Friend>;
  renderManager: (onClose: () => void) => ReactNode;
  onCreate: (name: string, color: string) => string;
  onClose: (id: string | null) => void;
}) {
  const text = useTripText();
  const active = Object.values(friends)
    .filter((friend) => !friend.archived)
    .sort((left, right) => left.name.localeCompare(right.name));
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState(
    colors[Object.keys(friends).length % colors.length] ?? "#087e9f",
  );
  const [error, setError] = useState("");
  const modal = useRef<Dialog.Root.Actions>(null);
  const selection = useRef<string | null>(null);
  const firstChoiceRef = useRef<HTMLButtonElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  return (
    <Modal
      title={text("tripmateJoinTitle")}
      actionsRef={modal}
      onClose={() => onClose(selection.current)}
      initialFocus={active.length ? firstChoiceRef : nameRef}
    >
      <p>{text("tripmateJoinIntro")}</p>
      {active.length ? (
        <div className={styles.choices}>
          {active.map((friend, index) => (
            <Dialog.Close
              key={friend.id}
              className="secondary-button"
              ref={index === 0 ? firstChoiceRef : undefined}
              onClick={() => {
                selection.current = friend.id;
              }}
            >
              <FriendName friend={friend} />
            </Dialog.Close>
          ))}
        </div>
      ) : null}
      <form
        className={styles.create}
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) return;
          try {
            selection.current = onCreate(name.trim(), color);
            modal.current?.close();
          } catch (cause) {
            setError(
              cause instanceof Error && cause.message === "A tripmate with this name already exists"
                ? text("tripmateJoinNameExists")
                : text("tripmateJoinCreateFailed"),
            );
          }
        }}
      >
        <h3 className={styles.createTitle}>{text("tripmateJoinNewTripmate")}</h3>
        <TripmateFields
          ref={nameRef}
          name={name}
          color={color}
          nameLabel={text("tripmateJoinNewTripmate")}
          colorLabel={text("tripmateJoinColorLabel")}
          required
          maxLength={100}
          placeholder={text("tripmateJoinName")}
          onNameChange={(value) => {
            setName(value);
            setError("");
          }}
          onColorChange={setColor}
        />
        <div className={modalStyles.actions}>
          <button
            type="button"
            className="icon-button"
            aria-label={text("edit")}
            onClick={() => setEditing(true)}
          >
            <Icon icon={pencilIcon} aria-hidden="true" />
          </button>
          <Dialog.Close className="secondary-button">{text("tripmateJoinLater")}</Dialog.Close>
          <button type="submit" className="primary-button">
            {text("tripmateJoinCreate")}
          </button>
        </div>
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
      </form>
      {editing ? renderManager(() => setEditing(false)) : null}
    </Modal>
  );
}
