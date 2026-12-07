import { Vector3 } from 'three';
import { FABRIC_OPTIONS } from './studio-rules.js';

const COLORWAY_KEY = '3d-ghost-model-studio-colorways-v1';

export function bindDrape(geometry, meshToRoot, height) {
  const position = geometry.getAttribute('position');
  const base = new Float32Array(position.count * 3);
  const point = new Vector3();
  for (let index = 0; index < position.count; index++) {
    point.fromBufferAttribute(position, index).applyMatrix4(meshToRoot);
    point.toArray(base, index * 3);
  }
  return { geometry, base, rootToMesh: meshToRoot.clone().invert(), height };
}

export function updateDrape({ geometry, base, rootToMesh, height }, percent) {
  const strength = Math.max(0, Math.min(100, percent)) / 100;
  const position = geometry.getAttribute('position');
  const point = new Vector3();
  for (let index = 0; index < position.count; index++) {
    point.fromArray(base, index * 3);
    const heightFraction = Math.max(0, Math.min(1, point.y / Math.max(height, 0.001) + 0.5));
    const hang = 1 - heightFraction;
    point.x *= 1 + strength * hang * 0.13;
    point.y -= strength * height * 0.045 * hang * heightFraction;
    point.z *= 1 + strength * hang * 0.19;
    point.applyMatrix4(rootToMesh);
    position.setXYZ(index, point.x, point.y, point.z);
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

function isColorway(value) {
  if (!value || typeof value.name !== 'string' || typeof value.modelKey !== 'string') return false;
  const colors = [value.garmentColor, value.stitchColor, value.mannequinColor];
  return colors.every((color) => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color))
    && value.seamColors && typeof value.seamColors === 'object'
    && Object.hasOwn(FABRIC_OPTIONS, value.primaryFabric) && Object.hasOwn(FABRIC_OPTIONS, value.secondaryFabric)
    && [value.secondaryFabricPercent, value.textureScale, value.drape].every(Number.isFinite);
}

export function loadColorways(storage) {
  try {
    const entries = JSON.parse(storage.getItem(COLORWAY_KEY) ?? '[]');
    return Array.isArray(entries) ? entries.filter(isColorway).slice(-12) : [];
  } catch {
    return [];
  }
}

export function saveColorways(storage, entries) {
  try {
    storage.setItem(COLORWAY_KEY, JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
}
