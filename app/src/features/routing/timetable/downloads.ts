import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";
import { snapshots } from "./regional";
import { HttpError, japanDay } from "./types";

const curl = promisify(execFile);
const userAgent = "PaceNotes MOTIS feed builder";
const maxBytes = 128 * 1024 * 1024;

export function hash(bytes: Uint8Array | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function getPublic(url: string): Promise<Uint8Array> {
  const parsed = new URL(url);
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new Error("Invalid feed URL");
  }
  // Aichi redirects back to the same URL with cookies. Yamaguchi requires curl's TLS handshake.
  if (snapshots.has(url) || parsed.hostname === "yamaguchi-opendata.jp") {
    const { stdout } = await curl(
      "curl",
      [
        "-q",
        "-sL",
        "--cookie",
        "",
        "--proto",
        "=https",
        "--max-time",
        "120",
        "-A",
        userAgent,
        "--write-out",
        "%{http_code}",
        "--url",
        url,
      ],
      {
        encoding: "buffer",
        maxBuffer: maxBytes,
        env: { PATH: process.env.PATH, SSL_CERT_FILE: process.env.SSL_CERT_FILE },
      },
    );
    const status = Number(stdout.subarray(-3).toString());
    const snapshot = snapshots.get(url);
    if (status === 403 && snapshot) {
      console.info("MOTIS: using municipal snapshot after HTTP 403");
      return readFileSync(join("snapshots", `${snapshot}.zip`));
    }
    if (status !== 200) throw new HttpError(status);
    return stdout.subarray(0, -3);
  }
  const response = await fetch(url, {
    headers: { "user-agent": userAgent },
    signal: AbortSignal.timeout(600_000),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new HttpError(response.status);
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxBytes) throw new Error("Feed too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

// The worker owns this directory. Do not advance freshness on failure, or let a
// removed feed or rejected credential silently fall back to a previous version.
export async function cached<T>(
  directory: string,
  url: string,
  today: string,
  fetchBytes: (url: string) => Promise<Uint8Array>,
  validate: (bytes: Uint8Array) => T,
): Promise<T> {
  const file = join(directory, hash(url));
  const previous = existsSync(file) && statSync(file);
  if (previous && japanDay(previous.mtimeMs) === today) {
    return validate(readFileSync(file));
  }
  let bytes: Uint8Array;
  for (let attempt = 0; ; attempt++) {
    try {
      bytes = await fetchBytes(url);
      break;
    } catch (error) {
      if (error instanceof HttpError && error.status < 500 && error.status !== 429) throw error;
      if (attempt === 2) {
        if (!previous) throw error;
        console.warn("MOTIS: using cached schedule after a network failure");
        return validate(readFileSync(file));
      }
      await setTimeout(1000 * 2 ** attempt);
    }
  }
  const result = validate(bytes);
  writeFileSync(`${file}.part`, bytes, { mode: 0o600 });
  renameSync(`${file}.part`, file);
  return result;
}
