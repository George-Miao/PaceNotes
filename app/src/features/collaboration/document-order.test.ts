import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { itemForCreate } from "../trip/model";
import {
  addTripItem,
  applyCalendarItemChanges,
  createTripUndoManager,
  moveTripItem,
  readPublicItinerary,
  readTripDocument,
  removeTripItem,
  setTripOrder,
  updateTripItem,
} from "./document";
import { copyOf, seedDocument } from "./document-fixtures";

function itinerary(...ids: string[]) {
  const document = seedDocument();
  for (const id of ids) {
    addTripItem(document, itemForCreate("note", "2027-01-01", { id, title: id }));
  }
  return document;
}

function exchange(first: Y.Doc, second: Y.Doc) {
  const firstUpdate = Y.encodeStateAsUpdate(first);
  const secondUpdate = Y.encodeStateAsUpdate(second);
  Y.applyUpdate(first, secondUpdate);
  Y.applyUpdate(second, firstUpdate);
}

function expectOrder(document: Y.Doc, ids: string[]) {
  expect(readTripDocument(document).order).toEqual(ids);
  expect(readPublicItinerary(document).items.map((item) => item.id)).toEqual(ids);
  // Both projections hide duplicate and stale positions in the shared array.
  expect(document.getArray("order").toArray()).toEqual(ids);
}

describe("itinerary order", () => {
  it("keeps overlapping moves in either merge order and undoes only the local move", () => {
    const local = itinerary("a", "b", "c", "d");
    const remote = copyOf(local);
    const history = createTripUndoManager(local);
    setTripOrder(local, ["a", "b", "c", "d"]);
    expect(history.canUndo()).toBe(false);

    setTripOrder(local, ["b", "c", "a", "d"]);
    moveTripItem(remote, "b", "2027-01-02", null, ["a", "c", "d", "b"]);
    updateTripItem(remote, "c", { title: "Lunch" });
    const remoteOnly = readTripDocument(remote);

    exchange(local, remote);
    for (const document of [local, remote]) {
      expectOrder(document, ["c", "a", "d", "b"]);
      expect(readTripDocument(document).items).toMatchObject({
        b: { dayId: "2027-01-02" },
        c: { title: "Lunch" },
      });
    }

    history.undo();
    expect(readTripDocument(local)).toEqual(remoteOnly);
    expect(history.canUndo()).toBe(false);
    expectOrder(local, ["a", "c", "d", "b"]);
  });

  it("moves the dragged entry in a swap when a peer moves its neighbour", () => {
    const local = itinerary("a", "b", "c", "d");
    const remote = copyOf(local);
    const history = createTripUndoManager(local);
    setTripOrder(local, ["b", "a", "c", "d"], undefined, "b");
    setTripOrder(remote, ["b", "c", "d", "a"], undefined, "a");

    exchange(local, remote);
    for (const document of [local, remote]) expectOrder(document, ["b", "c", "d", "a"]);
    history.undo();
    expectOrder(local, ["b", "c", "d", "a"]);
  });

  it("keeps a concurrent addition and deletion between multiple calendar moves", () => {
    const local = itinerary("a", "b", "c", "d", "e", "f", "g", "h");
    const remote = copyOf(local);
    applyCalendarItemChanges(
      local,
      [
        { id: "d", patch: { dayId: "2027-01-02" } },
        { id: "e", patch: { dayId: "2027-01-03" } },
      ],
      ["d", "a", "b", "c", "f", "g", "h", "e"],
    );
    addTripItem(remote, itemForCreate("note", "2027-01-01", { id: "lunch" }), 2);
    removeTripItem(remote, "f");

    exchange(local, remote);
    for (const document of [local, remote]) {
      expectOrder(document, ["d", "a", "b", "lunch", "c", "g", "h", "e"]);
      expect(readTripDocument(document).items.f).toBeUndefined();
    }
  });

  it("repairs missing and stale positions without resurrecting deleted duplicate entries", () => {
    const local = itinerary("a", "b", "c", "d", "f", "e");
    setTripOrder(local, ["gone", "b", "a", "b", "c", "d", "c", "removed"]);
    expect(readTripDocument(local).order).toEqual(["b", "a", "c", "d", "e", "f"]);
    const remote = copyOf(local);

    // Only the second b and the first c let us keep the whole a,b,c,d run.
    setTripOrder(local, ["a", "b", "c", "d", "f", "e"]);
    expectOrder(local, ["a", "b", "c", "d", "f", "e"]);
    // A copied position anywhere in that run would survive the remote deletion.
    for (const id of ["a", "b", "c", "d"]) removeTripItem(remote, id);
    exchange(local, remote);
    for (const document of [local, remote]) expectOrder(document, ["f", "e"]);
  });
});
