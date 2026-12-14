// The editor encodes every cover as a bounded JPEG. Do not serve arbitrary files inline.
export function isCover(data: Uint8Array): boolean {
  if (data[0] !== 0xff || data[1] !== 0xd8 || data.at(-2) !== 0xff || data.at(-1) !== 0xd9) {
    return false;
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let frame = false;
  let offset = 2;
  while (offset + 4 <= data.length) {
    if (data[offset] !== 0xff) return false;
    const marker = data[offset + 1];
    const length = view.getUint16(offset + 2);
    if (length < 2 || offset + 2 + length >= data.length - 2) return false;
    if (marker === 0xc0 || marker === 0xc2) {
      if (length < 11 || frame) return false;
      const height = view.getUint16(offset + 5);
      const width = view.getUint16(offset + 7);
      if (!width || !height || width > 1280 || height > 1280) return false;
      frame = true;
    }
    if (marker === 0xda) return frame && length >= 8;
    offset += length + 2;
  }
  return false;
}
