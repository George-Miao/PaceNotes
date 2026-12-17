import { authConfig } from "../auth/config.server.ts";

export function gohanOrigin(): string | null {
  const raw = process.env.PACENOTES_GOHAN_URL;
  if (!raw) return null;
  const url = URL.parse(raw);
  if (
    !url ||
    !/^https?:\/\/[^/?#\\@\s*]+\/?$/.test(raw) ||
    (url.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
  ) {
    throw new Error("PACENOTES_GOHAN_URL must be an HTTPS origin or a loopback development origin");
  }
  return url.origin;
}

export function gohanEncryptionKey(): Buffer | null {
  const key = process.env.PACENOTES_GOHAN_ENCRYPTION_KEY;
  if (!key) return null;
  if (!/^[a-fA-F0-9]{64}$/.test(key))
    throw new Error("PACENOTES_GOHAN_ENCRYPTION_KEY must contain 32 hex-encoded bytes");
  return Buffer.from(key, "hex");
}

export function gohanConnectable(): boolean {
  return gohanOrigin() !== null && authConfig() !== null && gohanEncryptionKey() !== null;
}
