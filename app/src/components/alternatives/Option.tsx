import { Dialog } from "@base-ui/react/dialog";
import { Icon } from "@iconify/react";
import ellipsisIcon from "@iconify-icons/lucide/ellipsis";
import eyeIcon from "@iconify-icons/lucide/eye";
import gitBranchIcon from "@iconify-icons/lucide/git-branch";
import pencilIcon from "@iconify-icons/lucide/pencil";
import plusIcon from "@iconify-icons/lucide/plus";
import trashIcon from "@iconify-icons/lucide/trash-2";
import { useState } from "react";
import { MarkdownPreview } from "~/components/ui/MarkdownPreview";
import { selectOption, type TripChoice, type TripOption } from "~/features/trip/alternatives";
import { useTripText } from "~/features/trip/language";
import { ActionMenu, AddToOption, type AlternativeActions, SelectRoute } from "./Controls";
import { type Catalog, DateField, type ItemAction, OptionItems } from "./Items";
import styles from "./Manager.module.css";

export type OptionEdit =
  | ItemAction
  | { kind: "editOption" | "assign" | "removeOption"; optionId: string };

export function OptionSection({
  choice,
  option,
  catalog,
  title,
  actions,
  selected,
  showing,
  showDates,
  edit,
}: {
  choice: TripChoice;
  option: TripOption;
  catalog: Catalog;
  title: (id: string) => string;
  actions: AlternativeActions;
  selected: boolean;
  showing: boolean;
  showDates: boolean;
  edit: (edit: OptionEdit) => void;
}) {
  const text = useTripText();
  const { change, choices, displayed, show, open, add } = actions;
  const [date, setDate] = useState(choice.dayId);
  const dayId = catalog.days.some((day) => day.id === date) ? date : choice.dayId;
  const children = choices.filter((child) => child.parentOptionId === option.id);
  const preview = text(showing ? "alternativeShowing" : "alternativeShow");
  return (
    <section className={styles.option} aria-label={option.name}>
      <header className={styles.optionHeader}>
        <h3>{option.name}</h3>
        <Dialog.Close
          aria-label={preview}
          title={preview}
          disabled={showing}
          onClick={() => show(selectOption(choices, displayed, option.id))}
        >
          <Icon icon={eyeIcon} aria-hidden="true" />
        </Dialog.Close>
        {(change || selected) && (
          <SelectRoute
            selected={selected}
            onSelect={() => change?.({ kind: "select", optionIds: [option.id] })}
          />
        )}
        {change && (
          <ActionMenu
            label={`${text("moreActions")}: ${option.name}`}
            icon={ellipsisIcon}
            items={[
              {
                icon: pencilIcon,
                label: text("alternativeEditOption"),
                onClick: () => edit({ kind: "editOption", optionId: option.id }),
              },
              {
                icon: plusIcon,
                label: text("alternativeAssign"),
                onClick: () => edit({ kind: "assign", optionId: option.id }),
              },
              {
                icon: gitBranchIcon,
                label: text("alternativeAddNested"),
                onClick: () => open({ kind: "new", parentOptionId: option.id, dayId }),
              },
              {
                icon: trashIcon,
                label: text("alternativeRemoveOption"),
                danger: true,
                onClick: () => edit({ kind: "removeOption", optionId: option.id }),
              },
            ]}
          />
        )}
      </header>
      {option.note.trim() && <MarkdownPreview source={option.note} />}
      <OptionItems
        catalog={catalog}
        option={option}
        title={title}
        showDates={showDates}
        {...(change && { edit })}
      />
      {!children.length && !option.placements.length && <small>{text("alternativeEmpty")}</small>}
      {children.map((child) => (
        <button
          key={child.id}
          type="button"
          className="text-button"
          onClick={() => open({ kind: "manage", choiceId: child.id })}
        >
          <Icon icon={gitBranchIcon} />
          {child.name}
        </button>
      ))}
      {change && showing && add && (
        <div className={styles.add}>
          {catalog.days.length > 1 && (
            <DateField compact days={catalog.days} value={dayId} onChange={setDate} />
          )}
          <AddToOption onAdd={(type) => add(option.id, dayId, type)} />
        </div>
      )}
    </section>
  );
}
