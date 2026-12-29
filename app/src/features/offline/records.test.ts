import { describe, expect, it } from "vitest";
import { placement } from "../trip/alternatives";
import { createInitialSnapshot, itemForCreate } from "../trip/model";
import { decodeSummary, decodeTrip, encodeTrip, rowId, sessionKey } from "./records";

const id = "offline-test-trip-12345";
const day = "2027-01-03";
const key = "ab".repeat(32);

function trip() {
  const snapshot = createInitialSnapshot(id, {
    title: "Winter trip",
    startDate: day,
    endDate: "2027-01-04",
    destination: { placeId: "city" },
    timeZone: "Asia/Tokyo",
  });
  const booking = itemForCreate("reservation", day, {
    id: "booking",
    place: { placeId: "restaurant" },
    startTime: "18:00",
    reservation: { provider: "Bookings", confirmation: "private-confirmation" },
    details: "Ask for the corner table",
  });
  const note = itemForCreate("note", null, { id: "note", title: "Try the lunch menu" });
  snapshot.items = { booking, note };
  snapshot.order = [booking.id, note.id];
  snapshot.choices = [
    {
      id: "meal",
      name: "Meal",
      dayId: day,
      parentOptionId: null,
      selectedId: "lunch",
      options: [
        {
          id: "lunch",
          name: "Lunch",
          note: "Weekdays only",
          placements: [placement({ ...note, dayId: day }, 1)],
        },
      ],
    },
  ];
  const first = "00000000-0000-4000-8000-000000000001";
  const second = "00000000-0000-4000-8000-000000000002";
  const expense = "00000000-0000-4000-8000-000000000003";
  const payment = "00000000-0000-4000-8000-000000000004";
  snapshot.friends = {
    [first]: { id: first, name: "Ada", color: "#abcdef", archived: false },
    [second]: { id: second, name: "Leo", color: "#123456", archived: true },
  };
  snapshot.currency = "JPY";
  const conversion = {
    amountMinor: 1200,
    rate: 1,
    requestedDate: day,
    observedDate: day,
    source: "identity",
    stale: false,
  };
  snapshot.expenses[expense] = {
    id: expense,
    description: "Deposit",
    category: "food",
    amountMinor: 1200,
    currency: "JPY",
    payerId: first,
    split: { kind: "equal", friendIds: [first, second] },
    itemId: booking.id,
    date: day,
    followsItemDate: true,
    conversion,
  };
  snapshot.settlements[payment] = {
    id: payment,
    fromId: second,
    toId: first,
    amountMinor: 600,
    currency: "JPY",
    conversion: { ...conversion, amountMinor: 600 },
    note: "Cash",
    paidAt: "2027-01-03T18:30:00+09:00",
  };
  return snapshot;
}

describe("offline trip records", () => {
  it("keeps editor data but strips media and provider fields before persistence", async () => {
    const source = trip();
    source.media = {
      booking: {
        image: { kind: "place", placeId: "restaurant", index: 3 },
        attachments: [{ id: "private-file", name: "tickets.pdf" }],
      },
      note: { image: { kind: "upload", id: "private-image" }, attachments: [] },
    };
    Object.assign(source, { routes: ["directions"] });
    Object.assign(source.destination, { name: "Google name", location: { lat: 12, lng: 30 } });
    Object.assign(source.items.booking?.place ?? {}, { address: "Google address" });
    const { body, summary, hash } = await encodeTrip(source, null);
    expect(body).not.toMatch(/media|tickets.pdf|private-file|private-image|directions|Google|lat/);
    expect(await decodeTrip(body, hash, null)).toEqual(trip());
    expect(await decodeSummary(summary, hash, null)).toEqual({
      id,
      title: source.title,
      startDate: day,
      endDate: source.endDate,
    });
    expect(summary).not.toContain("private-confirmation");
  });

  it("protects both the summary and body and never falls back to another scope", async () => {
    const source = trip();
    const record = await encodeTrip(source, key);
    const { body, summary, hash } = record;
    const secret = await sessionKey(key);
    const other = await sessionKey("cd".repeat(32));
    const stored = JSON.stringify(record);
    for (const value of [id, key, source.title, "private-confirmation"]) {
      expect(stored).not.toContain(value);
    }
    expect(await decodeTrip(body, hash, secret)).toEqual(source);
    expect(await decodeSummary(summary, hash, secret)).toMatchObject({ id, title: source.title });
    for (const wrong of [null, other]) {
      expect(await decodeSummary(summary, hash, wrong)).toBeNull();
      expect(await decodeTrip(body, hash, wrong)).toBeNull();
    }
    const plain = await encodeTrip(source, null);
    expect(await decodeTrip(plain.body, hash, secret)).toBeNull();
    expect(await decodeSummary(plain.summary, hash, secret)).toBeNull();
  });

  it("rejects tampering, cross-record substitution and damaged link-only data", async () => {
    const { hash, body } = await encodeTrip(trip(), key);
    if (typeof body === "string") throw new Error("Expected encrypted body");
    const secret = await sessionKey(key);
    const damaged = { ...body, ciphertext: body.ciphertext.slice(0, -1) };
    expect(await decodeTrip(damaged, hash, secret)).toBeNull();
    expect(await decodeSummary(body, hash, secret)).toBeNull();
    const other = await rowId("another-trip-id-12345");
    expect(await decodeTrip(body, other, secret)).toBeNull();
    const plain = trip();
    expect(await decodeTrip(JSON.stringify(plain), other, null)).toBeNull();
    plain.order.push("missing");
    expect(await decodeTrip(JSON.stringify(plain), hash, null)).toBeNull();
    expect(await decodeTrip("{", hash, null)).toBeNull();
  });
});
