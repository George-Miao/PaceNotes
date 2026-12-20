import { useState } from "react";
import { ItemEditor } from "~/components/planner/ItemEditor";
import { Modal } from "~/components/ui/Modal";
import { updateTripItem } from "~/features/collaboration/document";
import { MediaContext } from "~/features/media/context";
import { useTripText } from "~/features/trip/language";
import type { LedgerFixture } from "./fixtures";

export function useLinkedItem(ledger: LedgerFixture) {
  const { snapshot, document, places } = ledger;
  const text = useTripText();
  const [itemId, setItemId] = useState<string | null>(null);
  const item = itemId ? snapshot.items[itemId] : null;
  const close = () => setItemId(null);
  const dialog = item ? (
    <Modal title={text("expenseItineraryItem")} onClose={close} wide>
      <MediaContext value={{ tripId: snapshot.id, entries: snapshot.media, uploadsEnabled: false }}>
        <ItemEditor
          item={item}
          days={snapshot.days}
          timeZone={snapshot.timeZone}
          paused={false}
          lodgingDate={null}
          defaultTitle={text(item.type)}
          costControl={{ ...ledger, itemId: item.id, entryLabel: item.title }}
          places={places}
          drawer
          scope={null}
          closing={false}
          onSave={(patch) => updateTripItem(document, item.id, patch)}
          onActivate={() => setItemId(item.id)}
          onClose={close}
        />
      </MediaContext>
    </Modal>
  ) : null;
  return { onOpenItem: setItemId, dialog };
}
