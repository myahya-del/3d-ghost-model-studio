import { Vector2, Vector3 } from 'three';
import { sampleTorsoSection } from './hoodie-body';
import type { DraftPiece, DraftProject } from './pattern-engine';

const clamp = (n: number, low = 0, high = 1) => Math.min(high, Math.max(low, n));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (n: number) => { const t = clamp(n); return t * t * (3 - 2 * t); };

function addPanel(draft: DraftProject, id: string, name: string, points: [number, number][], x: number, y: number) {
  draft.pieces.push({
    id, name, points: points.map(([px, py]) => ({ x: px, y: py })), layout: [x, y],
    placement: id, offset: [0, 0, 0], pinned: [],
  });
}

function pair(draft: DraftProject, a: string, edgeA: number, b: string, edgeB: number, reverse = false) {
  draft.seams.push({ id: `${a}-${edgeA}-${b}-${edgeB}`, a, b, edgeA, edgeB, reverse });
}

const tankX = [0, .19, .34, .41, .5, .59, .66, .81, 1];
const tankRoof = (length: number, front: boolean) =>
  [Math.min(22, length * .52), 2, 0, front ? 9 : 3, front ? 13 : 5, front ? 9 : 3, 0, 2, Math.min(22, length * .52)];

export function buildTankPattern(draft: DraftProject) {
  draft.cut = 'fitted-tank';
  const width = draft.chest / 2;
  for (const side of ['front', 'back']) {
    const y = tankRoof(draft.length, side === 'front');
    addPanel(draft, side, side === 'front' ? 'Tank front' : 'Tank back', [
      ...tankX.map((u, i): [number, number] => [u * width, y[i]]),
      [width, draft.length], [0, draft.length],
    ], side === 'front' ? 9 : width + 24, 10);
  }
  for (const edge of [1, 6, 8, 10]) pair(draft, 'front', edge, 'back', edge);
  draft.topstitchEdges ??= draft.pieces.flatMap(piece =>
    [0, 2, 3, 4, 5, 7, 9].map(edge => ({ piece: piece.id, edge })));
  return draft;
}

export function createTankFit(draft: DraftProject) {
  const female = draft.base === 'female', length = draft.length;
  const width = draft.chest / 2, reference = female ? 91 : 104;
  const ySide = female ? 1.385 : 1.402;
  const seamZ = female ? -.049 : -.071;
  const ease = clamp((draft.chest - reference) * .0018, -.011, .066) + (draft.fit === 'oversized' ? .018 : 0);
  const endY = Math.max(female ? .98 : 1.015, (female ? 1.60 : 1.68) - length / 100);
  const outer = female ? [.121, 1.604, -.052] : [.156, 1.691, -.079];
  const inner = female ? [.067, 1.622, -.052] : [.089, 1.717, -.072];
  const strapHalf = female ? .141 : .218;
  return (piece: DraftPiece, point: Vector2) => {
    if (piece.placement !== piece.id || !['front', 'back'].includes(piece.id)) return null;
    const front = piece.id === 'front';
    const u = clamp(point.x / width), angle = (u - .5) * Math.PI;
    const across = Math.sin(angle), edge = Math.abs(2 * u - 1);
    const yRoof = tankRoof(length, front);
    let i = 1;
    while (i < tankX.length - 1 && tankX[i] < u) i++;
    const tSpan = (u - tankX[i - 1]) / (tankX[i] - tankX[i - 1]);
    const t = clamp((point.y - mix(yRoof[i - 1], yRoof[i], tSpan)) / (length - mix(yRoof[i - 1], yRoof[i], tSpan)));
    const neckY = female ? (front ? 1.466 : 1.558) : (front ? 1.553 : 1.639);
    const neckZ = female ? (front ? .128 : -.119) : (front ? .094 : -.176);
    const xRoof = [-strapHalf, -outer[0], -inner[0], -inner[0] * .65, 0, inner[0] * .65, inner[0], outer[0], strapHalf];
    const topY = [ySide, outer[1], inner[1], mix(inner[1], neckY, .7), neckY,
      mix(inner[1], neckY, .7), inner[1], outer[1], ySide];
    const topZ = [seamZ, outer[2], inner[2], mix(inner[2], neckZ, .72), neckZ,
      mix(inner[2], neckZ, .72), inner[2], outer[2], seamZ];
    const y = mix(mix(topY[i - 1], topY[i], tSpan), endY, t);
    const shape = sampleTorsoSection(draft.base, y);
    const x = mix(mix(xRoof[i - 1], xRoof[i], tSpan), across * (shape.width + .021 + ease), smooth(t / .56));
    const centerZ = mix(seamZ, female ? -.018 : -.043, t);
    const depth = mix(centerZ, front ? shape.front + .027 : shape.back - .026, Math.pow(Math.max(0, Math.cos(angle)), .51));
    const armhole = Math.sin(Math.PI * clamp(Math.min(u, 1 - u) / .19));
    const aroundArm = armhole * (front ? (female ? .101 : .146) : (female ? -.066 : -.131));
    const initialZ = mix(topZ[i - 1], topZ[i], tSpan) + aroundArm;
    return new Vector3(x, y, mix(initialZ, depth, smooth(t / (edge > .7 ? .36 : .24))));
  };
}

const SKIRT_BAND = 4;

export function buildSkirtPattern(draft: DraftProject) {
  draft.cut = 'fitted-skirt';
  const width = draft.chest / 2, length = draft.length - Math.min(SKIRT_BAND, draft.length * .23);
  const band = draft.length - length;
  for (const side of ['front', 'back']) {
    const x = side === 'front' ? 10 : width + 25;
    addPanel(draft, side, `Skirt ${side}`, [[0, 0], [width, 0], [width + 2, length], [-2, length]], x, 12 + band);
    addPanel(draft, `${side}-band`, `${side === 'front' ? 'Front' : 'Back'} waistband`,
      [[0, 0], [width, 0], [width, band], [0, band]], x, 6);
    pair(draft, `${side}-band`, 2, side, 0, true);
  }
  for (const suffix of ['', '-band']) for (const edge of [1, 3]) pair(draft, `front${suffix}`, edge, `back${suffix}`, edge);
  draft.topstitchEdges ??= [{ piece: 'front', edge: 2 }, { piece: 'back', edge: 2 },
    { piece: 'front-band', edge: 0 }, { piece: 'back-band', edge: 0 }];
  return draft;
}

export function createSkirtFit(draft: DraftProject) {
  const female = draft.base === 'female', width = draft.chest / 2;
  const waist = female ? 1.218 : 1.204;
  const ease = clamp((draft.chest - (female ? 104 : 112)) * .0017, -.009, .06);
  const length = clamp(draft.length / 100, .12, .78), band = Math.min(.04, length * .23);
  return (piece: DraftPiece, point: Vector2) => {
    if (piece.placement !== piece.id || !['front', 'back', 'front-band', 'back-band'].includes(piece.id)) return null;
    const isBand = piece.id.endsWith('-band'), front = piece.id.startsWith('front');
    const t = isBand ? 0 : clamp(point.y / (draft.length - band * 100));
    const u = clamp((point.x + 2 * t) / (width + 4 * t));
    const angle = (u - .5) * Math.PI;
    const y = isBand ? waist - point.y / 100 : waist - band - t * (length - band);
    const overHip = smooth((waist - y) / .16);
    const torso = sampleTorsoSection(draft.base, y);
    const waistWidth = female ? .149 : .185;
    const halfWidth = Math.max(mix(waistWidth, female ? .204 : .219, overHip), torso.width + .018) + ease;
    const center = female ? -.024 : -.048;
    const frontZ = Math.max(female ? .102 : .119, torso.front + .03) + ease * .23;
    const backZ = Math.min(female ? -.120 : -.151, torso.back - .024) - ease * .23;
    return new Vector3(halfWidth * Math.sin(angle), y,
      mix(center, front ? frontZ : backZ, Math.pow(Math.max(0, Math.cos(angle)), .63)));
  };
}
