import type { FittingBase } from './pattern-engine';

type Point = [number, number, number];
type TorsoSection = [height: number, halfWidth: number, front: number, back: number];
type SleeveSection = [position: number, acrossOffset: number, depthOffset: number, acrossRadius: number, depthRadius: number];

// Cross-sections sampled on the supplied arms from cap to cuff, with fabric
// clearance included. The offsets recenter the sleeve on the arm section
// rather than centering a round tube on a straight shoulder-to-wrist line.
const sleeveSections: Record<FittingBase,SleeveSection[]> = {
  male: [
    [0,0,0,.109,.098], [.06,-.008,-.007,.100,.093], [.12,-.013,-.002,.092,.084],
    [.18,-.021,.004,.083,.079], [.24,-.024,.006,.072,.076], [.33,-.016,.004,.069,.069],
    [.42,-.004,.007,.069,.068], [.50,-.001,.012,.070,.070], [.60,.004,.013,.064,.063],
    [.70,.006,.009,.053,.053], [.80,.009,.006,.048,.048], [.90,.010,.005,.047,.048],
    [1,.009,.004,.048,.049],
  ],
  female: [
    [0,0,0,.084,.065], [.06,-.004,-.012,.080,.061], [.12,-.007,-.010,.075,.057],
    [.18,-.011,-.010,.068,.054], [.24,-.014,-.009,.060,.051], [.33,-.009,-.006,.054,.048],
    [.42,.004,.003,.048,.050], [.50,.010,.006,.049,.052], [.60,.010,.007,.047,.049],
    [.70,.012,.004,.044,.044], [.80,.012,.005,.040,.040], [.90,.012,.003,.038,.039],
    [1,.009,.001,.039,.040],
  ],
};

// Shoulder, torso, and head landmarks are in the coordinate frame of each
// supplied mannequin. Torso sections were measured from the body collision
// meshes. The fit adds its fabric clearance separately.
export const HOODIE_BODIES = {
  male: {
    shoulder: [.271, 1.583, -.077], underarm: [.194, 1.372, -.068],
    neck: { width: .086, sideY: 1.679, frontY: 1.614, frontZ: .064, backY: 1.684, backZ: -.146, sideZ: -.067 },
    sleeve: { upper: .073, upperDepth: .075, cuff: .040, cuffDepth: .042, capDepth: .105 },
    hoodWidth: .106,
    crown: [[0, 1.981, .103], [0, 2.017, .059], [0, 2.024, -.009], [0, 2.002, -.087], [0, 1.949, -.137]],
    torso: [
      [.97, .183, .083, -.148], [1.04, .184, .093, -.168], [1.12, .172, .104, -.153],
      [1.19, .163, .108, -.122], [1.27, .158, .105, -.114], [1.35, .169, .105, -.142],
      [1.42, .186, .100, -.161], [1.49, .202, .091, -.181], [1.55, .219, .069, -.188],
      [1.61, .205, .037, -.173], [1.68, .120, .025, -.142],
    ],
  },
  female: {
    shoulder: [.219, 1.534, -.052], underarm: [.153, 1.343, -.049],
    neck: { width: .069, sideY: 1.596, frontY: 1.552, frontZ: .053, backY: 1.599, backZ: -.107, sideZ: -.053 },
    sleeve: { upper: .056, upperDepth: .058, cuff: .034, cuffDepth: .036, capDepth: .078 },
    hoodWidth: .092,
    crown: [[0, 1.838, .083], [0, 1.874, .046], [0, 1.881, -.005], [0, 1.862, -.068], [0, 1.813, -.105]],
    torso: [
      [.94, .172, .094, -.092], [1.025, .181, .092, -.106], [1.105, .174, .084, -.132],
      [1.17, .149, .072, -.122], [1.235, .113, .075, -.067], [1.31, .105, .078, -.057],
      [1.38, .124, .080, -.060], [1.426, .148, .104, -.065], [1.466, .165, .113, -.078],
      [1.51, .168, .091, -.093], [1.565, .155, .028, -.098], [1.62, .075, .005, -.080],
    ],
  },
} satisfies Record<FittingBase, {
  shoulder: Point; underarm: Point;
  neck: { width: number; sideY: number; frontY: number; frontZ: number; backY: number; backZ: number; sideZ: number };
  sleeve: { upper: number; upperDepth: number; cuff: number; cuffDepth: number; capDepth: number };
  hoodWidth: number; crown: Point[]; torso: TorsoSection[];
}>;

export function sampleTorsoSection(base: FittingBase, y: number) {
  const value = profileAt(HOODIE_BODIES[base].torso, y);
  return { width: value(1), front: value(2), back: value(3) };
}

export function sampleSleeveSection(base:FittingBase,t:number) {
  const value = profileAt(sleeveSections[base],t);
  return {acrossOffset:value(1),depthOffset:value(2),acrossRadius:value(3),depthRadius:value(4)};
}

function profileAt(rows: readonly number[][], coordinate: number) {
  let next = 1;
  while (next < rows.length - 1 && rows[next][0] < coordinate) next++;
  const a = rows[next - 1], b = rows[next];
  const before = rows[Math.max(0, next - 2)], after = rows[Math.min(rows.length - 1, next + 1)];
  const span = b[0] - a[0];
  const t = Math.max(0, Math.min(1, (coordinate - a[0]) / span)), t2 = t * t, t3 = t2 * t;
  return (axis: number) => {
    const slope = (b[axis] - a[axis]) / span;
    const m0 = before === a ? slope : joinedSlope((a[axis] - before[axis]) / (a[0] - before[0]), slope);
    const m1 = after === b ? slope : joinedSlope(slope, (after[axis] - b[axis]) / (after[0] - b[0]));
    return (2 * t3 - 3 * t2 + 1) * a[axis] + (t3 - 2 * t2 + t) * span * m0 +
      (-2 * t3 + 3 * t2) * b[axis] + (t3 - t2) * span * m1;
  };
}

function joinedSlope(a: number, b: number) {
  return a * b > 0 ? 2 * a * b / (a + b) : 0;
}
