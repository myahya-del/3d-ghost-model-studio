type VideoChunk = { bytes: Uint8Array<ArrayBuffer>; time: number; key: boolean };
type Element = { size: number; parts: BlobPart[] };

function integer(value: number) {
  const bytes: number[] = [];
  do {
    bytes.unshift(value % 256);
    value = Math.floor(value / 256);
  } while (value);
  return Uint8Array.from(bytes);
}

function variableLength(value: number) {
  let width = 1;
  while (value >= 2 ** (7 * width) - 1) width++;
  const bytes = new Uint8Array(width);
  for (let index = width - 1; index >= 0; index--) {
    bytes[index] = value % 256;
    value = Math.floor(value / 256);
  }
  bytes[0] |= 1 << (8 - width);
  return bytes;
}

function element(id: number, ...children: (Element | Uint8Array<ArrayBuffer>)[]): Element {
  let size = 0;
  const parts: BlobPart[] = [];
  for (const child of children) {
    if (child instanceof Uint8Array) {
      size += child.length;
      parts.push(child);
    } else {
      size += child.size;
      for (const part of child.parts) parts.push(part);
    }
  }
  const header = integer(id);
  const length = variableLength(size);
  return { size: header.length + length.length + size, parts: [header, length, ...parts] };
}

const number = (id: number, value: number) => element(id, integer(value));
const string = (id: number, value: string) => element(id, new TextEncoder().encode(value));
const decimal = (id: number, value: number) => {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setFloat64(0, value);
  return element(id, bytes);
};

// Write VP8 frames in timestamp order with a duration and a seek point per keyframe cluster.
function webm(chunks: VideoChunk[], width: number, height: number, fps: number, duration: number) {
  const header = element(0x1a45dfa3, number(0x4286, 1), number(0x42f7, 1),
    number(0x42f2, 4), number(0x42f3, 8), string(0x4282, 'webm'),
    number(0x4287, 2), number(0x4285, 2));
  const info = element(0x1549a966, number(0x2ad7b1, 1_000_000), decimal(0x4489, duration * 1000),
    string(0x4d80, '3D Ghost Model Studio'), string(0x5741, '3D Ghost Model Studio'));
  const tracks = element(0x1654ae6b, element(0xae,
    number(0xd7, 1), number(0x73c5, 1), number(0x83, 1), string(0x86, 'V_VP8'),
    number(0x23e383, Math.round(1e9 / fps)), element(0xe0, number(0xb0, width), number(0xba, height))));
  const clusters: Element[] = [];
  const cues: Element[] = [];
  let position = info.size + tracks.size;
  let clusterTime = 0;
  let blocks: Element[] = [];
  const finishCluster = () => {
    if (!blocks.length) return;
    const cluster = element(0x1f43b675, number(0xe7, clusterTime), ...blocks);
    clusters.push(cluster);
    cues.push(element(0xbb, number(0xb3, clusterTime), element(0xb7, number(0xf7, 1), number(0xf1, position))));
    position += cluster.size;
    blocks = [];
  };
  for (const { bytes, time, key } of chunks) {
    if (key) {
      finishCluster();
      clusterTime = time;
    }
    const block = new Uint8Array([0x81, 0, 0, key ? 0x80 : 0]);
    new DataView(block.buffer).setInt16(1, time - clusterTime);
    blocks.push(element(0xa3, block, bytes));
  }
  finishCluster();
  const segment = element(0x18538067, info, tracks, ...clusters, element(0x1c53bb6b, ...cues));
  return new Blob([...header.parts, ...segment.parts], { type: 'video/webm' });
}

export async function encodeRotationVideo(
  canvas: HTMLCanvasElement, fps: number, duration: number, bitrate: number,
  drawFrame: (index: number, count: number) => void,
): Promise<Blob | undefined> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return;
  const { width, height } = canvas;
  const settings: VideoEncoderConfig = { codec: 'vp8', width, height, bitrate, framerate: fps };
  const support = await VideoEncoder.isConfigSupported(settings);
  if (!support.supported) return;

  const chunks: VideoChunk[] = [];
  let failure: DOMException | undefined;
  const encoder = new VideoEncoder({
    output(chunk) {
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      chunks.push({ bytes, time: Math.round(chunk.timestamp / 1000), key: chunk.type === 'key' });
    },
    error(error) { failure = error; },
  });
  try {
    encoder.configure(settings);
    const frameCount = fps * duration;
    for (let index = 0; index < frameCount; index++) {
      if (failure) throw failure;
      drawFrame(index, frameCount);
      const timestamp = Math.round(index * 1_000_000 / fps);
      const frame = new VideoFrame(canvas, {
        timestamp,
        duration: Math.round((index + 1) * 1_000_000 / fps) - timestamp,
        alpha: 'discard',
      });
      try {
        encoder.encode(frame, { keyFrame: index % fps === 0 });
      } finally {
        frame.close();
      }
      if (encoder.encodeQueueSize >= 4) await encoder.flush();
      if (index % 4 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
    await encoder.flush();
    if (failure) throw failure;
    if (chunks.length !== frameCount || !chunks[0].key) throw new Error('Incomplete video capture.');
    return webm(chunks, width, height, fps, duration);
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
}
