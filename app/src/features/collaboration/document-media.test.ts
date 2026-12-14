import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { maxAttachments } from "../media/model";
import { itemForCreate } from "../trip/model";
import {
  addTripItem,
  changeEntryMedia,
  createTripUndoManager,
  decodePublicItinerary,
  encodeTripDocument,
  entryFileIds,
  readEntryMedia,
  readPublicItinerary,
  readTripDocument,
  removeTripItem,
  updateTripItem,
} from "./document";
import { copyOf, seedDocument } from "./document-fixtures";

const image = "00000000-0000-4000-8000-000000000001";
const ticket = { id: "00000000-0000-4000-8000-000000000002", name: "Private ticket.pdf" };
const menu = { id: "00000000-0000-4000-8000-000000000003", name: "Menu.txt" };
const photo = { kind: "select", placeId: "cafe", index: 3 } as const;

function visit() {
  const document = seedDocument();
  addTripItem(
    document,
    itemForCreate("place", "2027-01-01", { id: "lunch", place: { placeId: "cafe" } }),
  );
  return document;
}

function merge(first: Y.Doc, second: Y.Doc) {
  Y.applyUpdate(first, Y.encodeStateAsUpdate(second));
  Y.applyUpdate(second, Y.encodeStateAsUpdate(first));
}

describe("entry media", () => {
  it("keeps private files across edits and a snapshot round trip without publishing them", () => {
    const document = visit();
    changeEntryMedia(document, "lunch", { kind: "image", id: image });
    changeEntryMedia(document, "lunch", { kind: "attach", ...ticket });
    updateTripItem(document, "lunch", { details: "Meet inside" });

    const snapshot = readTripDocument(document);
    const files = { image: { kind: "upload", id: image }, attachments: [ticket] };
    expect(snapshot.media?.lunch).toEqual(files);
    expect(snapshot.items.lunch).not.toHaveProperty("media");
    const encoded = encodeTripDocument(snapshot);
    const restored = new Y.Doc();
    Y.applyUpdate(restored, encoded);
    expect(readEntryMedia(restored, "lunch")).toEqual(files);
    expect(entryFileIds(restored).sort()).toEqual([image, ticket.id]);
    const publicView = decodePublicItinerary(encoded);
    expect(publicView.items[0]?.details).toBe("Meet inside");
    expect(publicView).not.toHaveProperty("media");
    expect(publicView.items[0]).not.toHaveProperty("media");
    const wire = JSON.stringify(publicView);
    for (const value of [image, ticket.id, ticket.name]) expect(wire).not.toContain(value);
  });

  it("merges first uploads, photo selection and concurrent edits to the entry", () => {
    const first = visit();
    const second = copyOf(first);
    changeEntryMedia(first, "lunch", { kind: "attach", ...ticket });
    changeEntryMedia(first, "lunch", photo);
    changeEntryMedia(second, "lunch", { kind: "attach", ...menu });
    updateTripItem(second, "lunch", { title: "Lunch break" });
    merge(first, second);

    expect(readTripDocument(first).items.lunch?.title).toBe("Lunch break");
    expect(readEntryMedia(first, "lunch")).toEqual(readEntryMedia(second, "lunch"));
    expect(readEntryMedia(first, "lunch")?.attachments).toEqual(
      expect.arrayContaining([ticket, menu]),
    );
    changeEntryMedia(first, "lunch", { kind: "delete", id: ticket.id });
    changeEntryMedia(second, "lunch", { kind: "image", id: image });
    merge(first, second);
    expect(readEntryMedia(second, "lunch")).toEqual({
      image: { kind: "upload", id: image },
      attachments: [menu],
    });
    changeEntryMedia(second, "lunch", { kind: "reset" });
    expect(readEntryMedia(second, "lunch")).toEqual({ image: null, attachments: [menu] });
  });

  it("restores files with a deleted entry but does not undo server file changes", () => {
    const document = visit();
    const history = createTripUndoManager(document);
    changeEntryMedia(document, "lunch", { kind: "attach", ...ticket });
    removeTripItem(document, "lunch");
    expect(readEntryMedia(document, "lunch")).toBeNull();
    expect(entryFileIds(document)).toEqual([]);
    expect(readTripDocument(document).media).toBeUndefined();
    expect(() => changeEntryMedia(document, "lunch", photo)).toThrow(RangeError);
    history.undo();
    expect(readEntryMedia(document, "lunch")?.attachments).toEqual([ticket]);
    expect(entryFileIds(document)).toEqual([ticket.id]);
    updateTripItem(document, "lunch", { details: "Bring tickets" });
    changeEntryMedia(document, "lunch", { kind: "delete", id: ticket.id });
    changeEntryMedia(document, "lunch", { kind: "image", id: image });
    history.undo();
    expect(readTripDocument(document).items.lunch?.details).toBe("");
    expect(readEntryMedia(document, "lunch")).toEqual({
      image: { kind: "upload", id: image },
      attachments: [],
    });
  });

  it("rejects a stale selection and shows the original photo only for the original place", () => {
    const document = visit();
    changeEntryMedia(document, "lunch", photo);
    changeEntryMedia(document, "lunch", { kind: "attach", ...ticket });
    const history = createTripUndoManager(document);
    updateTripItem(document, "lunch", { place: { placeId: "bakery" } });
    expect(() => changeEntryMedia(document, "lunch", photo)).toThrow(RangeError);
    expect(readTripDocument(document).media?.lunch).toEqual({ image: null, attachments: [ticket] });
    history.undo();
    expect(readEntryMedia(document, "lunch")?.image).toEqual({
      kind: "place",
      placeId: "cafe",
      index: 3,
    });
  });

  it("keeps an entry readable when its media is missing or invalid", () => {
    const document = visit();
    const record = document.getMap<Y.Map<unknown>>("items").get("lunch");
    record?.delete("media");
    expect(readEntryMedia(document, "lunch")).toEqual({ image: null, attachments: [] });
    record?.set("media", { image: null, attachments: [{ id: "invalid", name: "receipt" }] });
    const decoded = copyOf(document);
    expect(readTripDocument(decoded).items.lunch?.place?.placeId).toBe("cafe");
    expect(readTripDocument(decoded).media).toBeUndefined();
    expect(entryFileIds(decoded)).toEqual([]);
    expect(readPublicItinerary(decoded).items[0]?.id).toBe("lunch");
    changeEntryMedia(decoded, "lunch", { kind: "attach", ...ticket });
    expect(readEntryMedia(decoded, "lunch")?.attachments).toEqual([ticket]);
  });

  it("rejects invalid, duplicate and stale changes without overwriting existing files", () => {
    const document = visit();
    changeEntryMedia(document, "lunch", { kind: "attach", ...ticket });
    changeEntryMedia(document, "lunch", { kind: "image", id: image });
    for (const action of [
      { ...photo, index: 10 },
      { kind: "image", id: "invalid" },
      { kind: "image", id: ticket.id },
      { kind: "attach", ...menu, name: "a".repeat(256) },
      { kind: "attach", ...ticket },
      { kind: "attach", ...menu, id: image },
      { kind: "delete", id: menu.id },
    ] as const) {
      expect(() => changeEntryMedia(document, "lunch", action)).toThrow(RangeError);
    }
    expect(readEntryMedia(document, "lunch")).toEqual({
      image: { kind: "upload", id: image },
      attachments: [ticket],
    });
  });

  it("rejects an extra attachment until another file is removed", () => {
    const document = visit();
    for (let n = 0; n < maxAttachments; n++) {
      const id = `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
      changeEntryMedia(document, "lunch", { kind: "attach", id, name: `Ticket ${n}` });
    }
    const previous = readEntryMedia(document, "lunch")?.attachments ?? [];
    expect(() => changeEntryMedia(document, "lunch", { kind: "attach", ...ticket })).toThrow(
      RangeError,
    );
    expect(readEntryMedia(document, "lunch")?.attachments).toEqual(previous);
    changeEntryMedia(document, "lunch", {
      kind: "delete",
      id: "10000000-0000-4000-8000-000000000000",
    });
    changeEntryMedia(document, "lunch", { kind: "attach", ...ticket });
    expect(readEntryMedia(document, "lunch")?.attachments).toEqual([...previous.slice(1), ticket]);
  });
});
