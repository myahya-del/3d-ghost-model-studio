import { bodyDistanceAndGradient, type BodyCollider, type BodySample } from './body-collider';

export type ClothFace = [number, number, number];

export class DraftBodyContact {
  private readonly scratch: BodySample = { distance: 0, gx: 0, gy: 0, gz: 0 };
  private readonly distances: Float64Array;

  constructor(
    readonly collider: BodyCollider,
    private readonly vertices: number[],
    private readonly faces: ClothFace[],
    particleCount: number,
  ) {
    this.distances = new Float64Array(particleCount);
  }

  distance(x: number, y: number, z: number) {
    const result = bodyDistanceAndGradient(this.collider, x, y, z, this.scratch);
    if (result) return result.distance;
    const { minimum, maximum, schema } = this.collider.metadata;
    const pad = schema === 'threadlab-body-sdf-2' ? .085 : 0;
    return Math.hypot(
      Math.max(0, minimum[0] + pad - x, x - maximum[0] + pad),
      Math.max(0, minimum[1] + pad - y, y - maximum[1] + pad),
      Math.max(0, minimum[2] + pad - z, z - maximum[2] + pad),
    );
  }

  private gradientLength() {
    const { gx, gy, gz } = this.scratch;
    return Math.hypot(gx, gy, gz);
  }

  private move(positions: number[], id: number, scale: number) {
    const i = id * 3;
    positions[i] += this.scratch.gx * scale;
    positions[i + 1] += this.scratch.gy * scale;
    positions[i + 2] += this.scratch.gz * scale;
  }

  projectVertices(positions: number[], clearance: number, velocity?: number[], friction = 0) {
    const limit = clearance + this.collider.sampleError;
    for (const id of this.vertices) {
      const i = id * 3;
      const distance = this.distance(positions[i], positions[i + 1], positions[i + 2]);
      this.distances[id] = distance;
      if (distance >= limit) continue;
      const gradient = this.gradientLength();
      if (gradient < 1e-6) continue;
      this.move(positions, id, Math.min(.025, limit - distance) / gradient);
      // Keep tangential movement at contact while damping the incident motion.
      if (velocity) {
        for (let axis = 0; axis < 3; axis++) {
          velocity[i + axis] += (positions[i + axis] - velocity[i + axis]) * friction;
        }
      }
    }
  }

  projectFaces(positions: number[], clearance: number) {
    const limit = clearance + this.collider.sampleError;
    for (const [a, b, c] of this.faces) {
      const nearby = Math.min(this.distances[a], this.distances[b], this.distances[c]);
      const i = a * 3, j = b * 3, k = c * 3;
      const size = Math.max(
        Math.hypot(positions[i] - positions[j], positions[i + 1] - positions[j + 1], positions[i + 2] - positions[j + 2]),
        Math.hypot(positions[j] - positions[k], positions[j + 1] - positions[k + 1], positions[j + 2] - positions[k + 2]),
        Math.hypot(positions[k] - positions[i], positions[k + 1] - positions[i + 1], positions[k + 2] - positions[i + 2]),
      );
      if (nearby > limit + size) continue;
      this.projectSample(positions, a, b, c, 1 / 3, 1 / 3, 1 / 3, limit + Math.min(.007, size * .22));
      this.projectSample(positions, a, b, c, .5, .5, 0, limit + .003);
      this.projectSample(positions, a, b, c, 0, .5, .5, limit + .003);
      this.projectSample(positions, a, b, c, .5, 0, .5, limit + .003);
    }
  }

  private projectSample(positions: number[], a: number, b: number, c: number,
    wa: number, wb: number, wc: number, target: number) {
    const i = a * 3, j = b * 3, k = c * 3;
    const distance = this.distance(
      wa * positions[i] + wb * positions[j] + wc * positions[k],
      wa * positions[i + 1] + wb * positions[j + 1] + wc * positions[k + 1],
      wa * positions[i + 2] + wb * positions[j + 2] + wc * positions[k + 2],
    );
    if (distance >= target) return;
    const gradient = this.gradientLength();
    if (gradient < 1e-6) return;
    const advance = Math.min(.012, target - distance) / (gradient * (wa * wa + wb * wb + wc * wc));
    if (wa) this.move(positions, a, advance * wa);
    if (wb) this.move(positions, b, advance * wb);
    if (wc) this.move(positions, c, advance * wc);
  }

  isClear(positions: number[], clearance = .001) {
    const minimum = clearance + this.collider.sampleError;
    for (const id of this.vertices) {
      const k = id * 3;
      const d = this.distance(positions[k], positions[k + 1], positions[k + 2]);
      if (d < minimum) return false;
      this.distances[id] = d;
    }
    for (const [a, b, c] of this.faces) {
      const i = a * 3, j = b * 3, k = c * 3;
      const ax = positions[i], ay = positions[i + 1], az = positions[i + 2];
      const bx = positions[j], by = positions[j + 1], bz = positions[j + 2];
      const cx = positions[k], cy = positions[k + 1], cz = positions[k + 2];
      const ab = Math.hypot(ax - bx, ay - by, az - bz);
      const ac = Math.hypot(ax - cx, ay - cy, az - cz);
      const bc = Math.hypot(bx - cx, by - cy, bz - cz);
      if (this.distances[a] >= minimum + Math.max(ab, ac) ||
          this.distances[b] >= minimum + Math.max(ab, bc) ||
          this.distances[c] >= minimum + Math.max(ac, bc)) continue;
      if (!this.clearTriangle(ax, ay, az, bx, by, bz, cx, cy, cz, minimum, 5)) return false;
    }
    return true;
  }

  private clearTriangle(ax: number, ay: number, az: number, bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number, minimum: number, depth: number): boolean {
    const x = (ax + bx + cx) / 3, y = (ay + by + cy) / 3, z = (az + bz + cz) / 3;
    const radius = Math.max(Math.hypot(x - ax, y - ay, z - az), Math.hypot(x - bx, y - by, z - bz),
      Math.hypot(x - cx, y - cy, z - cz));
    const distance = this.distance(x, y, z);
    // A signed distance bounds every point in the triangle by the distance
    // from this sample. Subdivide only the faces close enough to touch skin.
    if (distance >= minimum + radius) return true;
    if (distance < minimum || depth === 0) return false;
    const ux = (ax + bx) / 2, uy = (ay + by) / 2, uz = (az + bz) / 2;
    const vx = (bx + cx) / 2, vy = (by + cy) / 2, vz = (bz + cz) / 2;
    const wx = (cx + ax) / 2, wy = (cy + ay) / 2, wz = (cz + az) / 2;
    return this.clearTriangle(ax, ay, az, ux, uy, uz, wx, wy, wz, minimum, depth - 1) &&
      this.clearTriangle(ux, uy, uz, bx, by, bz, vx, vy, vz, minimum, depth - 1) &&
      this.clearTriangle(wx, wy, wz, vx, vy, vz, cx, cy, cz, minimum, depth - 1) &&
      this.clearTriangle(ux, uy, uz, vx, vy, vz, wx, wy, wz, minimum, depth - 1);
  }
}
