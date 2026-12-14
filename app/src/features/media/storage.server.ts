import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { z } from "zod";
import { fileId, maxFileBytes } from "./model";
import { requestS3 } from "./s3.server";

const objectSize = z.int().min(0).max(maxFileBytes);

function objectKey(id: string) {
  const parsed = fileId.safeParse(id);
  if (!parsed.success) throw new Error("Invalid file ID");
  return `media/${parsed.data.toLowerCase()}`;
}

function localPath(key: string) {
  const root = process.env.PACENOTES_MEDIA_DIR || join(homedir(), ".pacenotes");
  if (!isAbsolute(root)) throw new Error("PACENOTES_MEDIA_DIR must be an absolute path");
  return join(root, key);
}

export async function putObject(id: string, bytes: Uint8Array): Promise<void> {
  const key = objectKey(id);
  if (!(bytes instanceof Uint8Array) || !objectSize.safeParse(bytes.byteLength).success) {
    throw new Error("Invalid file data");
  }
  try {
    if (await requestS3("PUT", key, bytes)) return;
    const path = localPath(key);
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    // Publish the file only after the complete write, as S3 does.
    const temporary = `${path}.${randomUUID()}`;
    try {
      await writeFile(temporary, bytes, { flag: "wx", mode: 0o600, flush: true });
      await rename(temporary, path);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
  } catch {
    throw new Error("Could not save the file");
  }
}

async function readLocal(path: string) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile()) throw new Error("Expected a file");
    const bytes = new Uint8Array(objectSize.parse(info.size));
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset);
      if (!bytesRead) throw new Error("Incomplete file");
      offset += bytesRead;
    }
    return bytes;
  } finally {
    await file.close();
  }
}

async function readRemote(response: Response) {
  if (!response.body) throw new Error("Missing file");
  const reader = response.body.getReader();
  try {
    const length = response.headers.get("content-length");
    const expected = length === null ? null : objectSize.parse(Number(length));
    // A chunked response has no length. Grow one bounded buffer instead of keeping all chunks.
    const buffer =
      expected === null
        ? new ArrayBuffer(0, { maxByteLength: maxFileBytes })
        : new ArrayBuffer(expected);
    const bytes = new Uint8Array(buffer);
    let offset = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const end = offset + value.byteLength;
      if (end > (expected ?? maxFileBytes)) throw new Error("File too large");
      if (buffer.resizable) buffer.resize(end);
      bytes.set(value, offset);
      offset = end;
    }
    if (expected !== null && offset !== expected) throw new Error("Incomplete file");
    return buffer.resizable ? new Uint8Array(buffer.transferToFixedLength()) : bytes;
  } catch (error) {
    await reader.cancel();
    throw error;
  }
}

export async function readObject(id: string): Promise<Uint8Array<ArrayBuffer>> {
  const key = objectKey(id);
  try {
    const response = await requestS3("GET", key);
    return response ? await readRemote(response) : await readLocal(localPath(key));
  } catch {
    // The original error can include a private path, an object key, or a provider URL.
    throw new Error("Could not read the file");
  }
}

export async function removeObject(id: string): Promise<void> {
  const key = objectKey(id);
  try {
    if (await requestS3("DELETE", key)) return;
    await rm(localPath(key), { force: true });
  } catch {
    throw new Error("Could not delete the file");
  }
}
