import type {FittingBase} from './pattern-engine';

export type BodyColliderMetadata={
  schema:'threadlab-body-sdf-1'|'threadlab-body-sdf-2';
  gender:FittingBase;
  dimensions:[number,number,number];
  minimum:[number,number,number];
  maximum:[number,number,number];
  quantization:number;
  sourceModel:string;
  targetHeight:number;
  samples:number;
};

export type BodyCollider = {
  metadata: BodyColliderMetadata;
  values: Int16Array;
  spacing: [number, number, number];
  sampleError: number;
};

export type BodySample = { distance: number; gx: number; gy: number; gz: number };
const cache = new Map<FittingBase, Promise<BodyCollider>>();
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function decodeBodyCollider(metadata:BodyColliderMetadata,buffer:ArrayBuffer):BodyCollider{
  const expected=metadata.dimensions[0]*metadata.dimensions[1]*metadata.dimensions[2];
  if (!['threadlab-body-sdf-1', 'threadlab-body-sdf-2'].includes(metadata.schema) ||
      metadata.samples !== expected || buffer.byteLength !== expected * 2) {
    throw Error('Invalid fitting-base collision data');
  }
  const spacing = metadata.dimensions.map((n, axis) =>
    (metadata.maximum[axis] - metadata.minimum[axis]) / (n - 1)) as BodyCollider['spacing'];
  return {
    metadata, values: new Int16Array(buffer), spacing,
    sampleError: Math.hypot(...spacing) / 2 + metadata.quantization,
  };
}

export function loadBodyCollider(base: FittingBase): Promise<BodyCollider> {
  const cached = cache.get(base);
  if (cached) return cached;
  const root = `./models/fitting-bases/threadlab-${base}-body-collider-v2`;
  const pending = (async () => {
    const [metadataResponse, dataResponse] = await Promise.all([fetch(`${root}.json`), fetch(`${root}.bin`)]);
    if (!metadataResponse.ok || !dataResponse.ok) throw Error(`Missing ${base} fitting-base collision data`);
    const metadata = await metadataResponse.json() as BodyColliderMetadata;
    if (metadata.gender !== base || metadata.schema !== 'threadlab-body-sdf-2') throw Error('Fitting-base collision profile mismatch');
    return decodeBodyCollider(metadata, await dataResponse.arrayBuffer());
  })().catch(error => {
    cache.delete(base);
    throw error;
  });
  cache.set(base, pending);
  return pending;
}

export function bodyDistanceAndGradient(collider: BodyCollider, x: number, y: number, z: number,
  out: BodySample = { distance: 0, gx: 0, gy: 0, gz: 0 }) {
  const {dimensions:d,minimum:min,maximum:max,quantization:q}=collider.metadata;
  if(x<=min[0]||x>=max[0]||y<=min[1]||y>=max[1]||z<=min[2]||z>=max[2])return null;
  const [sx,sy,sz] = collider.spacing;
  const gx=(x-min[0])/sx,gy=(y-min[1])/sy,gz=(z-min[2])/sz,ix=Math.min(d[0]-2,Math.floor(gx)),iy=Math.min(d[1]-2,Math.floor(gy)),iz=Math.min(d[2]-2,Math.floor(gz)),fx=gx-ix,fy=gy-iy,fz=gz-iz;
  const row=d[0], slab=row*d[2], i=iy*slab+iz*row+ix, values=collider.values;
  const c000=values[i],c100=values[i+1],c010=values[i+slab],c110=values[i+slab+1];
  const c001=values[i+row],c101=values[i+row+1],c011=values[i+slab+row],c111=values[i+slab+row+1];
  const x00=mix(c000,c100,fx),x10=mix(c010,c110,fx),x01=mix(c001,c101,fx),x11=mix(c011,c111,fx);
  const z0=mix(x00,x01,fz),z1=mix(x10,x11,fz);
  const dx0=mix(c100-c000,c101-c001,fz),dx1=mix(c110-c010,c111-c011,fz);
  out.distance = mix(z0,z1,fy)*q;
  out.gx = mix(dx0,dx1,fy)*q/sx;
  out.gy = (z1-z0)*q/sy;
  out.gz = mix(x01-x00,x11-x10,fy)*q/sz;
  return out;
}
