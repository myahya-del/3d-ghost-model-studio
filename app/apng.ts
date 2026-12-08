const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const CHUNK_TYPE = new TextEncoder();
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  return crc;
});

export function createAnimation(width: number, height: number, count: number, fps: number) {
  const parts: BlobPart[] = [PNG_SIGNATURE];
  let sequence = 0;
  let frame = 0;
  let header: Uint8Array | undefined;

  const chunk = (type: string, payload: Uint8Array, frameSequence?: number) => {
    const prefix = frameSequence === undefined ? 0 : 4;
    const bytes = new Uint8Array(payload.length + prefix + 12);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, payload.length + prefix);
    bytes.set(CHUNK_TYPE.encode(type), 4);
    if (frameSequence !== undefined) view.setUint32(8, frameSequence);
    bytes.set(payload, 8 + prefix);
    let crc = 0xffffffff;
    for (let i = 4; i < bytes.length - 4; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 0xff];
    view.setUint32(bytes.length - 4, crc ^ 0xffffffff);
    parts.push(bytes);
  };

  return {
    async add(png: Blob) {
      const bytes = new Uint8Array(await png.arrayBuffer());
      const view = new DataView(bytes.buffer);
      if (bytes.length < 33 || !PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)
        || view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452
        || view.getUint32(16) !== width || view.getUint32(20) !== height) {
        throw new Error('The browser returned an invalid PNG frame.');
      }
      const currentHeader = bytes.subarray(16, 29);
      if (header && !header.every((byte, index) => byte === currentHeader[index])) {
        throw new Error('The browser changed the PNG format during capture.');
      }
      if (!header) {
        header = currentHeader.slice();
        parts.push(bytes.subarray(8, 33)); // Reuse the original IHDR and its CRC.
        const animation = new Uint8Array(8);
        new DataView(animation.buffer).setUint32(0, count);
        chunk('acTL', animation);
      }
      const control = new Uint8Array(26);
      const controlView = new DataView(control.buffer);
      controlView.setUint32(0, sequence++);
      controlView.setUint32(4, width);
      controlView.setUint32(8, height);
      controlView.setUint16(20, 1);
      controlView.setUint16(22, fps);
      chunk('fcTL', control);

      let hasImageData = false;
      for (let offset = 33; offset + 12 <= bytes.length;) {
        const length = view.getUint32(offset);
        const next = offset + length + 12;
        if (next > bytes.length) throw new Error('The browser returned an incomplete PNG frame.');
        const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
        if (type === 'IDAT') {
          hasImageData = true;
          if (frame === 0) parts.push(bytes.subarray(offset, next));
          else chunk('fdAT', bytes.subarray(offset + 8, next - 4), sequence++);
        } else if (frame === 0 && ['sRGB', 'gAMA', 'cHRM', 'iCCP', 'PLTE', 'tRNS'].includes(type)) {
          parts.push(bytes.subarray(offset, next));
        } else if (type === 'IEND') {
          break;
        }
        offset = next;
      }
      if (!hasImageData) throw new Error('The browser returned an empty PNG frame.');
      frame++;
    },
    finish() {
      if (frame !== count) throw new Error('Incomplete animation capture.');
      chunk('IEND', new Uint8Array());
      return new Blob(parts, { type: 'image/png' });
    },
  };
}
