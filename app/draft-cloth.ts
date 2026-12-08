import { BufferAttribute, BufferGeometry, Float32BufferAttribute, Triangle, Vector2, Vector3 } from 'three';
import { meshDraftPatterns, type PatternMesh } from './draft-pattern-mesh';
import { createTopFit } from './hoodie-fit';
import { createPantsFit } from './pants-fit';
import { createSkirtFit, createTankFit } from './draft-wearables';
import { DraftBodyContact, type ClothFace } from './draft-contact';
import type { BodyCollider } from './body-collider';
import type { DraftPiece, DraftPhysics, DraftProject } from './pattern-engine';

export const DEFAULT_PHYSICS: DraftPhysics = {
  thicknessMm: 6, friction: .35, damping: .035, substeps: 3, selfCollision: true,
};

type DistanceConstraint = { a: number; b: number; rest: number; bend: boolean; lambda: number };
type SewnPair = { a: number; b: number; seam: true };
type PatchAnchor = { id: number; face: ClothFace; weights: [number, number, number]; offset: number[] };
export type ClothPanel = PatternMesh & { start: number; count: number; uv: number[] };

const clamp = (n: number, a = 0, b = 1) => Math.max(a, Math.min(b, n));
const pairKey = (a: number, b: number) => a < b ? `${a}:${b}` : `${b}:${a}`;
const xyz = (p: number[], id: number) => new Vector3().fromArray(p, id * 3);

export class DraftCloth {
  readonly positions: number[] = [];
  readonly previous: number[] = [];
  readonly rest: number[] = [];
  readonly panels: ClothPanel[] = [];
  readonly constraints: SewnPair[] = [];
  readonly faces: ClothFace[] = [];
  readonly vertexRoots: number[];
  readonly pins = new Set<number>();
  readonly contact?: DraftBodyContact;
  readonly ready: boolean;
  steps = 0;
  rejectedSteps = 0;
  private readonly particles: number[];
  private readonly links: DistanceConstraint[] = [];
  private readonly neighbors = new Set<string>();
  private readonly patchAnchors: PatchAnchor[] = [];
  private readonly fitted: boolean;
  private readonly invalidFaces: boolean;

  constructor(public draft: DraftProject, collider?: BodyCollider) {
    this.fitted = !!draft.cut;
    const fitter = draft.cut === 'fitted-hoodie' || draft.cut === 'retail-hoodie' || draft.cut === 'mockup-hoodie-v2' || draft.cut === 'fitted-top' ? createTopFit(draft) : undefined;
    const separateFit = draft.cut === 'fitted-pants' ? createPantsFit(draft) : draft.cut === 'fitted-skirt' ? createSkirtFit(draft)
      : draft.cut === 'fitted-tank' ? createTankFit(draft) : undefined;
    for (const mesh of meshDraftPatterns(draft)) {
      const start = this.positions.length / 3;
      for (const v of mesh.flat) {
        const placed = fitter?.place(mesh.piece, v) ?? separateFit?.(mesh.piece, v) ?? this.arrangePanel(mesh.piece, v);
        placed.add(new Vector3(...mesh.piece.offset));
        this.positions.push(placed.x, placed.y, placed.z);
      }
      this.panels.push({ ...mesh, start, count: mesh.flat.length,
        uv: mesh.flat.flatMap(v => [v.x / 100, 1 - v.y / 100]),
        boundary: mesh.boundary.map(edge => edge.map(index => index + start)),
      });
    }

    const count = this.positions.length / 3;
    const parents = Array.from({ length: count }, (_, i) => i);
    const find = (id: number) => {
      let root = id;
      while (parents[root] !== root) root = parents[root];
      while (parents[id] !== root) {
        const next = parents[id];
        parents[id] = root;
        id = next;
      }
      return root;
    };
    const byId = new Map(this.panels.map(panel => [panel.piece.id, panel]));
    for (const seam of draft.seams) {
      const panel = byId.get(seam.a)!;
      const a = panel.boundary[seam.edgeA];
      const b = byId.get(seam.b)!.boundary[seam.edgeB];
      const start = seam.start ?? 0;
      if (start >= 1) continue;
      for (let i = 0; i < a.length; i++) {
        if (panel.parameters[seam.edgeA][i] + 1e-7 < start) continue;
        const second = b[seam.reverse ? b.length - i - 1 : i];
        const rootA = find(a[i]), rootB = find(second);
        if (rootA !== rootB) parents[rootB] = rootA;
        this.constraints.push({ a: a[i], b: second, seam: true });
      }
    }
    this.vertexRoots = parents.map((_, id) => find(id));
    this.particles = this.vertexRoots.filter((root, id) => root === id);
    this.averageSeamPositions();
    for (const panel of this.panels) {
      const { piece, start, corners, indices } = panel;
      for (const corner of piece.pinned) this.pins.add(this.vertexRoots[start + corners[corner]]);
      this.faceOutwards(panel);
      for (let t = 0; t < indices.length; t += 3) {
        this.faces.push([
          this.vertexRoots[start + indices[t]], this.vertexRoots[start + indices[t + 1]],
          this.vertexRoots[start + indices[t + 2]],
        ]);
      }
    }
    this.invalidFaces = this.faces.some(([a, b, c]) => a === b || a === c || b === c);
    if (!this.invalidFaces) this.orientAcrossSeams();

    if (collider) {
      this.contact = new DraftBodyContact(collider, this.particles, this.faces, count);
      const margin = this.clearance();
      for (let pass = 0; pass < 12; pass++) {
        this.contact.projectVertices(this.positions, margin);
        this.contact.projectFaces(this.positions, margin);
        if (this.contact.isClear(this.positions)) break;
      }
    }
    this.copySeamPositions();
    for (const coordinate of this.positions) {
      this.rest.push(coordinate);
      this.previous.push(coordinate);
    }
    const edges = new Map<string, number>();
    const bends = new Set<string>();
    for (const panel of this.panels) {
      for (let t = 0; t < panel.indices.length; t += 3) {
        for (let k = 0; k < 3; k++) {
          const localA = panel.indices[t + k], localB = panel.indices[t + (k + 1) % 3];
          const a = this.vertexRoots[panel.start + localA], b = this.vertexRoots[panel.start + localB];
          const opposite = this.vertexRoots[panel.start + panel.indices[t + (k + 2) % 3]];
          if (a === b) continue;
          const edge = pairKey(a, b);
          const prior = edges.get(edge);
          if (prior === undefined) {
            edges.set(edge, opposite);
            const distance = this.fitted ? this.distance(a, b) : panel.flat[localA].distanceTo(panel.flat[localB]) * .01;
            this.addLink(a, b, distance, false);
          } else if (prior !== opposite && !bends.has(pairKey(prior, opposite))) {
            bends.add(pairKey(prior, opposite));
            this.addLink(prior, opposite, this.distance(prior, opposite), true);
          }
        }
      }
    }
    for (const panel of this.panels) {
      const parent = panel.piece.attachTo && byId.get(panel.piece.attachTo);
      if (parent) this.attachPatch(panel, parent, fitter?.pocketPoint);
    }
    this.ready = !this.invalidFaces && this.checkPose();
  }

  private clearance() {
    return Math.max(.002, (this.draft.physics?.thicknessMm ?? DEFAULT_PHYSICS.thicknessMm) / 1000);
  }

  private averageSeamPositions() {
    const sums = new Float64Array(this.positions.length);
    const counts = new Uint32Array(this.vertexRoots.length);
    this.vertexRoots.forEach((root, id) => {
      counts[root]++;
      for (let axis = 0; axis < 3; axis++) sums[root * 3 + axis] += this.positions[id * 3 + axis];
    });
    for (const id of this.particles) {
      for (let axis = 0; axis < 3; axis++) this.positions[id * 3 + axis] = sums[id * 3 + axis] / counts[id];
    }
    this.copySeamPositions();
  }

  private copySeamPositions() {
    this.vertexRoots.forEach((root, id) => {
      if (id === root) return;
      const a = id * 3, b = root * 3;
      for (let axis = 0; axis < 3; axis++) this.positions[a + axis] = this.positions[b + axis];
    });
  }

  private addLink(a: number, b: number, rest: number, bend: boolean) {
    if (rest <= .00005) return;
    this.links.push({ a, b, rest, bend, lambda: 0 });
    this.neighbors.add(pairKey(a, b));
  }

  private arrangePanel(piece: DraftPiece, point: Vector2) {
    const draft = this.draft, { x, y } = point;
    const side = piece.placement.startsWith('left') ? -1 : 1;
    const height = draft.base === 'female' ? 1.86 : 2;
    const width = draft.chest / 2;
    if (draft.style === 'Wide-leg pants') {
      const angle = Math.PI * (x / (draft.chest / 4) + (piece.placement.endsWith('back') ? 1 : 0));
      const radius = draft.chest / (4 * Math.PI * 100);
      return new Vector3(side * .13 + Math.cos(angle) * radius, height * .52 - y / 100,
        Math.sin(angle) * radius);
    }
    if (piece.placement === 'collar') {
      const angle = x / Math.max(...piece.points.map(p => p.x)) * Math.PI * 2;
      return new Vector3(-Math.sin(angle) * .115, height * .836 + y * .01, Math.cos(angle) * .115 - .044);
    }
    if (piece.placement.endsWith('sleeve')) {
      const top = Math.max(...piece.points.filter(p => Math.abs(p.y) < 1e-5).map(p => p.x), 28);
      const bottom = piece.points.filter(p => Math.abs(p.y - draft.sleeve) < 1e-5);
      const wrist = bottom.length >= 2 ? Math.max(...bottom.map(p => p.x)) - Math.min(...bottom.map(p => p.x)) : top;
      const t = clamp(y / draft.sleeve);
      const leading = (top - wrist) * .5 * t, circumference = top + (wrist - top) * t;
      const angle = Math.PI * (1 - 2 * clamp((x - leading) / circumference));
      const size = circumference / (200 * Math.PI) + .02;
      const cx = width * .0042 + y * .0045, cy = height * .752 - y * .0075;
      return new Vector3(side * (cx + Math.cos(angle) * size * .82),
        cy + Math.cos(angle) * size * .55, -.056 + Math.sin(angle) * size + t * .066);
    }
    if (piece.placement.endsWith('hood')) {
      const rise = clamp((39 - y) / 39);
      return new Vector3(side * (.045 + .105 * Math.sin(Math.PI * rise)),
        height * .815 + rise * height * .21, .122 - x * .008);
    }
    if (piece.placement.endsWith('pocket') || piece.placement.endsWith('flap')) {
      return new Vector3(side * .125 + (x - 7) * .01, height * .65 - y * .01, .175);
    }
    if (piece.placement.endsWith('cuff')) {
      const theta = x / 25 * Math.PI * 2;
      const female = draft.base === 'female';
      return new Vector3(side * ((female ? .421 : .493) + .05 * Math.cos(theta)),
        (female ? 1.11 : 1.08) - y * .005, .034 + .05 * Math.sin(theta));
    }
    const angle = Math.PI * (clamp(x / width) - .5);
    const depth = piece.placement === 'back' ? -.19 : .16;
    const around = Math.cos(angle) * depth;
    const band = piece.id.endsWith('-hem') ? draft.length * .01 : 0;
    const yPosition = height * .848 - y * .01 - band;
    return new Vector3(Math.sin(angle) * width * .0039, yPosition, -.038 + around);
  }

  private faceOutwards(panel: ClothPanel) {
    const placement = panel.piece.placement;
    const backFacing = placement === 'back' || placement.endsWith('-back') || panel.piece.id === 'back-hem';
    const side = placement.startsWith('left') ? -1 : 1;
    let alignment = 0;
    for (let i = 0; i < panel.indices.length; i += 3) {
      const [a, b, c] = panel.indices.slice(i, i + 3).map(id => xyz(this.positions, panel.start + id));
      const center = a.clone().add(b).add(c).multiplyScalar(1 / 3);
      const normal = b.sub(a).cross(c.sub(a));
      const out = new Vector3(0, 0, backFacing ? -1 : 1);
      if (placement.endsWith('hood')) out.set(side, 0, 0);
      if (placement.endsWith('sleeve') || placement.endsWith('cuff')) out.set(0, 0, center.z + .045);
      if (placement === 'collar') out.set(center.x, 0, center.z + .044);
      if (this.draft.style === 'Wide-leg pants') out.set(center.x - side * .13, 0, center.z);
      alignment += normal.dot(out);
    }
    if (alignment < 0) {
      for (let i = 0; i < panel.indices.length; i += 3) {
        [panel.indices[i + 1], panel.indices[i + 2]] = [panel.indices[i + 2], panel.indices[i + 1]];
      }
    }
  }

  private orientAcrossSeams() {
    const edges = new Map<string, { face: number; forward: boolean }[]>();
    const graph = this.faces.map(() => [] as { face: number; flip: boolean }[]);
    for (const [id, face] of this.faces.entries()) {
      for (let k = 0; k < 3; k++) {
        const a = face[k], b = face[(k + 1) % 3], edge = pairKey(a, b);
        const list = edges.get(edge) ?? [];
        list.push({ face: id, forward: a < b });
        edges.set(edge, list);
      }
    }
    for (const list of edges.values()) {
      if (list.length !== 2) continue;
      const [a, b] = list, flip = a.forward === b.forward;
      graph[a.face].push({ face: b.face, flip });
      graph[b.face].push({ face: a.face, flip });
    }
    const signs = new Int8Array(this.faces.length);
    for (let i = 0; i < this.faces.length; i++) {
      if (signs[i]) continue;
      signs[i] = 1;
      const pending = [i];
      while (pending.length) {
        const id = pending.pop()!;
        for (const link of graph[id]) {
          if (signs[link.face]) continue;
          signs[link.face] = signs[id] * (link.flip ? -1 : 1);
          pending.push(link.face);
        }
      }
    }
    let face = 0;
    for (const panel of this.panels) {
      for (let t = 0; t < panel.indices.length; t += 3, face++) {
        if (signs[face] === 1) continue;
        [panel.indices[t + 1], panel.indices[t + 2]] = [panel.indices[t + 2], panel.indices[t + 1]];
        const ids = this.faces[face];
        [ids[1], ids[2]] = [ids[2], ids[1]];
      }
    }
  }

  private attachPatch(panel: ClothPanel, parent: ClothPanel, pocketPoint?: (piece: DraftPiece, v: Vector2) => Vector2) {
    const triangle = new Triangle(), closest = new Vector3(), weight = new Vector3();
    const isFittedPocket = !!pocketPoint;
    const setFacePoint = (local: number) => {
      if (isFittedPocket) return new Vector3(parent.flat[local].x, parent.flat[local].y, 0);
      return xyz(this.rest, parent.start + local);
    };
    for (let i = 0; i < panel.count; i++) {
      const id = this.vertexRoots[panel.start + i], reference = xyz(this.rest, id);
      const mapped = pocketPoint?.(panel.piece, panel.flat[i]);
      const query = mapped ? new Vector3(mapped.x, mapped.y, 0) : reference;
      let min = Infinity;
      let anchor: PatchAnchor | undefined;
      for (let k = 0; k < parent.indices.length; k += 3) {
        const [a, b, c] = parent.indices.slice(k, k + 3);
        triangle.set(setFacePoint(a), setFacePoint(b), setFacePoint(c));
        triangle.closestPointToPoint(query, closest);
        const error = query.distanceToSquared(closest);
        if (error >= min || !triangle.getBarycoord(closest, weight)) continue;
        min = error;
        const face: ClothFace = [a, b, c].map(v => this.vertexRoots[parent.start + v]) as ClothFace;
        const w: PatchAnchor['weights'] = [weight.x, weight.y, weight.z];
        const offset = reference.clone().addScaledVector(xyz(this.rest, face[0]), -w[0])
          .addScaledVector(xyz(this.rest, face[1]), -w[1]).addScaledVector(xyz(this.rest, face[2]), -w[2]);
        anchor = { id, face, weights: w, offset: offset.toArray() };
        if (error < 1e-10) break;
      }
      if (anchor) this.patchAnchors.push(anchor);
    }
  }

  private movePatches() {
    for (const { id, face, weights, offset } of this.patchAnchors) {
      for (let axis = 0; axis < 3; axis++) {
        this.positions[id * 3 + axis] = offset[axis] + face.reduce(
          (sum, vertex, k) => sum + weights[k] * this.positions[vertex * 3 + axis], 0);
      }
    }
  }

  checkPose() {
    return !this.invalidFaces && this.positions.every(Number.isFinite) &&
      (!this.contact || this.contact.isClear(this.positions));
  }

  private advance(dt: number, damping: number, shapeSupport: number) {
    const p = this.positions, old = this.previous;
    for (const id of this.particles) {
      if (this.pins.has(id)) continue;
      const i = id * 3;
      for (let axis = 0; axis < 3; axis++) {
        const k = i + axis, speed = clamp((p[k] - old[k]) * (1 - damping), -.009, .009);
        old[k] = p[k];
        p[k] += speed;
      }
      p[i + 1] -= 9.81 * dt * dt;
      if (shapeSupport) {
        const dx = this.rest[i] - p[i], dy = this.rest[i + 1] - p[i + 1], dz = this.rest[i + 2] - p[i + 2];
        const drift = Math.hypot(dx, dy, dz);
        const spring = Math.max(shapeSupport, 1 - .035 / Math.max(.001, drift));
        p[i] += dx * spring;
        p[i + 1] += dy * spring;
        p[i + 2] += dz * spring;
      }
      p[i + 1] = Math.max(.022, p[i + 1]);
    }
  }

  private solveDistances(stretchCompliance: number, bendCompliance: number) {
    for (const link of this.links) {
      const { a, b, rest, bend } = link;
      const wa = this.pins.has(a) ? 0 : 1, wb = this.pins.has(b) ? 0 : 1;
      if (wa + wb === 0) continue;
      const p = this.positions, i = a * 3, j = b * 3;
      const dx = p[j] - p[i], dy = p[j + 1] - p[i + 1], dz = p[j + 2] - p[i + 2];
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (distance < 1e-7) continue;
      const alpha = bend ? bendCompliance : stretchCompliance;
      const delta = (rest - distance - alpha * link.lambda) / (wa + wb + alpha);
      link.lambda += delta;
      const f = delta / distance;
      p[i] -= dx * f * wa; p[i + 1] -= dy * f * wa; p[i + 2] -= dz * f * wa;
      p[j] += dx * f * wb; p[j + 1] += dy * f * wb; p[j + 2] += dz * f * wb;
    }
  }

  private separateLayers(thickness: number) {
    const minimum = clamp(thickness * .65, .0018, .006);
    const buckets = new Map<number, number[]>();
    const p = this.positions;
    const key = (x: number, y: number, z: number) => x + y * 8192 + z * 8192 ** 2;
    for (const id of this.particles) {
      const i = id * 3;
      const x = Math.floor(p[i] / minimum), y = Math.floor(p[i + 1] / minimum), z = Math.floor(p[i + 2] / minimum);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
        const nearby = buckets.get(key(x + a, y + b, z + c));
        if (!nearby) continue;
        for (const other of nearby) {
          if (this.neighbors.has(pairKey(id, other))) continue;
          const j = other * 3, dx = p[i] - p[j], dy = p[i + 1] - p[j + 1], dz = p[i + 2] - p[j + 2];
          const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (distance >= minimum || distance < 1e-6) continue;
          if (Math.hypot(this.rest[i] - this.rest[j], this.rest[i + 1] - this.rest[j + 1],
            this.rest[i + 2] - this.rest[j + 2]) < minimum * 1.8) continue;
          const weight = this.pins.has(id) ? 0 : 1, otherWeight = this.pins.has(other) ? 0 : 1;
          if (!weight && !otherWeight) continue;
          const correction = (minimum - distance) / (distance * (weight + otherWeight)) * .65;
          p[i] += dx * correction * weight; p[i + 1] += dy * correction * weight; p[i + 2] += dz * correction * weight;
          p[j] -= dx * correction * otherWeight; p[j + 1] -= dy * correction * otherWeight; p[j + 2] -= dz * correction * otherWeight;
        }
      }
      const bucket = key(x, y, z);
      const list = buckets.get(bucket);
      if (list) list.push(id);
      else buckets.set(bucket, [id]);
    }
  }

  step() {
    if (!this.ready) return false;
    const saved = this.positions.slice();
    const settings = { ...DEFAULT_PHYSICS, ...this.draft.physics };
    const bending = settings.bending ?? clamp((this.draft.fabricGsm - 110) / 510, .15, .9);
    const dt = 1 / (60 * settings.substeps);
    const stretch = (1e-7 + .00003 * (1 - this.draft.stiffness) ** 2) / (dt * dt);
    const bend = (.000004 + .00008 * (1 - bending) ** 2) / (dt * dt);
    const support = this.fitted ? .014 + bending * .038 : 0;
    const clearance = this.clearance();
    for (let substep = 0; substep < settings.substeps; substep++) {
      this.advance(dt, settings.damping + (this.fitted ? .039 : 0), support);
      this.links.forEach(link => { link.lambda = 0; });
      for (let pass = 0; pass < 5; pass++) this.solveDistances(stretch, bend);
      this.contact?.projectVertices(this.positions, clearance, this.previous, settings.friction * .65);
    }
    if (settings.selfCollision) this.separateLayers(clearance);
    this.movePatches();
    this.contact?.projectVertices(this.positions, clearance, this.previous, settings.friction * .65);
    this.contact?.projectFaces(this.positions, clearance);
    this.copySeamPositions();
    if (!this.checkPose()) {
      // Reject unsafe frames, including contacts between the fabric vertices.
      // Smaller steps keep the last clear surface visible while cloth settles.
      const candidate = this.positions.slice();
      let accepted = false;
      for (let trial = 1; trial <= 4; trial++) {
        const t = .5 ** trial;
        for (let i = 0; i < saved.length; i++) this.positions[i] = saved[i] + (candidate[i] - saved[i]) * t;
        if (this.checkPose()) { accepted = true; break; }
      }
      if (!accepted) {
        for (let i = 0; i < saved.length; i++) this.positions[i] = this.previous[i] = saved[i];
        this.rejectedSteps++;
        return false;
      }
      for (let i = 0; i < saved.length; i++) this.previous[i] = saved[i];
    }
    this.steps++;
    return true;
  }

  distance(a: number, b: number) {
    const i = a * 3, j = b * 3, p = this.positions;
    return Math.hypot(p[i] - p[j], p[i + 1] - p[j + 1], p[i + 2] - p[j + 2]);
  }

  seamError() {
    return this.constraints.reduce((total, pair) => Math.max(total, this.distance(pair.a, pair.b)), 0);
  }

  joinedGeometry() {
    const geometry = new BufferGeometry();
    // Sewn panel vertices share a physical position and normal. The render
    // indices keep each panel's own UVs and rib color at that same position.
    geometry.setIndex(this.panels.flatMap(panel => panel.indices.map(index => index + panel.start)));
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('uv', new Float32BufferAttribute(this.panels.flatMap(panel => panel.uv), 2));
    geometry.setAttribute('normal', new Float32BufferAttribute(new Float32Array(this.positions.length), 3));
    const color = this.panels.flatMap(panel => {
      const tone = /-(cuff|hem)$/.test(panel.piece.id) ? .79 : 1;
      return Array(panel.count * 3).fill(tone) as number[];
    });
    geometry.setAttribute('color', new Float32BufferAttribute(color, 3));
    this.syncSewnNormals(geometry);
    return geometry;
  }

  private syncSewnNormals(geometry: BufferGeometry) {
    const attribute = geometry.getAttribute('normal') as BufferAttribute;
    const normals = attribute.array;
    normals.fill(0);
    const a = new Vector3(), ab = new Vector3(), ac = new Vector3();
    for (const face of this.faces) {
      a.fromArray(this.positions, face[0] * 3);
      ab.fromArray(this.positions, face[1] * 3).sub(a);
      ac.fromArray(this.positions, face[2] * 3).sub(a);
      ab.cross(ac);
      for (const id of face) {
        const i = id * 3;
        normals[i] += ab.x;
        normals[i + 1] += ab.y;
        normals[i + 2] += ab.z;
      }
    }
    for (const id of this.particles) {
      a.fromArray(normals, id * 3).normalize();
      attribute.setXYZ(id, a.x, a.y, a.z);
    }
    this.vertexRoots.forEach((root, id) => {
      if (id !== root) attribute.setXYZ(id, attribute.getX(root), attribute.getY(root), attribute.getZ(root));
    });
    attribute.needsUpdate = true;
  }

  syncJoined(geometry: BufferGeometry) {
    const positions = geometry.getAttribute('position') as BufferAttribute;
    positions.copyArray(this.positions);
    positions.needsUpdate = true;
    this.syncSewnNormals(geometry);
    geometry.computeBoundingSphere();
  }

  geometry(panel: ClothPanel) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(
      this.positions.slice(panel.start * 3, (panel.start + panel.count) * 3), 3));
    geometry.setAttribute('uv', new Float32BufferAttribute(panel.uv, 2));
    geometry.setIndex(panel.indices);
    geometry.computeVertexNormals();
    return geometry;
  }
}
