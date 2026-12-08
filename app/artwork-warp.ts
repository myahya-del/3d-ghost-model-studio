export type ArtPoint = { x: number; y: number };

const grid = Array.from({ length: 9 }, (_, i) => ({ x: (i % 3) / 2 - .5, y: Math.floor(i / 3) / 2 - .5 }));
const triangles = [[0, 1, 4], [0, 4, 3], [1, 2, 5], [1, 5, 4], [3, 4, 7], [3, 7, 6], [4, 5, 8], [4, 8, 7]];
export const WARP_CORNERS = [0, 2, 6, 8];
export const warpPoints = (offsets?: ArtPoint[]) =>
  grid.map(({ x, y }, i) => ({ x: x + (offsets?.[i].x ?? 0), y: y + (offsets?.[i].y ?? 0) }));

export function moveWarpPoint(points: ArtPoint[], index: number, offset: ArtPoint, cornersOnly: boolean) {
  const offsets = points.map((point, i) => i === index ? offset : { x: point.x - grid[i].x, y: point.y - grid[i].y });
  if (!cornersOnly) return offsets;
  return grid.map(({ x, y }) => {
    const u = x + .5, v = y + .5;
    const weights = [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v];
    return {
      x: WARP_CORNERS.reduce((sum, corner, i) => sum + weights[i] * offsets[corner].x, 0),
      y: WARP_CORNERS.reduce((sum, corner, i) => sum + weights[i] * offsets[corner].y, 0),
    };
  });
}

function affine(a: ArtPoint, b: ArtPoint, c: ArtPoint) {
  const dx = b.x - a.x, dy = b.y - a.y, ex = c.x - a.x, ey = c.y - a.y;
  const det = dx * ey - dy * ex;
  if (Math.abs(det) < 1e-7) return null;
  return { a, uX: ey / det, uY: -ex / det, vX: -dy / det, vY: dx / det };
}

export function unwarpPoint(point: ArtPoint, offsets?: ArtPoint[]) {
  if (!offsets) return point;
  const points = warpPoints(offsets);
  for (const [a, b, c] of triangles) {
    const transform = affine(points[a], points[b], points[c]);
    if (!transform) continue;
    const x = point.x - transform.a.x, y = point.y - transform.a.y;
    const u = x * transform.uX + y * transform.uY, v = x * transform.vX + y * transform.vY;
    if (u < 0 || v < 0 || u + v > 1) continue;
    const source = [grid[a], grid[b], grid[c]];
    return { x: source[0].x * (1 - u - v) + source[1].x * u + source[2].x * v,
      y: source[0].y * (1 - u - v) + source[1].y * u + source[2].y * v };
  }
  return point;
}

type Warped = { image: HTMLCanvasElement; x: number; y: number; w: number; h: number };
const cachedWarps = new WeakMap<HTMLCanvasElement, { key: string; warp: Warped }>();

export function warpArtwork(source: HTMLCanvasElement, offsets: ArtPoint[], resolution: number): Warped {
  const key = JSON.stringify([resolution, offsets]);
  const cached = cachedWarps.get(source);
  if (cached?.key === key) return cached.warp;
  const points = warpPoints(offsets);
  const minX = Math.min(...points.map(p => p.x)), minY = Math.min(...points.map(p => p.y));
  const w = Math.max(.01, Math.max(...points.map(p => p.x)) - minX);
  const h = Math.max(.01, Math.max(...points.map(p => p.y)) - minY);
  const ratio = Math.min(1, resolution / Math.max(source.width * w, source.height * h));
  const width = Math.max(1, Math.round(source.width * ratio)), height = Math.max(1, Math.round(source.height * ratio));
  const sample = document.createElement('canvas');
  sample.width = width;
  sample.height = height;
  const sc = sample.getContext('2d', { willReadFrequently: true })!;
  sc.drawImage(source, 0, 0, width, height);
  const input = sc.getImageData(0, 0, width, height).data;
  const image = document.createElement('canvas');
  image.width = Math.max(1, Math.ceil(w * width));
  image.height = Math.max(1, Math.ceil(h * height));
  const ctx = image.getContext('2d')!, output = ctx.createImageData(image.width, image.height);
  const pixels = points.map(p => ({ x: (p.x - minX) * image.width / w, y: (p.y - minY) * image.height / h }));

  // Sample the source in each triangle. Shared edges have a single pixel owner,
  // including for translucent artwork, so interior pins do not leave hairlines.
  for (const [i, j, k] of triangles) {
    const vertices = [pixels[i], pixels[j], pixels[k]];
    const transform = affine(vertices[0], vertices[1], vertices[2]);
    if (!transform) continue;
    const [a, b, c] = [grid[i], grid[j], grid[k]];
    const xStart = Math.max(0, Math.floor(Math.min(...vertices.map(p => p.x))));
    const yStart = Math.max(0, Math.floor(Math.min(...vertices.map(p => p.y))));
    const xEnd = Math.min(image.width, Math.ceil(Math.max(...vertices.map(p => p.x))));
    const yEnd = Math.min(image.height, Math.ceil(Math.max(...vertices.map(p => p.y))));
    for (let y = yStart; y < yEnd; y++) for (let x = xStart; x < xEnd; x++) {
      const px = x + .5 - transform.a.x, py = y + .5 - transform.a.y;
      const u = px * transform.uX + py * transform.uY, v = px * transform.vX + py * transform.vY;
      if (u < -1e-7 || v < -1e-7 || u + v > 1 + 1e-7) continue;
      const sx = Math.min(width - 1, Math.max(0, (a.x + .5 + (b.x - a.x) * u + (c.x - a.x) * v) * width - .5));
      const sy = Math.min(height - 1, Math.max(0, (a.y + .5 + (b.y - a.y) * u + (c.y - a.y) * v) * height - .5));
      const ix = Math.floor(sx), iy = Math.floor(sy), dx = sx - ix, dy = sy - iy;
      const p = (iy * width + ix) * 4, q = p + (ix + 1 < width ? 4 : 0);
      const r = p + (iy + 1 < height ? width * 4 : 0), s = r + (q - p);
      const ap = input[p + 3] * (1 - dx) * (1 - dy), aq = input[q + 3] * dx * (1 - dy);
      const ar = input[r + 3] * (1 - dx) * dy, alphaLast = input[s + 3] * dx * dy;
      const alpha = ap + aq + ar + alphaLast, target = (y * image.width + x) * 4;
      output.data[target + 3] = alpha;
      if (alpha > 0) for (let channel = 0; channel < 3; channel++) {
        output.data[target + channel] =
          (input[p + channel] * ap + input[q + channel] * aq + input[r + channel] * ar + input[s + channel] * alphaLast) / alpha;
      }
    }
  }
  ctx.putImageData(output, 0, 0);
  const warp = { image, x: minX, y: minY, w, h };
  cachedWarps.set(source, { key, warp });
  return warp;
}
