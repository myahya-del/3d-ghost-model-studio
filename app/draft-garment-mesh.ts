import { Group, LineSegments, Mesh, MeshStandardMaterial, DoubleSide, type Object3D } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { createTopstitches } from './draft-topstitch';
import { DraftCloth } from './draft-cloth';
import { loadBodyCollider } from './body-collider';
import type { DraftProject } from './pattern-engine';

export const DRAPE_STEPS = 76;

export function makeDraftSurface(cloth: DraftCloth, wireframe = false) {
  const material = new MeshStandardMaterial({
    color: cloth.draft.color, roughness: .91, side: DoubleSide, vertexColors: true, wireframe,
  });
  material.name = 'Threadlab_Garment';
  const mesh = new Mesh(cloth.joinedGeometry(), material);
  mesh.name = 'Threadlab_Continuous_Garment';
  return mesh;
}

export function makeDraftGarment(draft: DraftProject) {
  const garment = new Group();
  garment.name = `Threadlab ${draft.style}`;
  garment.userData = {threadlabFittingBase:draft.base,threadlabCut:draft.cut,threadlabGarment:true};
  return garment;
}

export function disposeDraftMeshes(root:Object3D) {
  root.traverse(object => {
    if (!(object instanceof Mesh || object instanceof LineSegments)) return;
    object.geometry.dispose();
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) material.dispose();
  });
}

export async function serializeDraftGarment(garment: Group) {
  garment.updateMatrixWorld(true);
  const binary = await new GLTFExporter().parseAsync(garment, {binary:true,onlyVisible:true});
  if (!(binary instanceof ArrayBuffer)) throw Error('GLB export failed.');
  return new Blob([binary],{type:'model/gltf-binary'});
}

export async function drapeHoodieSample(draft: DraftProject, isCurrent: () => boolean) {
  const body = await loadBodyCollider(draft.base);
  if (!isCurrent()) return;
  const cloth = new DraftCloth(draft,body);
  if (!cloth.ready) throw Error('This size could not clear the fitting body.');
  for (let step=0;step<DRAPE_STEPS;step++) {
    cloth.step();
    if (step % 8 === 7) {
      await new Promise(resolve => setTimeout(resolve,0));
      if (!isCurrent()) return;
    }
  }
  const garment = makeDraftGarment(draft);
  try {
    garment.add(makeDraftSurface(cloth),createTopstitches(cloth));
    return await serializeDraftGarment(garment);
  } finally {
    disposeDraftMeshes(garment);
  }
}
