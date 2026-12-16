const maxBytes = 2 * 1024 * 1024;

export async function readImage(response: Response) {
  const { body } = response;
  if (!body) return null;
  if (Number(response.headers.get("content-length")) > maxBytes) {
    await body.cancel();
    return null;
  }

  // Grow with the image instead of retaining chunks and their backing buffers.
  const buffer = new ArrayBuffer(0, { maxByteLength: maxBytes });
  const bytes = new Uint8Array(buffer);
  for await (const chunk of body) {
    const offset = buffer.byteLength;
    const end = offset + chunk.byteLength;
    if (end > maxBytes) return null; // Exiting the loop cancels the stream.
    buffer.resize(end);
    bytes.set(chunk, offset);
  }
  return Buffer.from(buffer.transferToFixedLength());
}
