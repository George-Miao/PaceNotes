import { expect, it } from "vitest";
import * as Y from "yjs";
import {
  addTripItem,
  applyAlternativeChange,
  initializeTripDocument,
  updateTripItem,
} from "../collaboration/document";
import { createInitialSnapshot, itemForCreate } from "../trip/model";
import { observeTripChanges } from "./changes.server";
import type { TripChange } from "./contract";

it("invalidates equal linked schedules on selection and keeps hidden details out of item notices", () => {
  const document = new Y.Doc();
  const dayId = "2027-11-07";
  initializeTripDocument(
    document,
    createInitialSnapshot("trip", {
      startDate: dayId,
      endDate: dayId,
      destination: { placeId: "station" },
      timeZone: "UTC",
    }),
  );
  const item = itemForCreate("note", dayId, { id: "meeting", title: "North exit" });
  addTripItem(document, item);
  applyAlternativeChange(document, {
    kind: "create",
    id: "train",
    name: "Train",
    dayId,
    optionId: "early",
    optionName: "Early",
    itemIds: [item.id],
  });
  applyAlternativeChange(document, {
    kind: "addOption",
    choiceId: "train",
    optionId: "late",
    name: "Late",
    copyFromId: "early",
  });
  const notices: TripChange[] = [];
  const unsubscribe = observeTripChanges(document, (notice) => notices.push(notice));
  try {
    applyAlternativeChange(document, { kind: "select", optionId: "late" });
    applyAlternativeChange(document, { kind: "remove", optionId: "late", itemId: item.id });
    updateTripItem(document, item.id, { title: "South exit" }, { train: "early" });
    applyAlternativeChange(document, { kind: "remove", optionId: "early", itemId: item.id });
    const visible = { order: true, items: [item.id], alternatives: true };
    expect(notices).toMatchObject([
      visible,
      visible,
      { order: false, items: [], alternatives: true },
      visible,
    ]);
  } finally {
    unsubscribe();
    document.destroy();
  }
});
