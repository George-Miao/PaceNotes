import { z } from "zod";
import { currencySchema, expenseSchema, friendSchema, settlementSchema } from "../expense/model";
import { tripKey } from "../media/model";
import { cleanChoices, tripChoiceSchema } from "../trip/alternatives";
import {
  newTripSchema,
  type TripSnapshot,
  tripDates,
  tripItemSchema,
  tripSettingsSchema,
} from "../trip/model";

const summarySchema = z.object({
  id: tripKey,
  title: z.string(),
  startDate: z.iso.date(),
  endDate: z.iso.date(),
});
export type OfflineSummary = z.infer<typeof summarySchema>;

function records<T extends { id: string }>(schema: z.ZodType<T>) {
  return z
    .record(z.string(), schema)
    .refine((rows) => Object.entries(rows).every(([id, row]) => id === row.id));
}

// The automatically saved trip excludes media and provider responses.
// Maps have a separate opt-in record. Days are derived from the date range.
const snapshotSchema = newTripSchema
  .safeExtend({
    ...tripSettingsSchema.shape,
    ...summarySchema.shape,
    timeZone: newTripSchema.shape.timeZone,
    order: z.array(z.string()),
    items: records(tripItemSchema),
    choices: z.array(tripChoiceSchema).exactOptional(),
    currency: currencySchema.nullable(),
    friends: records(friendSchema),
    expenses: records(expenseSchema),
    settlements: records(settlementSchema),
  })
  .refine(
    ({ order, items }) =>
      order.length === Object.keys(items).length &&
      new Set(order).size === order.length &&
      order.every((id) => Object.hasOwn(items, id)),
  );

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const sealedSchema = z.object({
  iv: z.instanceof(ArrayBuffer).refine((iv) => iv.byteLength === 12),
  ciphertext: z.instanceof(ArrayBuffer),
});

export async function rowId(id: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(id));
  return btoa(String.fromCharCode(...new Uint8Array(digest)));
}

const sessionSchema = z.string().regex(/^[0-9a-f]{64}$/);

export async function scopeFor(key: string | null): Promise<string | null> {
  return key === null ? null : rowId(`session:${sessionSchema.parse(key)}`);
}

export async function sessionKey(key: string | null): Promise<CryptoKey | null> {
  if (key === null) return null;
  const hex = sessionSchema.parse(key);
  const bytes = new Uint8Array(32);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptBytes(bytes: BufferSource, key: CryptoKey, label: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12)).buffer;
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(label) },
    key,
    bytes,
  );
  return { iv, ciphertext };
}

export function decryptBytes(value: unknown, key: CryptoKey, label: string) {
  const { iv, ciphertext } = sealedSchema.parse(value);
  return crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(label) },
    key,
    ciphertext,
  );
}

async function seal(value: unknown, key: CryptoKey | null, label: string) {
  const text = JSON.stringify(value);
  return key === null ? text : encryptBytes(encoder.encode(text), key, label);
}

async function open(value: unknown, key: CryptoKey | null, label: string): Promise<unknown> {
  if (key === null) return typeof value === "string" ? JSON.parse(value) : null;
  return JSON.parse(decoder.decode(await decryptBytes(value, key, label)));
}

export async function encodeTrip(snapshot: TripSnapshot, key: string | null) {
  const data = snapshotSchema.parse(snapshot);
  const [hash, secret, scope] = await Promise.all([rowId(data.id), sessionKey(key), scopeFor(key)]);
  const [summary, body] = await Promise.all([
    seal(summarySchema.parse(data), secret, `summary:${hash}`),
    seal(data, secret, `trip:${hash}`),
  ]);
  return { hash, scope, summary, body };
}

export async function decodeSummary(
  value: unknown,
  hash: string,
  key: CryptoKey | null,
): Promise<OfflineSummary | null> {
  try {
    const summary = summarySchema.parse(await open(value, key, `summary:${hash}`));
    return (await rowId(summary.id)) === hash ? summary : null;
  } catch {
    // A different session's key or a damaged row must not hide other trips.
    return null;
  }
}

export async function decodeTrip(
  value: unknown,
  hash: string,
  key: CryptoKey | null,
): Promise<TripSnapshot | null> {
  try {
    const data = snapshotSchema.parse(await open(value, key, `trip:${hash}`));
    if ((await rowId(data.id)) !== hash) return null;
    const days = tripDates(data.startDate, data.endDate).map((date) => ({ id: date, date }));
    if (data.choices) data.choices = cleanChoices(data.choices, data.items, days);
    return { ...data, days };
  } catch {
    return null;
  }
}
