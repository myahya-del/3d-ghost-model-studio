import { Vector2, Vector3 } from 'three';
import type { DraftPiece, DraftProject } from './pattern-engine';

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function dimensions(draft: DraftProject) {
  const female = draft.base === 'female';
  return {
    width: draft.chest / 4,
    rise: Math.min(draft.length * .49, female ? 25.5 : 26),
    waistY: female ? 1.115 : 1.125,
    crotchY: female ? .916 : .867,
    hip: (female ? .218 : .23) + (draft.chest - 120) * .0016,
    centerZ: female ? -.018 : -.036,
  };
}

export function buildPantsPattern(draft: DraftProject) {
  draft.cut = 'fitted-pants';
  const { width, rise } = dimensions(draft);
  for (const side of ['left', 'right']) {
    for (const face of ['front', 'back']) {
      const id = `${side}-${face}`;
      draft.pieces.push({
        id, name: `${side} leg ${face}`, placement: id,
        points: [[0, 0], [width, 0], [width + 4, rise], [width + 3, draft.length], [0, draft.length]]
          .map(([x, y]) => ({ x, y })),
        layout: [side === 'left' ? 8 : width + 30, face === 'front' ? 8 : draft.length + 25],
        pinned: [], offset: [0, 0, 0],
      });
    }
  }
  const sew = (a: string, b: string, edge: number) => draft.seams.push({
    id: `${a}-${b}-${edge}`, a, b, edgeA: edge, edgeB: edge, reverse: false,
  });
  for (const face of ['front', 'back']) sew(`left-${face}`, `right-${face}`, 1);
  for (const side of ['left', 'right']) for (const edge of [2, 4]) sew(`${side}-front`, `${side}-back`, edge);
  return draft;
}

export function createPantsFit(draft: DraftProject) {
  const { width, rise, waistY, crotchY, hip, centerZ } = dimensions(draft);
  const hemY = Math.max(.05, waistY - draft.length / 100);
  return (piece: DraftPiece, v: Vector2) => {
    if (!/^(left|right)-(front|back)$/.test(piece.placement)) return null;
    const side = piece.placement.startsWith('left') ? -1 : 1;
    const front = piece.placement.endsWith('front');
    const sign = front ? 1 : -1;
    const depth = front ? .158 : .165;
    const t = clamp(v.y / rise), below = clamp((v.y - rise) / (draft.length - rise));
    const u = clamp(v.x / (width + (v.y <= rise ? 4 * t : 4 - below)));
    const half = Math.PI * u;
    if (v.y <= rise) {
      const y = mix(waistY, crotchY, t);
      const x = hip * (.5 + .5 * Math.cos(half));
      const fall = t ** 4;
      const z = centerZ + sign * mix(depth * Math.sin(half / 2), .144 * Math.sin(half), fall);
      return new Vector3(side * x, y, z);
    }
    const upperCenter = hip * .5;
    const centerX = mix(upperCenter, draft.base === 'female' ? .158 : .175, below);
    const legRadius = Math.min(centerX - below * .012,
      mix(upperCenter, .147 + (draft.fit === 'oversized' ? .009 : 0), below));
    const crease = .006 * Math.sin(37 * below + 2 * half) * Math.sin(Math.PI * below);
    return new Vector3(side * (centerX + (legRadius + crease) * Math.cos(half)),
      mix(crotchY, hemY, below), centerZ + sign * (.144 + crease) * Math.sin(half));
  };
}
