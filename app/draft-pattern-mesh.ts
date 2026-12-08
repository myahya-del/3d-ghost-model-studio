import { ShapeUtils, Vector2 } from 'three';
import { improveTriangles } from './draft-mesh-quality';
import type { DraftPiece, DraftProject } from './pattern-engine';

const EDGE_SAMPLE_CM = 2.4;
const INTERIOR_EDGE_CM = 3.5;
const key = (a: number, b: number) => a < b ? `${a}:${b}` : `${b}:${a}`;
const edgeKey = (piece: string, edge: number) => JSON.stringify([piece, edge]);

export function samplePatternEdge(piece: DraftPiece, edge: number) {
  const a = piece.points[edge];
  const b = piece.points[(edge + 1) % piece.points.length];
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const bend = piece.curves?.[edge] ?? 0;
  const divisions = bend ? 12 : 1;
  return Array.from({ length: divisions + 1 }, (_, index) => {
    const t = index / divisions;
    const offset = 4 * t * (1 - t) * bend / Math.max(.001, length);
    return new Vector2(a.x + (b.x - a.x) * t - (b.y - a.y) * offset,
      a.y + (b.y - a.y) * t + (b.x - a.x) * offset);
  });
}

function polyline(points: Vector2[]) {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + points[i].distanceTo(points[i - 1]));
  const length = lengths.at(-1)!;
  return {
    length,
    fractions: lengths.map(value => value / length),
    at(fraction: number) {
      const target = length * fraction;
      let i = 1;
      while (i < lengths.length - 1 && lengths[i] < target) i++;
      return points[i - 1].clone().lerp(points[i], (target - lengths[i - 1]) / (lengths[i] - lengths[i - 1]));
    },
  };
}

type Edge = {
  path: ReturnType<typeof polyline>;
  links: { edge: Edge; flip: boolean }[];
  starts: number[];
  points: Vector2[];
  parameters: number[];
};

export type PatternMesh = {
  piece: DraftPiece;
  flat: Vector2[];
  indices: number[];
  boundary: number[][];
  parameters: number[][];
  corners: number[];
};

export function meshDraftPatterns(draft: DraftProject) {
  const edges = new Map<string, Edge>();
  for (const piece of draft.pieces) {
    piece.points.forEach((_, edge) => {
      edges.set(edgeKey(piece.id, edge), {
        path: polyline(samplePatternEdge(piece, edge)), links: [], starts: [], points: [], parameters: [],
      });
    });
  }
  for (const seam of draft.seams) {
    const a = edges.get(edgeKey(seam.a, seam.edgeA))!;
    const b = edges.get(edgeKey(seam.b, seam.edgeB))!;
    a.links.push({ edge: b, flip: seam.reverse });
    b.links.push({ edge: a, flip: seam.reverse });
    if (seam.start !== undefined) a.starts.push(seam.start);
  }

  const visited = new Set<Edge>();
  for (const root of edges.values()) {
    if (visited.has(root)) continue;
    const component = new Map<Edge, boolean>([[root, false]]);
    const todo = [root];
    let longest = root.path.length;
    let symmetric = false;
    while (todo.length) {
      const edge = todo.pop()!;
      visited.add(edge);
      longest = Math.max(longest, edge.path.length);
      const orientation = component.get(edge)!;
      for (const neighbor of edge.links) {
        const flip = orientation !== neighbor.flip;
        if (component.has(neighbor.edge)) {
          symmetric ||= component.get(neighbor.edge) !== flip;
          continue;
        }
        component.set(neighbor.edge, flip);
        todo.push(neighbor.edge);
      }
    }
    // Every sewn edge shares the same normalized arc-length stations. This
    // preserves continuous seams even when the cut edges have unequal lengths.
    const count = Math.max(1, Math.ceil(longest / EDGE_SAMPLE_CM));
    const stations = new Set(Array.from({ length: count + 1 }, (_, i) => Math.round(1e7 * i / count)));
    for (const [edge, flip] of component) {
      for (const t of [...edge.path.fractions, ...edge.starts]) {
        const station = Math.round(1e7 * (flip ? 1 - t : t));
        stations.add(station);
        if (symmetric) stations.add(1e7 - station);
      }
    }
    const parameters = [...stations].sort((a, b) => a - b).map(n => n / 1e7);
    for (const [edge, flip] of component) {
      edge.parameters = flip ? parameters.map(t => 1 - t).reverse() : parameters;
      edge.points = edge.parameters.map(t => edge.path.at(t));
    }
  }
  return draft.pieces.map(piece => {
    const boundaries = piece.points.map((_, i) => edges.get(edgeKey(piece.id, i))!);
    return triangulate(piece, boundaries);
  });
}

function triangulate(piece: DraftPiece, edges: Edge[]): PatternMesh {
  const flat: Vector2[] = [];
  const corners: number[] = [];
  const boundary: number[][] = [];
  for (const edge of edges) {
    corners.push(flat.length);
    const chain = edge.points.map((_, i) => flat.length + i);
    flat.push(...edge.points.slice(0, -1));
    boundary.push(chain);
  }
  boundary.at(-1)![boundary.at(-1)!.length - 1] = 0;
  const outlineCount = flat.length;
  // Triangulate a simple ring, then restore only the stations on its border.
  // Including collinear stations in Earcut can produce zero-area faces and
  // leave multiple layers of triangles on the same sewing edge.
  const outline = flat.map((_, i) => i).filter(i => {
    const previous = flat[(i + outlineCount - 1) % outlineCount];
    const next = flat[(i + 1) % outlineCount];
    const incoming = flat[i].clone().sub(previous), outgoing = next.clone().sub(flat[i]);
    return incoming.dot(outgoing) <= 0 || Math.abs(incoming.cross(outgoing)) > 1e-10;
  });
  const flatTriangles = ShapeUtils.triangulateShape(outline.map(i => flat[i]), []);
  if (!flatTriangles.length) throw Error(`${piece.name}: outline cannot be meshed.`);
  let indices: number[] = [];
  const fixedEdges = new Set<string>();
  for (let i = 0; i < outlineCount; i++) fixedEdges.add(key(i, (i + 1) % outlineCount));
  const borderStations = new Map<string, number[]>();
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    const between: number[] = [];
    for (let j = (a + 1) % outlineCount; j !== b; j = (j + 1) % outlineCount) between.push(j);
    if (between.length) {
      borderStations.set(`${a}:${b}`, between);
      borderStations.set(`${b}:${a}`, between.slice().reverse());
    }
  }

  for (const face of flatTriangles) {
    const triangle = face.map(index => outline[index]);
    const rim: number[] = [];
    for (let corner = 0; corner < 3; corner++) {
      const a = triangle[corner], b = triangle[(corner + 1) % 3];
      rim.push(a, ...(borderStations.get(`${a}:${b}`) ?? []));
    }
    if (rim.length === 3) {
      indices.push(...triangle);
    } else {
      const center = flat.length;
      flat.push(flat[triangle[0]].clone().add(flat[triangle[1]]).add(flat[triangle[2]]).multiplyScalar(1 / 3));
      rim.forEach((a, i) => indices.push(a, rim[(i + 1) % rim.length], center));
    }
  }

  indices = improveTriangles(flat, indices);
  for (let level = 0; level < 10; level++) {
    const splits = new Map<string, number>();
    const split = (a: number, b: number) => {
      const edge = key(a, b);
      if (fixedEdges.has(edge) || flat[a].distanceToSquared(flat[b]) <= INTERIOR_EDGE_CM ** 2) return -1;
      const previous = splits.get(edge);
      if (previous !== undefined) return previous;
      splits.set(edge, flat.length);
      flat.push(flat[a].clone().lerp(flat[b], .5));
      return flat.length - 1;
    };
    const refined: number[] = [];
    for (let i = 0; i < indices.length; i += 3) {
      const v = indices.slice(i, i + 3);
      const m = v.map((a, side) => split(a, v[(side + 1) % 3]));
      const count = m.filter(index => index >= 0).length;
      if (count === 0) refined.push(...v);
      if (count === 1) {
        const k = m.findIndex(index => index >= 0);
        const a = v[k], b = v[(k + 1) % 3], c = v[(k + 2) % 3];
        refined.push(a, m[k], c, m[k], b, c);
      }
      if (count === 2) {
        const k = (m.findIndex(index => index < 0) + 2) % 3;
        const a = v[k], b = v[(k + 1) % 3], c = v[(k + 2) % 3];
        const ab = m[k], ca = m[(k + 2) % 3];
        refined.push(a, ab, ca, ab, b, c, ab, c, ca);
      }
      if (count === 3) {
        refined.push(v[0], m[0], m[2], m[0], v[1], m[1], m[2], m[1], v[2], m[0], m[1], m[2]);
      }
    }
    indices = refined;
    if (!splits.size) break;
  }
  return { piece, flat, indices: improveTriangles(flat, indices), boundary, corners,
    parameters: edges.map(edge => edge.parameters) };
}
