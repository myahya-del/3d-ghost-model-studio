import * as THREE from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {edgePoints,type DraftCloth,type ClothPanel,type DraftProject} from './pattern-engine';
export type StitchSettings={rows:number;offsetMm:number;spacingMm:number;lengthMm:number;gapMm:number;diameterMm:number;liftMm:number;face:1|-1;style?:'lock'|'chain'|'cover';backtackMm?:number};
export const DEFAULT_STITCH:StitchSettings={rows:2,offsetMm:2,spacingMm:3,lengthMm:3,gapMm:1.5,diameterMm:.55,liftMm:.6,face:1,style:'lock',backtackMm:6};
type SampleFace = {
  ids: [number, number, number];
  a: THREE.Vector2; b: THREE.Vector2; c: THREE.Vector2;
  den: number;
};
type SurfaceBinding = { ids: [number, number, number]; weights: [number, number, number] };
const CELL_CM = 3.5;
const key = (x: number, y: number) => `${x}:${y}`;

export function stitchEdges(d: DraftProject) {
  return d.topstitchEdges ?? d.seams.filter(s => (s.start ?? 0) === 0).map(s => ({ piece: s.a, edge: s.edgeA }));
}

// The 2D pattern chooses the attachment. The sewn face orientation supplies
// the outside normal for either body, including sleeves and the hood crown.
export function panelSampler(cloth: DraftCloth, panel: ClothPanel) {
  const geometry = cloth.geometry(panel);
  const normals = geometry.getAttribute('normal');
  const grid = new Map<string, SampleFace[]>();
  for (let i = 0; i < panel.indices.length; i += 3) {
    const ids = panel.indices.slice(i, i + 3) as SampleFace['ids'];
    const [a, b, c] = ids.map(id => panel.flat[id]);
    const den = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
    if (Math.abs(den) < 1e-9) continue;
    const face = { ids, a, b, c, den };
    const left = Math.floor((Math.min(a.x, b.x, c.x) - 1e-6) / CELL_CM);
    const right = Math.floor((Math.max(a.x, b.x, c.x) + 1e-6) / CELL_CM);
    const top = Math.floor((Math.min(a.y, b.y, c.y) - 1e-6) / CELL_CM);
    const bottom = Math.floor((Math.max(a.y, b.y, c.y) + 1e-6) / CELL_CM);
    for (let x = left; x <= right; x++) for (let y = top; y <= bottom; y++) {
      const cell = key(x, y);
      const entries = grid.get(cell);
      if (entries) entries.push(face);
      else grid.set(cell, [face]);
    }
  }
  const bind = (point: THREE.Vector2): SurfaceBinding | null => {
    const faces = grid.get(key(Math.floor(point.x / CELL_CM), Math.floor(point.y / CELL_CM)));
    if (!faces) return null;
    for (const { a, b, c, den, ids } of faces) {
      const u = ((b.y - c.y) * (point.x - c.x) + (c.x - b.x) * (point.y - c.y)) / den;
      const v = ((c.y - a.y) * (point.x - c.x) + (a.x - c.x) * (point.y - c.y)) / den;
      const w = 1 - u - v;
      if (Math.min(u, v, w) >= -1e-6) return { ids, weights: [u, v, w] };
    }
    return null;
  };
  return {
    bind,
    sample(point: THREE.Vector2, lift: number, face = 1) {
      const binding = bind(point);
      if (!binding) return null;
      const result = new THREE.Vector3(), normal = new THREE.Vector3(), scratch = new THREE.Vector3();
      binding.ids.forEach((id, i) => {
        result.addScaledVector(scratch.fromArray(cloth.positions, (panel.start + id) * 3), binding.weights[i]);
        normal.addScaledVector(scratch.fromBufferAttribute(normals, id), binding.weights[i]);
      });
      return result.addScaledVector(normal.normalize(), lift * face);
    },
    dispose: () => geometry.dispose(),
  };
}

// During simulation the visible thread is a light line preview attached to
// each moving cloth face. Solid thread tubes are rebuilt on pause/settle.
export function createLiveTopstitches(cloth: DraftCloth) {
  const settings = { ...DEFAULT_STITCH, ...cloth.draft.topstitch };
  const edges = stitchEdges(cloth.draft);
  const bindings: SurfaceBinding[] = [];
  for (const panel of cloth.panels) {
    const selected = [...new Set(edges.filter(edge => edge.piece === panel.piece.id).map(edge => edge.edge))];
    if (!selected.length) continue;
    const sampler = panelSampler(cloth, panel);
    const points = panel.piece.points;
    const orientation = Math.sign(points.reduce((area, a, i) => {
      const b = points[(i + 1) % points.length];
      return area + a.x * b.y - a.y * b.x;
    }, 0));
    for (const edge of selected) {
      const path = edgePoints(panel.piece, edge);
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1], b = path[i], len = a.distanceTo(b);
        if (len < 1e-6) continue;
        const along = b.clone().sub(a).normalize();
        const inward = new THREE.Vector2(-along.y, along.x).multiplyScalar(orientation);
        const dash = settings.lengthMm * .1;
        const period = (settings.lengthMm + settings.gapMm) * .1;
        for (let row = 0; row < settings.rows; row++) {
          const inset = (settings.offsetMm + row * settings.spacingMm) * .1;
          for (let t = 0; t + dash <= len && bindings.length < 30000; t += period) {
            const start = sampler.bind(a.clone().addScaledVector(along, t).addScaledVector(inward, inset));
            const end = sampler.bind(a.clone().addScaledVector(along, t + dash).addScaledVector(inward, inset));
            if (start && end) {
              for (const anchor of [start, end]) {
                bindings.push({ ...anchor, ids: anchor.ids.map(id => panel.start + id) as SurfaceBinding['ids'] });
              }
            }
          }
        }
      }
    }
    sampler.dispose();
  }
  const geometry = new THREE.BufferGeometry();
  const attribute = new THREE.Float32BufferAttribute(new Float32Array(bindings.length * 3), 3);
  attribute.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', attribute);
  const line = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
    color: cloth.draft.stitch, transparent: true, opacity: .86, depthWrite: false,
  }));
  line.frustumCulled = false;
  line.name = 'Live topstitching';
  const point = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const normal = new THREE.Vector3();
  return { line, sync() {
    for (const [i, { ids, weights }] of bindings.entries()) {
      a.fromArray(cloth.positions, ids[0] * 3);
      b.fromArray(cloth.positions, ids[1] * 3);
      c.fromArray(cloth.positions, ids[2] * 3);
      point.copy(a).multiplyScalar(weights[0]).addScaledVector(b, weights[1]).addScaledVector(c, weights[2]);
      normal.copy(b).sub(a).cross(c.sub(a)).normalize();
      point.addScaledVector(normal, settings.liftMm * .001 * settings.face);
      attribute.setXYZ(i, point.x, point.y, point.z);
    }
    attribute.needsUpdate = true;
  } };
}
export function createTopstitches(cloth:DraftCloth){const group=new THREE.Group();group.name='Surface-attached topstitching';const settings={...DEFAULT_STITCH,...cloth.draft.topstitch},geometries:THREE.BufferGeometry[]=[];let skipped=0,segments=0,maxSegmentMm=0;
  for(const panel of cloth.panels){const edges=stitchEdges(cloth.draft).filter(e=>e.piece===panel.piece.id).map(e=>e.edge);if(!edges.length)continue;const sampler=panelSampler(cloth,panel),points=panel.piece.points,sign=points.reduce((sum,a,i)=>{const b=points[(i+1)%points.length];return sum+a.x*b.y-a.y*b.x;},0)>=0?1:-1;
    for(const edge of [...new Set(edges)]){const path=edgePoints(panel.piece,edge),lengths=[0];for(let j=1;j<path.length;j++)lengths.push(lengths[j-1]+path[j].distanceTo(path[j-1]));const total=lengths.at(-1)!;
      const at=(distance:number,inset:number)=>{let j=1;while(j<lengths.length-1&&lengths[j]<distance)j++;const a=path[j-1],b=path[j],t=(distance-lengths[j-1])/Math.max(1e-9,lengths[j]-lengths[j-1]),direction=b.clone().sub(a).normalize();return a.clone().lerp(b,t).add(new THREE.Vector2(-direction.y,direction.x).multiplyScalar(sign*inset));};
      for(let row=0;row<settings.rows;row++){const inset=(settings.offsetMm+row*settings.spacingMm)/10;
        for(let d=0;d<total;d+=(settings.lengthMm+settings.gapMm)/10){if(segments>=25000)break;const end=Math.min(total,d+settings.lengthMm/10);if(end-d<.02)continue;
          // A stitch must conform to the draped surface between its endpoints.
          // Straight cylinders visibly cut through curved mannequin areas.
          const subdivisions=Math.max(3,Math.ceil((end-d)*10/.75)),curvePoints:THREE.Vector3[]=[];
          for(let sample=0;sample<=subdivisions;sample++){const t=sample/subdivisions,along=THREE.MathUtils.lerp(d,end,t),chainLift=settings.style==='chain'?Math.sin(Math.PI*t)*settings.diameterMm*.55/1000:0,point=sampler.sample(at(along,inset),(settings.liftMm/1000)+chainLift,settings.face);if(!point){curvePoints.length=0;break;}curvePoints.push(point);}
          if(curvePoints.length<2){skipped++;continue;}let span=0;for(let i=1;i<curvePoints.length;i++)span+=curvePoints[i].distanceTo(curvePoints[i-1]);if(span>Math.max(.006,(settings.lengthMm/1000)*2.5)){skipped++;continue;}maxSegmentMm=Math.max(maxSegmentMm,span*1000);
          const curve=new THREE.CatmullRomCurve3(curvePoints,false,'centripetal'),radius=settings.diameterMm/2000,g=new THREE.TubeGeometry(curve,Math.max(3,subdivisions*2),radius,6,false);geometries.push(g);segments++;
          // Back-tacks are short reinforcing passes at the start and end of a
          // sewn edge. Offset them by a fraction of the thread diameter so the
          // passes remain visible instead of depth-fighting each other.
          const tack=settings.backtackMm||0,isEnd=d===0||end>=total-.001;if(tack>0&&isEnd){const tackEnd=Math.min(end,d+tack/10),tackPoints:THREE.Vector3[]=[];for(let sample=0;sample<=3;sample++){const along=THREE.MathUtils.lerp(d,tackEnd,sample/3),point=sampler.sample(at(along,inset),settings.liftMm/1000+settings.diameterMm*.35/1000,settings.face);if(point)tackPoints.push(point);}if(tackPoints.length===4){geometries.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(tackPoints,false,'centripetal'),6,radius,6,false));segments++;}}
        }
      }
    }sampler.dispose();
  }
  if(geometries.length){const merged=mergeGeometries(geometries);geometries.forEach(g=>g.dispose());if(merged){merged.computeVertexNormals();const m=new THREE.MeshStandardMaterial({color:cloth.draft.stitch,roughness:settings.style==='chain'?.68:.84,metalness:0});m.name='Threadlab_Stitches';const mesh=new THREE.Mesh(merged,m);mesh.name=`Threadlab_${settings.style||'lock'}_Topstitches`;mesh.castShadow=true;mesh.receiveShadow=false;group.add(mesh);}}
  group.userData={stitchSegments:segments,skippedAtEdges:skipped,truncated:segments>=25000,style:settings.style||'lock',backtackMm:settings.backtackMm||0,maxSegmentMm};return group;
}
