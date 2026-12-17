import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";
import { deserialize, serialize } from "node:v8";
import type { z } from "zod";

// Only the issuing deployment can decode an entry. Bind it to its exact cache
// key, or to the separate photo-ticket namespace, before decoding any bytes.
function secret(key: string, purpose: string) {
  return createHmac("sha256", key).update(`pacenotes:seal:${purpose}`).digest();
}

export function seal(key: string, purpose: string, value: unknown) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", secret(key, purpose), iv);
  return Buffer.concat([iv, cipher.update(serialize(value)), cipher.final(), cipher.getAuthTag()]);
}

export function unseal<T>(key: string, purpose: string, data: Buffer, schema: z.ZodType<T>) {
  try {
    const decipher = createDecipheriv("aes-256-gcm", secret(key, purpose), data.subarray(0, 12));
    decipher.setAuthTag(data.subarray(-16));
    const plaintext = decipher.update(data.subarray(12, -16));
    decipher.final();
    return schema.parse(deserialize(plaintext));
  } catch {
    // Invalid, rotated and incompatible entries are misses, never provider input.
    return null;
  }
}
