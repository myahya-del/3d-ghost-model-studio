import { BufferAttribute, Color, type BufferGeometry } from 'three';
import type { DraftBodyContact } from './draft-contact';

export const CLEARANCE_BANDS = [
  { upper: .015, color: '#f1a173', label: 'Under 15 mm' },
  { upper: .03, color: '#67d5ae', label: '15–30 mm' },
  { upper: .05, color: '#79a8f0', label: '30–50 mm' },
  { upper: Infinity, color: '#adaaba', label: '50 mm and up' },
] as const;

const colors = CLEARANCE_BANDS.map(band => new Color(band.color));

export function updateClearanceColors(geometry: BufferGeometry, contact: DraftBodyContact, previous?: BufferAttribute) {
  const positions = geometry.getAttribute('position');
  const attribute = previous?.count === positions.count ? previous :
    new BufferAttribute(new Float32Array(positions.count * 3), 3);
  for (let index = 0; index < positions.count; index++) {
    const distance = contact.distance(positions.getX(index), positions.getY(index), positions.getZ(index));
    const band = CLEARANCE_BANDS.findIndex(item => distance < item.upper);
    const color = colors[band] ?? colors.at(-1)!;
    attribute.setXYZ(index, color.r, color.g, color.b);
  }
  attribute.needsUpdate = true;
  return attribute;
}
