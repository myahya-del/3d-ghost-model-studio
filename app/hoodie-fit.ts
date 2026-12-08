import { CatmullRomCurve3, Vector2, Vector3 } from 'three';
import { isJacketDraft, type DraftPiece, type DraftProject } from './pattern-engine';
import { HOODIE_BLOCK_SIZE, hoodieMeasurements } from './hoodie-sizing';
import { HOODIE_BODIES, sampleSleeveSection, sampleTorsoSection } from './hoodie-body';

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n));
const wave = (t: number) => Math.max(0, Math.sin(Math.PI * clamp(t)));
const smooth = (t: number) => { const u = clamp(t); return u * u * (3 - 2 * u); };
type Point3 = [number, number, number];

// Landmarks are in the meters/pose of the supplied fitting-body GLBs.
// Arm centerlines deliberately differ in length, direction and elbow depth.
const FIT = {
  male: {
    chest: 128, length: 64, sleeve: 59, band: 7, cuff: 6.5, wrist: 25,
    armhole: 27, neckSpan: .107, neckRise: 1.716, neckFrontY: 1.612, neckBackY: 1.702,
    neckFrontZ: .126, neckBackZ: -.168, seamZ: -.060,
    shoulder: [.319, 1.626, -.060], underarm: [.191, 1.344, -.060],
    upperArm: [.326, 1.380, -.080], elbow: [.365, 1.280, -.077],
    forearm: [.443, 1.170, -.012], wristCenter: [.493, 1.080, .056],
    armholeDepth: .126, wristRadius: .052,
    bodyWidth: .230, chestDepth: .204, backDepth: .174, hipWidth: .228,
    crownFront: [0, 1.990, .120], crownBack: [0, 1.972, -.164],
    crownRise: .072, hoodWidth: .132, hoodSide: .088,
  },
  female: {
    chest: 116, length: 60, sleeve: 54, band: 6.5, cuff: 6, wrist: 22,
    armhole: 24.5, neckSpan: .093, neckRise: 1.625, neckFrontY: 1.533, neckBackY: 1.612,
    neckFrontZ: .122, neckBackZ: -.127, seamZ: -.052,
    shoulder: [.255, 1.549, -.052], underarm: [.150, 1.328, -.052],
    upperArm: [.245, 1.407, -.068], elbow: [.304, 1.280, -.077],
    forearm: [.375, 1.187, -.034], wristCenter: [.422, 1.107, .005],
    armholeDepth: .104, wristRadius: .043,
    bodyWidth: .198, chestDepth: .192, backDepth: .122, hipWidth: .219,
    crownFront: [0, 1.849, .113], crownBack: [0, 1.828, -.134],
    crownRise: .068, hoodWidth: .111, hoodSide: .078,
  },
} satisfies Record<DraftProject['base'], {
  chest: number; length: number; sleeve: number; band: number; cuff: number; wrist: number;
  armhole: number; neckSpan: number; neckRise: number; neckFrontY: number; neckBackY: number;
  neckFrontZ: number; neckBackZ: number; seamZ: number;
  shoulder: Point3; underarm: Point3; upperArm: Point3; elbow: Point3;
  forearm: Point3; wristCenter: Point3; armholeDepth: number; wristRadius: number;
  bodyWidth: number; chestDepth: number; backDepth: number; hipWidth: number;
  crownFront: Point3; crownBack: Point3; crownRise: number; hoodWidth: number; hoodSide: number;
}>;

function dimensions(draft: DraftProject) {
  const body = FIT[draft.base];
  const hoodie = draft.style === 'Hoodie';
  const crew = draft.style === 'Crewneck';
  const ribbed = hoodie || crew || draft.style === 'Bomber jacket';
  const tee = draft.style === 'T-shirt';
  const width = draft.chest / 2;
  const band = ribbed ? Math.min(crew ? 4.2 : body.band, draft.length * .19) : 0;
  const length = draft.length - band;
  const retail = draft.cut === 'retail-hoodie' || draft.cut === 'mockup-hoodie-v2';
  const block = retail ? hoodieMeasurements(draft.base,HOODIE_BLOCK_SIZE,draft.fit) : body;
  const armholeGrade = retail ? clamp((draft.chest - block.chest) * .045, -1.2, 1.9)
    + (draft.fit === 'standard' ? -1.95 : -.9) : 0;
  const armhole = Math.min(body.armhole + armholeGrade, length * .57);
  const shoulder = Math.min(6, armhole * .25);
  const neckWidth = Math.min(width * .39, draft.base === 'female' ? 19.2 : 22);
  const rimX = [0, width / 2 - neckWidth / 2, width / 2 - neckWidth / 4, width / 2,
    width / 2 + neckWidth / 4, width / 2 + neckWidth / 2, width];
  const front = [shoulder, 0, tee ? 5.6 : hoodie ? 5.2 : 4.8, tee ? 9.5 : crew ? 7 : hoodie ? 9.2 : 8, tee ? 5.6 : hoodie ? 5.2 : 4.8, 0, shoulder];
  const back = [shoulder, 0, 1.4, 2.1, 1.4, 0, shoulder];
  const edgeLength = (ys: number[], i: number) => Math.hypot(rimX[i + 1] - rimX[i], ys[i + 1] - ys[i]);
  const hoodBottom = [0, edgeLength(front, 2), edgeLength(front, 1), edgeLength(back, 1), edgeLength(back, 2)];
  for (let i = 1; i < hoodBottom.length; i++) hoodBottom[i] += hoodBottom[i - 1];
  const hoodWidth = hoodBottom[4];
  const hoodLength = draft.base === 'female' ? 32.5 : 36;
  const sleeveTop = 2 * (armhole - shoulder);
  const cuff = ribbed ? crew ? 3.8 : body.cuff : 0;
  const sleeve = Math.max(3, draft.sleeve - cuff);
  const wrist = Math.min(tee ? sleeveTop * .9 : body.wrist, sleeveTop * .9);
  return { width, band, length, armhole, shoulder, rimX, front, back,
    hoodBottom, hoodWidth, hoodLength, sleeve, sleeveTop, wrist, cuff };
}

export function buildFittedTopPattern(draft: DraftProject) {
  const hoodie = draft.style === 'Hoodie', bomber = draft.style === 'Bomber jacket', crew = draft.style === 'Crewneck';
  const jacket = isJacketDraft(draft.style), ribbed = hoodie || crew || bomber;
  const overshirt = draft.style === 'Overshirt';
  draft.cut = hoodie ? 'mockup-hoodie-v2' : 'fitted-top';
  const p = dimensions(draft);
  const add = (id: string, name: string, outline: [number, number][], placement: string,
    layout: [number, number], attachTo?: string, curves?: Record<number, number>) => {
    draft.pieces.push({ id, name, points: outline.map(([x, y]) => ({ x, y })), placement, layout,
      offset: [0, 0, 0], pinned: [], attachTo, ...(curves ? { curves } : {}) });
  };
  const sew = (a: string, edgeA: number, b: string, edgeB: number, reverse = false, start = 0, gather = false) => {
    draft.seams.push({ id: `${a}-${edgeA}-${b}-${edgeB}`, a, edgeA, b, edgeB, reverse, start, ...(gather && { mode: 'gather' }) });
  };
  for (const face of ['front', 'back'] as const) {
    const outline: [number, number][] = p.rimX.map((x, i) => [x, p[face][i]]);
    outline.push([p.width, p.armhole], [p.width, p.length], [0, p.length], [0, p.armhole]);
    if (face === 'front' && jacket) {
      add('front-left', 'Left front', [...outline.slice(0, 4), [p.width / 2, p.length], outline[9], outline[10]],
        'front', [6, 8]);
      add('front-right', 'Right front', [...outline.slice(3, 9), [p.width / 2, p.length]], 'front', [14, 8]);
    } else {
      const bodyCurves = hoodie
        ? face === 'front'
          ? { 1: 1.1, 2: .9, 3: .9, 4: 1.1, 6: 2.2, 10: 2.2 }
          : { 1: .4, 2: .3, 3: .3, 4: .4, 6: 2.0, 10: 2.0 }
        : undefined;
      add(face, face === 'front' ? 'Front body' : 'Back body', outline, face, [face === 'front' ? 6 : p.width + 22, 8], undefined, bodyCurves);
    }
    if (ribbed && (!bomber || face === 'back')) {
      const bandWidth = p.width * .9;
      add(`${face}-hem`, `${face === 'front' ? 'Front' : 'Back'} rib waistband`,
        [[0, 0], [bandWidth, 0], [bandWidth, p.band], [0, p.band]], `${face}-hem`,
        [face === 'front' ? 6 : p.width + 22, p.length + 20]);
      sew(`${face}-hem`, 0, face, 8, true, 0, true);
    }
  }
  if (jacket) {
    sew('front-left', 0, 'back', 0);
    sew('front-right', 2, 'back', 5);
    sew('front-left', 5, 'back', 9);
    sew('front-right', 4, 'back', 7);
    if (draft.closure !== 'none') sew('front-left', 3, 'front-right', 6, true, draft.opening);
    if (bomber) {
      const halfBand = p.width * .45;
      for (const side of ['left', 'right'] as const) {
        const id = `front-${side}-hem`;
        add(id, `${side === 'left' ? 'Left' : 'Right'} front rib waistband`,
          [[0, 0], [halfBand, 0], [halfBand, p.band], [0, p.band]], id,
          [side === 'left' ? 6 : 15 + halfBand, p.length + 20]);
        sew(id, 0, `front-${side}`, side === 'left' ? 4 : 5, true, 0, true);
        sew(id, side === 'left' ? 3 : 1, 'back-hem', side === 'left' ? 3 : 1);
      }
      if (draft.closure !== 'none') sew('front-left-hem', 1, 'front-right-hem', 3, true);
    }
  } else {
    for (const edge of [0, 5, 7, 9]) sew('front', edge, 'back', edge);
  }
  if (ribbed && !bomber) {
    sew('front-hem', 1, 'back-hem', 1);
    sew('front-hem', 3, 'back-hem', 3);
  }

  for (const side of ['left', 'right'] as const) {
    const left = side === 'left';
    const sleeve = `${side}-sleeve`;
    const cuff = `${side}-cuff`;
    const hood = `${side}-hood`;
    const cuffStart = (p.sleeveTop - p.wrist) / 2;
    const column = left ? 6 : p.width + 22;
    add(sleeve, left ? 'Left sleeve' : 'Right sleeve',
      hoodie
        ? [[0, 3.2], [p.sleeveTop / 2, 0], [p.sleeveTop, 3.2],
            [cuffStart + p.wrist, p.sleeve], [cuffStart, p.sleeve]]
        : [[0, 0], [p.sleeveTop / 2, 0], [p.sleeveTop, 0],
            [cuffStart + p.wrist, p.sleeve], [cuffStart, p.sleeve]],
      sleeve, [column, p.length + 39], undefined, hoodie ? { 0: -2.2, 1: -2.2 } : undefined);
    sew(sleeve, 2, sleeve, 4, true);
    sew(sleeve, 0, jacket ? `front-${side}` : 'front', jacket ? left ? 6 : 3 : left ? 10 : 6, !left);
    sew(sleeve, 1, 'back', left ? 10 : 6, left);
    if (ribbed) {
      const cuffWidth = p.wrist * .88;
      add(cuff, left ? 'Left rib cuff' : 'Right rib cuff',
        [[0, 0], [cuffWidth, 0], [cuffWidth, p.cuff], [0, p.cuff]], cuff, [column, p.length + p.sleeve + 53]);
      sew(cuff, 0, sleeve, 3, true, 0, true);
      sew(cuff, 1, cuff, 3, true);
    }
    if (!hoodie) continue;
    add(hood, left ? 'Left hood' : 'Right hood',
      [[0, 4.5], [p.hoodWidth * .44, 0], [p.hoodWidth, 6.5],
        ...p.hoodBottom.slice().reverse().map(x => [x, p.hoodLength] as [number, number])],
      hood, [p.width * 2 + 39, left ? 8 : p.hoodLength + 25], undefined, { 0: -1.8, 1: -2.6, 2: -1.6 });
    const neckEdges = left ? [2, 1, 1, 2] : [3, 4, 4, 3];
    neckEdges.forEach((edge, index) => sew(hood, index + 3, index < 2 ? 'back' : 'front',
      edge, left ? index < 2 : index >= 2));
    const facing = `${side}-hood-facing`;
    const facingH = p.hoodLength - 4.5;
    add(facing, left ? 'Left hood facing' : 'Right hood facing',
      [[0, 0], [3.2, 0], [3.2, facingH], [0, facingH]],
      facing, [p.width * 2 + p.hoodWidth + 46, left ? 12.5 : p.hoodLength + 29.5]);
    sew(facing, 3, hood, 7, false);
  }
  if (jacket || crew) {
    const collar = [...p.hoodBottom, ...p.hoodBottom.slice(0, 4).reverse().map(x => p.hoodWidth * 2 - x)];
    add('collar', crew ? 'Rib neckband' : overshirt ? 'Point collar' : 'Stand collar', [
      ...collar.map(x => [x, 0] as [number, number]),
      ...collar.slice().reverse().map((x,i) => [x, crew ? 2.8 : overshirt && (i===0||i===collar.length-1) ? 7.1 : 5] as [number, number]),
    ], 'collar', [p.width * 2 + 39, 8]);
    const neckSeams: [string, number, boolean][] = [
      [crew ? 'front' : 'front-left', 2, true], [crew ? 'front' : 'front-left', 1, true], ['back', 1, false], ['back', 2, false],
      ['back', 3, false], ['back', 4, false], [crew ? 'front' : 'front-right', crew ? 4 : 1, true],
      [crew ? 'front' : 'front-right', crew ? 3 : 0, true],
    ];
    neckSeams.forEach(([id, index, reverse], edge) => sew('collar', edge, id, index, reverse));
    if (crew) sew('collar', 8, 'collar', 17, true);
  }
  if (jacket) {
    for (const side of ['left', 'right']) {
      if (draft.pockets !== side && draft.pockets !== 'both') continue;
      const parent = `front-${side}`;
      add(`${side}-pocket`, `${side} patch pocket`, [[0, 0], [14, 0], [14, 15], [0, 15]],
        `${side}-pocket`, [p.width * 2 + 39, side === 'left' ? 30 : 52], parent);
      if (draft.flaps) add(`${side}-flap`, `${side} pocket flap`, [[0, 0], [14, 0], [14, 5], [7, 6], [0, 5]],
        `${side}-flap`, [p.width * 2 + 60, side === 'left' ? 30 : 52], parent);
    }
  }
  if (!hoodie) return draft;
  for (const edge of [0, 1, 2]) sew('left-hood', edge, 'right-hood', edge);
  const pocketWidth = p.width * .37;
  const pocketHeight = p.length * .33;
  add('kangaroo-pocket', 'Kangaroo pocket',
    [[-pocketWidth * .68, 0], [pocketWidth * .68, 0], [pocketWidth, pocketHeight * .72],
      [pocketWidth * .96, pocketHeight], [-pocketWidth * .96, pocketHeight], [-pocketWidth, pocketHeight * .72]],
    'front-pocket', [p.width * 2 + p.hoodWidth + 76, 8], 'front');
  const slantLen = Math.hypot(pocketWidth * .32, pocketHeight * .72);
  add('left-pocket-binding', 'Left pocket binding',
    [[-pocketWidth - 3.5, 0], [-pocketWidth - 1.3, 0], [-pocketWidth - 1.3, slantLen], [-pocketWidth - 3.5, slantLen]],
    'front-pocket', [p.width * 2 + p.hoodWidth + 76, pocketHeight + 16], 'front');
  add('right-pocket-binding', 'Right pocket binding',
    [[pocketWidth + 1.3, 0], [pocketWidth + 3.5, 0], [pocketWidth + 3.5, slantLen], [pocketWidth + 1.3, slantLen]],
    'front-pocket', [p.width * 2 + p.hoodWidth + 76, pocketHeight + 16], 'front');
  const visible = (piece: string, ...edges: number[]) => edges.map(edge => ({ piece, edge }));
  draft.topstitchEdges ??= [
    ...visible('left-sleeve', 0, 1), ...visible('right-sleeve', 0, 1),
    ...visible('left-hood', 0, 1, 2, 7), ...visible('right-hood', 7),
    ...visible('left-hood-facing', 1), ...visible('right-hood-facing', 1),
    ...visible('front', 0, 1, 2, 3, 4, 5), ...visible('back', 0, 1, 2, 3, 4, 5),
    ...visible('front-hem', 0, 2), ...visible('back-hem', 0, 2),
    ...visible('left-cuff', 0, 2), ...visible('right-cuff', 0, 2),
    ...visible('kangaroo-pocket', 0, 1, 2, 3, 4, 5),
    ...visible('left-pocket-binding', 1), ...visible('right-pocket-binding', 3),
  ];
  return draft;
}

export function createTopFit(draft: DraftProject) {
  const body = FIT[draft.base];
  const p = dimensions(draft);
  const tee = draft.style === 'T-shirt';
  const hoodie = draft.style === 'Hoodie';
  const retail = draft.cut === 'retail-hoodie' || draft.cut === 'mockup-hoodie-v2';
  const crew = draft.style === 'Crewneck';
  const worn = retail || crew ? HOODIE_BODIES[draft.base] : undefined;
  const oversized = draft.fit === 'oversized';
  const reference = retail ? hoodieMeasurements(draft.base, HOODIE_BLOCK_SIZE, draft.fit) : body;
  const ease = worn ? clamp((draft.chest - reference.chest) * .0018, -.028, .077) + (oversized ? .014 : -.014)
    : (draft.chest - body.chest) * .0018 + (oversized ? 0 : -.012);
  const outer = new Vector3(...(worn?.shoulder ?? body.shoulder)).add(new Vector3(worn ? ease * .45 : ease, 0, 0));
  const pit = new Vector3(...(worn?.underarm ?? body.underarm));
  // Extra room under the drop shoulder lets the hoodie sides fall straight
  // into the waistband. The two forms still use their own arm and hip paths.
  const underarmEase = hoodie ? (body.hipWidth - pit.x) * (oversized ? .85 : .35) : 0;
  pit.x += worn ? (oversized ? .012 : 0) + ease * .35 : ease * .6 + underarmEase;
  if (retail && !oversized) {
    outer.y -= draft.base === 'male' ? .004 : .017;
    pit.y += draft.base === 'male' ? .006 : .014;
  }
  const shoulderCenter = outer.clone().lerp(pit, .5);
  const shoulderRadius = outer.clone().sub(shoulderCenter);
  const hemRange = body.neckRise - p.length / 100;
  const hip = draft.base === 'female' ? .965 : 1.005;
  const hemY = Math.min(pit.y - .06, retail ? Math.max(hip + p.band / 100, hemRange) : hemRange);
  const hipSection=sampleTorsoSection(draft.base,hemY);
  const shoulderBladeY=draft.base==='male'?1.51:1.48;
  const shoulderBlade=sampleTorsoSection(draft.base,shoulderBladeY);
  const sleeveLengthDelta = tee ? 0 : clamp((draft.sleeve - reference.sleeve) / 100,
    worn ? -.039 : -.15, worn ? .013 : .13);
  const armholeDepth = retail ? sampleSleeveSection(draft.base,0).depthRadius
    + (oversized ? .015 : 0) + Math.max(0,ease) * .08
    : (worn?.sleeve.capDepth ?? body.armholeDepth) + ease * (worn ? .12 : .3);
  const hand = new Vector3(...body.wristCenter).add(new Vector3(.47, -.79, .36).multiplyScalar(sleeveLengthDelta));
  const cuffUpper = hand.clone().lerp(new Vector3(...body.forearm), .36);
  const armPath = new CatmullRomCurve3([
    shoulderCenter,
    new Vector3(...body.upperArm),
    new Vector3(...body.elbow),
    new Vector3(...body.forearm).lerp(cuffUpper, .28),
    cuffUpper,
  ]);
  const rimX = p.rimX.map(position => position / p.width);
  const wornCrown = worn && new CatmullRomCurve3(worn.crown.map(point => new Vector3(...point)));
  const rawEdge = (turn: number, amount: number) => crew && draft.distress
    ? draft.distress * amount * (.36 + .26 * Math.sin(7 * turn) + .21 * Math.cos(17 * turn) + .17 * Math.sin(13 * turn))
    : 0;

  function armhole(angle: number, left: boolean) {
    const point = shoulderCenter.clone().addScaledVector(shoulderRadius, Math.cos(angle));
    point.x *= left ? -1 : 1;
    point.z += Math.sin(angle) * armholeDepth;
    return point;
  }

  function neckline(u: number, front: boolean) {
    const angle = (u - .5) * Math.PI;
    const curve = Math.cos(angle);
    if (worn) {
      const { neck } = worn;
      return new Vector3(neck.width * Math.sin(angle),
        mix(neck.sideY, front ? neck.frontY : neck.backY, curve),
        mix(neck.sideZ, front ? neck.frontZ : neck.backZ, curve));
    }
    return new Vector3(body.neckSpan * Math.sin(angle),
      mix(body.neckRise, front ? body.neckFrontY - (tee ? .026 : 0) : body.neckBackY, curve),
      mix(body.seamZ, front ? body.neckFrontZ : body.neckBackZ, curve));
  }

  function top(u: number, front: boolean) {
    const left = u <= .5;
    const neckU = (u - rimX[1]) / (rimX[5] - rimX[1]);
    if (neckU >= 0 && neckU <= 1) return neckline(neckU, front);
    const neck = neckline(left ? 0 : 1, front);
    const edgeWeight = left ? (rimX[1] - u) / rimX[1] : (u - rimX[5]) / (1 - rimX[5]);
    const result = neck.lerp(armhole(0, left), edgeWeight);
    result.y += (worn ? .010 : .012) * wave(edgeWeight);
    return result;
  }

  function wornDepth(angle: number, y: number, front: boolean, seamZ: number, rib: number) {
    const section = sampleTorsoSection(draft.base, y);
    const comfort = mix(oversized ? .025 : .020, .018, rib) + Math.max(0, ease) * .15;
    // Fabric hangs below the bust instead of tracing the hollow under it.
    const hang = .080 + .023 * smooth((y - 1.15) / .315);
    const fall = smooth((y-hemY)/Math.max(.02,shoulderBladeY-hemY));
    const backHang = mix(hipSection.back,shoulderBlade.back,fall);
    const blendBack = retail && y<shoulderBladeY ? mix(section.back,Math.min(section.back,backHang),oversized?.68:.49) : section.back;
    const surface = front ? Math.max(section.front, draft.base === 'female' && y < 1.466 ? hang : section.front) + comfort
      : blendBack - comfort;
    return mix(seamZ, surface, Math.pow(Math.max(0, Math.cos(angle)), retail&&!front?.5:.6));
  }

  function section(u: number, t: number, front: boolean, rib = 0) {
    const angle = (u - .5) * Math.PI;
    const across = Math.sin(angle);
    if (worn) {
      const y = mix(pit.y, hemY, t) - rib * p.band / 100 - rawEdge((front ? u : 2 - u) * Math.PI, .034) * rib ** 3;
      const anatomy = sampleTorsoSection(draft.base, y);
      const easeAtSide = (oversized ? .035 : .021) + ease * .42;
      const drapeWidth = retail ? Math.max(pit.x+(oversized?.026:.014),hipSection.width+(oversized?.025:.008))
        - (oversized?.005:.012)*wave(t) : mix(pit.x, anatomy.width+.022,t)-.021*wave(t);
      const bodyWidth = Math.max(anatomy.width+easeAtSide,drapeWidth);
      const width = mix(mix(bodyWidth, pit.x, 1 - smooth(t / (retail?.23:.32))), anatomy.width + .016 + Math.max(0, ease) * .22, rib);
      const seamZ = mix(pit.z, draft.base === 'female' ? -.015 : -.043, t);
      const fold = (1 - rib) * (retail&&!front?.0017:.0024) * wave(t) * Math.sin(u * 17 + 5 * t);
      return new Vector3(across * width, y + fold, wornDepth(angle, y, front, seamZ, rib) + fold);
    }
    const depthCurve = Math.pow(Math.max(0, Math.cos(angle)), hoodie ? .74 : .82);
    const extraSweep = retail && oversized ? .01 * wave(t) : 0;
    const halfWidth = mix(pit.x, body.hipWidth + ease, t) + extraSweep
      + Math.max(0, body.bodyWidth + ease - pit.x) * .4 * wave(t);
    const centerZ = mix(body.seamZ, -.026, t);
    const depth = (front ? body.chestDepth : body.backDepth) + ease * .28 - t * (front ? .026 : .011);
    const folds = (1 - rib) * .006 * wave(t) * Math.sin(u * 23 + 3.7 * t);
    return new Vector3(across * (halfWidth - rib * .006),
      mix(pit.y, hemY, t) - rib * p.band / 100 + folds,
      centerZ + (front ? 1 : -1) * depthCurve * (depth + folds - rib * .005));
  }

  function torso(x: number, y: number, front: boolean) {
    const u = clamp(x / p.width);
    if (y >= p.armhole) return section(u, clamp((y - p.armhole) / (p.length - p.armhole)), front);
    const bottom = section(u, 0, front);
    const shoulderLine = front ? p.front : p.back;
    let i = 1;
    while (i < rimX.length - 1 && u > rimX[i]) i++;
    const outlineY = mix(shoulderLine[i - 1], shoulderLine[i], (u - rimX[i - 1]) / (rimX[i] - rimX[i - 1]));
    const t = clamp((y - outlineY) / (p.armhole - outlineY));
    const middle = top(u, front).lerp(bottom, t);
    const side = armhole((front ? 1 : -1) * Math.PI * t, false);
    const straight = outer.clone().lerp(pit, t);
    const across = Math.abs(2 * u - 1);
    const sideWeight = Math.pow(across, retail && !front ? 3.1 : 2);
    middle.x += (u <= .5 ? -1 : 1) * (side.x - straight.x) * sideWeight;
    middle.y += (side.y - straight.y) * sideWeight;
    middle.z += (side.z - straight.z) * sideWeight;
    if (worn) {
      const back = retail && !front;
      const skinDepth = wornDepth((u - .5) * Math.PI, middle.y, front, pit.z, 0);
      const holdCollar = 1 - smooth(t / (back ? .24 : .38));
      const holdArmhole = Math.pow(across, back ? 4.1 : 2.8);
      middle.z = mix(skinDepth, middle.z, Math.max(holdCollar, holdArmhole));
    } else {
      middle.z += (front ? hoodie ? .052 : .038 : -.037) * wave(t) * (1 - sideWeight);
    }
    return middle;
  }

  function sleeve(u: number, t: number, left: boolean, rib: number) {
    const angle = Math.PI * (1 - 2 * u);
    if (t === 0 && rib === 0) return armhole(angle, left);
    const along = tee ? t * clamp(draft.sleeve / body.sleeve, .12, 1) : t;
    const center = armPath.getPoint(along);
    const direction = armPath.getTangent(along);
    const outward = new Vector3(-direction.y, direction.x, 0).normalize();
    const forward = direction.clone().cross(outward).normalize();
    const shoulderBias = worn ? 1 - smooth(t / .28) : clamp(1 - t * 5);
    outward.lerp(shoulderRadius.clone().normalize(), shoulderBias).normalize();
    forward.lerp(new Vector3(0, 0, 1), shoulderBias).normalize();
    if (retail) {
      const shape = sampleSleeveSection(draft.base, along);
      const join = smooth(along / .115);
      const addedRoom = ((oversized ? .010 : 0) + Math.max(0,ease) * .065) * (1 - smooth((along - .58) / .42));
      const taper = smooth((along - .065) / .14) * (1 - smooth((along - .68) / .28));
      const slimmer = (draft.base === 'male' ? .008 : .007) * taper;
      const shorterCuff = Math.max(0,-sleeveLengthDelta) * .18 * smooth((along - .70) / .3);
      const radius = mix(shoulderRadius.length(),shape.acrossRadius + addedRoom - slimmer,join) + shorterCuff;
      const depth = mix(armholeDepth,shape.depthRadius + addedRoom - slimmer * .9,join) + shorterCuff;
      const folds = (oversized ? .0028 : .0015) * wave(t) * Math.sin(19 * t + 2 * angle) * (.38 + .62 * t);
      center.lerp(hand,rib);
      center.addScaledVector(outward,shape.acrossOffset * (1 - .46 * rib) + Math.cos(angle) * (radius + folds - .006 * rib));
      center.addScaledVector(forward,shape.depthOffset * (1 - .46 * rib) + Math.sin(angle) * (depth + folds - .005 * rib));
      center.x *= left ? -1 : 1;
      return center;
    }
    const taper = smooth((along - .18) / .82);
    const cuffEase = Math.max(0, -sleeveLengthDelta) * .2 + Math.max(0, ease) * .035;
    const radius = worn
      ? mix(shoulderRadius.length(), mix(worn.sleeve.upper, worn.sleeve.cuff + .009 + cuffEase, taper), smooth(along / .44))
      : mix(shoulderRadius.length(), body.wristRadius, Math.pow(along, hoodie ? .68 : .78));
    const depth = worn
      ? mix(armholeDepth, mix(worn.sleeve.upperDepth, worn.sleeve.cuffDepth + .007 + cuffEase, taper), smooth(along / .46))
      : mix(armholeDepth, body.wristRadius * .92, along);
    const ripple = (worn ? .004 : .010) * wave(t) * Math.sin(25 * t + 3 * angle) * (t * .7 + .3);
    center.lerp(hand, rib);
    center.addScaledVector(outward, Math.cos(angle) * (radius + ripple - rib * (worn ? .009 : .004)));
    center.addScaledVector(forward, Math.sin(angle) * (depth + ripple - rib * (worn ? .007 : .003)));
    center.addScaledVector(direction, rawEdge(angle, .020) * rib ** 3);
    center.x *= left ? -1 : 1;
    return center;
  }

  function neckUnderHood(x: number, left: boolean) {
    let i = 1;
    while (i < p.hoodBottom.length - 1 && x > p.hoodBottom[i]) i++;
    const f = clamp((x - p.hoodBottom[i - 1]) / (p.hoodBottom[i] - p.hoodBottom[i - 1]));
    const bottom = neckline(i <= 2 ? .5 + (i - 1 + f) * .25 : 1 - (i - 3 + f) * .25, i <= 2);
    bottom.x *= left ? -1 : 1;
    return bottom;
  }

  function hood(x: number, y: number, left: boolean) {
    const s = clamp(x / p.hoodWidth);
    const crownY = s < .44 ? mix(4.5, 0, s / .44) : mix(0, 6.5, (s - .44) / .56);
    const t = clamp((p.hoodLength - y) / (p.hoodLength - crownY));
    const side = left ? -1 : 1;
    if (worn && wornCrown) {
      const result = neckUnderHood(x, left).lerp(wornCrown.getPoint(s), t);
      const fullness = Math.pow(wave(t), .62);
      const width = worn.hoodWidth * (1 - Math.pow(s, 1.6)) + .016 * wave(s);
      result.x = result.x * (1 - .64 * fullness) + side * fullness * width;
      result.z += wave(t) * mix(.004, -.022, s);
      return result;
    }
    const frontTop = new Vector3(...body.crownFront);
    const rearTop = new Vector3(...body.crownBack);
    const crown = frontTop.clone().lerp(rearTop, s);
    crown.y += (body.crownRise - (retail ? .012 : 0)) * wave(s);
    const result = neckUnderHood(x, left).lerp(crown, t);
    const arch = Math.pow(wave(t), retail ? .67 : .5);
    const faceWidth = body.hoodWidth - (retail ? .011 : 0);
    const hoodSide = body.hoodSide - (retail ? .009 : 0);
    result.x += side * arch * (faceWidth * (1 - s) + hoodSide * wave(s));
    result.z += wave(t) * (.013 * (1 - s) - .043 * s);
    // The opening lifts gently over the forehead and wraps behind the jaw.
    result.y += wave(t) * .017 * (1 - s);
    return result;
  }

  const jacketGap = crew ? 0 : draft.closure === 'none' ? 1 : draft.opening;
  const pocketPoint = (piece: DraftPiece, v: Vector2) => {
    if (piece.id === 'kangaroo-pocket') return new Vector2(p.width / 2 + v.x * .92, p.length * .644 + v.y);
    if (piece.id === 'left-pocket-binding' || piece.id === 'right-pocket-binding') {
      const pocketW = p.width * .37, pocketH = p.length * .33;
      const slantLen = Math.hypot(pocketW * .32, pocketH * .72);
      const t = clamp(v.y / Math.max(.001, slantLen));
      const leftSide = piece.id === 'left-pocket-binding';
      const baseX = leftSide ? mix(-pocketW * .68, -pocketW, t) : mix(pocketW * .68, pocketW, t);
      const edgeOffset = leftSide ? (v.x - (-pocketW - 1.3)) : (v.x - (pocketW + 1.3));
      return new Vector2(p.width / 2 + (baseX + edgeOffset * .55) * .92, p.length * .644 + t * pocketH * .72);
    }
    const start = (piece.id.startsWith('left-') ? .16 : .61) * p.width;
    return new Vector2(start + v.x, Math.max(p.armhole + 3, p.length - 21) + v.y - (piece.id.endsWith('flap') ? 4 : 0));
  };
  return {
    pocketPoint,
    place(piece: DraftPiece, v: Vector2): Vector3 | null {
      if ((piece.id === 'front' || piece.id === 'back') && piece.placement === piece.id) {
        return torso(v.x, v.y, piece.id === 'front');
      }
      const left = piece.id.startsWith('left-');
      if ((piece.id === 'front-left' || piece.id === 'front-right') && piece.placement === 'front') {
        const sign = piece.id.endsWith('left') ? -1 : 1;
        const position = torso(v.x, v.y, true);
        if (jacketGap) {
          const centerWeight = Math.max(0, 1 - Math.abs(v.x - p.width * .5) / (p.width * .25));
          const release = clamp(1 - (v.y - p.front[3]) / Math.max(2, (p.length - p.front[3]) * jacketGap));
          position.x += sign * .08 * centerWeight * release;
        }
        return position;
      }
      if (piece.id === 'collar' && piece.placement === 'collar') {
        const second = v.x > p.hoodWidth;
        const local = second ? p.hoodWidth * 2 - v.x : v.x;
        const point = neckUnderHood(local, !second);
        const rise = v.y * .01;
        point.x *= 1 + rise * 3;
        point.z = (point.z - body.seamZ) * (1 + rise * 2) + body.seamZ;
        point.y += rise;
        point.x += (second ? 1 : -1) * .08 * Math.max(0, 1 - local / (p.hoodWidth * .4)) * Number(jacketGap > 0);
        if (draft.style === 'Overshirt') {
          const towardFront = clamp(1 - local / (p.hoodWidth * .66));
          point.x += (second ? 1 : -1) * rise * (.55 + towardFront * .35);
          point.y -= rise * (1 + towardFront * .52) * clamp(rise / .032);
          point.z += rise * .40 * towardFront;
        }
        return point;
      }
      if (piece.id === piece.placement) {
        const ribWidth = piece.points[1].x - piece.points[0].x;
        if (piece.id.endsWith('-hem')) {
          let u = clamp((v.x - piece.points[0].x) / Math.max(.001, ribWidth));
          if (piece.id.includes('-left-')) u *= .5;
          if (piece.id.includes('-right-')) u = .5 + u * .5;
          const point = section(u, 1, piece.id.startsWith('front'), clamp(v.y / p.band));
          if (draft.style === 'Bomber jacket' && draft.closure === 'none' && piece.id.startsWith('front')) {
            point.x += (piece.id.includes('-left-') ? -1 : 1) * .012 * (1 - Math.abs(u - .5) * 2);
          }
          return point;
        }
        if (piece.id.endsWith('-cuff')) return sleeve(clamp((v.x - piece.points[0].x) / Math.max(.001, ribWidth)), 1, left, clamp(v.y / p.cuff));
        if (piece.id.endsWith('-sleeve')) {
          const capRise = hoodie ? 3.2 : 0;
          const t = clamp((v.y - capRise * Math.abs(2 * clamp(v.x / Math.max(.001, p.sleeveTop)) - 1)) / Math.max(1, p.sleeve - capRise));
          const width = mix(p.sleeveTop, p.wrist, t);
          const leading = (p.sleeveTop - width) / 2;
          return sleeve(clamp((v.x - leading) / width), t, left, 0);
        }
        if (piece.id.endsWith('-hood')) return hood(v.x, v.y, left);
        if (piece.id.endsWith('-hood-facing')) {
          const rim = hood(0, v.y + 4.5, left);
          const outset = v.x * .002;
          rim.z += outset * .6;
          rim.x += (left ? -1 : 1) * outset * .4;
          return rim;
        }
      }
      if (piece.attachTo && (piece.placement.endsWith('pocket') || piece.placement.endsWith('flap'))) {
        const mapped = pocketPoint(piece, v);
        const lift = (piece.id.endsWith('flap') || piece.id.endsWith('binding') ? .011 : .005) + (worn ? .003 : .007) * wave(v.y / (p.length * .33));
        return torso(mapped.x, mapped.y, true).add(new Vector3(0, 0, lift));
      }
      return null;
    },
  };
}
