import { createHash, createHmac } from "node:crypto";
import { z } from "zod";

const settings = z.object({
  bucket: z
    .string()
    .min(3)
    .max(63)
    .regex(/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/),
  region: z.string().regex(/^[a-z0-9-]+$/),
  accessKeyId: z.string().regex(/^[^\s,/]+$/),
  secretAccessKey: z.string().regex(/\S/),
  sessionToken: z.string().regex(/^\S+$/).optional(),
  endpoint: z.url({ protocol: /^https?$/ }).optional(),
});
type Settings = z.infer<typeof settings>;

function objectUrl({ bucket, region, endpoint }: Settings, key: string) {
  if (endpoint) {
    const url = new URL(endpoint);
    const loopback = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/.test(url.hostname);
    if (
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      /[?#]/.test(endpoint) ||
      (url.protocol !== "https:" && !loopback)
    ) {
      throw new Error("Invalid S3 endpoint");
    }
    url.pathname = `/${bucket}/${key}`;
    return url;
  }
  const domain = region.startsWith("cn-") ? "amazonaws.com.cn" : "amazonaws.com";
  const host = `s3.${region}.${domain}`;
  // The AWS wildcard certificate covers only one label before the service name.
  return bucket.includes(".")
    ? new URL(`https://${host}/${bucket}/${key}`)
    : new URL(`https://${bucket}.${host}/${key}`);
}

function hash(value: string | Uint8Array) {
  return createHash("sha256").update(value).digest("hex");
}

const emptyPayloadHash = hash("");

function hmac(key: string | Buffer, value: string) {
  return createHmac("sha256", key).update(value).digest();
}

function signedHeaders(config: Settings, method: string, url: URL, payloadHash: string) {
  const time = new Date().toISOString().replace(/[-:]|\.\d{3}/g, "");
  const day = time.slice(0, 8);
  const scope = `${day}/${config.region}/s3/aws4_request`;
  // SigV4 requires sorted names. The bucket and object key use only unreserved characters.
  const headers: Record<string, string> = {
    host: url.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": time,
  };
  if (config.sessionToken) headers["x-amz-security-token"] = config.sessionToken;
  const names = Object.keys(headers);
  const signed = names.join(";");
  const fields = names.map((name) => `${name}:${headers[name]}\n`).join("");
  const request = `${method}\n${url.pathname}\n\n${fields}\n${signed}\n${payloadHash}`;
  const message = `AWS4-HMAC-SHA256\n${time}\n${scope}\n${hash(request)}`;
  const dateKey = hmac(`AWS4${config.secretAccessKey}`, day);
  const regionKey = hmac(dateKey, config.region);
  const signingKey = hmac(hmac(regionKey, "s3"), "aws4_request");
  const signature = hmac(signingKey, message).toString("hex");
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signed}, Signature=${signature}`;
  headers["accept-encoding"] = "identity";
  return headers;
}

function hasArrayBuffer(bytes: Uint8Array): bytes is Uint8Array<ArrayBuffer> {
  return bytes.buffer instanceof ArrayBuffer;
}

// Only an unconfigured store returns null. An S3 failure must never select local storage.
export async function requestS3(method: "GET" | "PUT" | "DELETE", key: string, bytes?: Uint8Array) {
  const options = {
    bucket: process.env.PACENOTES_S3_BUCKET,
    region: process.env.PACENOTES_S3_REGION,
    accessKeyId: process.env.PACENOTES_S3_ACCESS_KEY_ID,
    secretAccessKey: process.env.PACENOTES_S3_SECRET_ACCESS_KEY,
    sessionToken: process.env.PACENOTES_S3_SESSION_TOKEN || undefined,
    endpoint: process.env.PACENOTES_S3_ENDPOINT || undefined,
  };
  if (!Object.values(options).some(Boolean)) return null;
  const parsed = settings.safeParse(options);
  if (!parsed.success) throw new Error("Invalid S3 settings");
  const url = objectUrl(parsed.data, key);
  const body = bytes && !hasArrayBuffer(bytes) ? new Uint8Array(bytes) : bytes;
  const response = await fetch(url, {
    method,
    headers: signedHeaders(parsed.data, method, url, body ? hash(body) : emptyPayloadHash),
    ...(body && { body }),
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  if (method === "GET" && response.status === 200) return response;
  await response.body?.cancel();
  if (method === "DELETE" && response.status === 404) return response;
  if (!response.ok || method === "GET") throw new Error("S3 request failed");
  return response;
}
