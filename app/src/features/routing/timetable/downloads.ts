import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { get as httpGet, type IncomingMessage } from "node:http";
import { get as httpsGet } from "node:https";
import { isIP } from "node:net";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";
import { z } from "zod";
import { destination, InvalidDestination } from "./destination";
import { snapshots } from "./regional";
import { HttpError, japanDay } from "./types";

const curl = promisify(execFile);
const userAgent = "PaceNotes MOTIS feed builder";
const maxBytes = 128 * 1024 * 1024;

export function hash(bytes: Uint8Array | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

const redirects = new Set([301, 302, 303, 307, 308]);

async function request(url: URL, address: string, signal: AbortSignal) {
  const get = url.protocol === "https:" ? httpsGet : httpGet;
  const { promise, resolve, reject } = Promise.withResolvers<IncomingMessage>();
  // Keep the original authority for Host, SNI and certificate validation, but
  // never let the socket resolve the publisher's hostname a second time.
  get(
    url,
    {
      signal,
      family: isIP(address),
      lookup: (_host, _options, done) => done(null, address, isIP(address)),
      headers: { "user-agent": userAgent, "accept-encoding": "identity" },
    },
    resolve,
  ).on("error", reject);
  const response = await promise;
  const status = response.statusCode ?? 0;
  if (status !== 200) {
    response.destroy();
    return { status, location: response.headers.location, bytes: undefined };
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response) {
    size += chunk.length;
    if (size > maxBytes) throw new Error("Feed too large");
    chunks.push(chunk);
  }
  return { status, location: undefined, bytes: Buffer.concat(chunks, size) };
}

const cookieHeaders = z.object({ "set-cookie": z.array(z.string()).optional() });

// Aichi redirects back with cookies. Yamaguchi requires curl's TLS handshake.
// Never let curl follow a redirect itself, even for these fixed publishers.
async function municipal(
  url: URL,
  address: string,
  cookies: Map<string, string>,
  signal: AbortSignal,
) {
  const { stdout, stderr } = await curl(
    "curl",
    [
      "-q",
      "--silent",
      "--globoff",
      "--proto",
      "=https",
      "--max-time",
      "120",
      "--connect-to",
      `::${isIP(address) === 6 ? `[${address}]` : address}:443`,
      "--cookie",
      [...cookies.values()].join("; "),
      "-A",
      userAgent,
      "--write-out",
      "%{stderr}%{http_code}\\n%{redirect_url}\\n%{header_json}",
      "--url",
      url.href,
    ],
    {
      signal,
      encoding: "buffer",
      maxBuffer: maxBytes,
      env: { PATH: process.env.PATH, SSL_CERT_FILE: process.env.SSL_CERT_FILE },
    },
  );
  const output = stderr.toString();
  const status = Number(output.slice(0, 3));
  const end = output.indexOf("\n", 4);
  const location = output.slice(4, end);
  if (redirects.has(status)) {
    const values = cookieHeaders.parse(JSON.parse(output.slice(end + 1)))["set-cookie"] ?? [];
    for (const value of values) {
      const pair = value.split(";", 1)[0];
      if (pair?.includes("=")) cookies.set(pair.slice(0, pair.indexOf("=")), pair);
    }
  }
  return { status, location, bytes: stdout };
}

export async function getPublic(url: string): Promise<Uint8Array> {
  const original = new URL(url);
  const snapshot = snapshots.get(url);
  const cookies =
    snapshot || original.hostname === "yamaguchi-opendata.jp" ? new Map<string, string>() : null;
  const signal = AbortSignal.timeout(600_000);
  let target = original;
  for (let hop = 0; hop <= 10; hop++) {
    const address = await destination(target);
    const { status, location, bytes } =
      cookies && target.origin === original.origin
        ? await municipal(target, address, cookies, signal)
        : await request(target, address, signal);
    if (status === 200 && bytes) return bytes;
    if (status === 403 && snapshot) {
      console.info("MOTIS: using municipal snapshot after HTTP 403");
      return readFileSync(join("snapshots", `${snapshot}.zip`));
    }
    if (!redirects.has(status) || !location) throw new HttpError(status);
    target = new URL(location, target);
  }
  throw new InvalidDestination();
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
      if (error instanceof InvalidDestination) throw error;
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
