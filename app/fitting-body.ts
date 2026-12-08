import { Box3, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { FittingBase } from './pattern-engine';

export const fittingBodyHeight = (base: FittingBase) => base === 'female' ? 1.86 : 2;

export async function createFittingBody(base: FittingBase, color = '#d5d1c9', height = fittingBodyHeight(base)) {
  const { scene } = await new GLTFLoader().loadAsync(`./models/fitting-bases/threadlab-${base}-fitting-base.glb`);
  const box = new Box3().setFromObject(scene, true);
  scene.scale.multiplyScalar(height / Math.max(.001, box.max.y - box.min.y));
  box.setFromObject(scene, true);
  const center = box.getCenter(new Vector3());
  scene.position.sub(new Vector3(center.x, box.min.y, center.z));
  scene.name = base === 'male' ? 'Male fitting mannequin' : 'Female fitting mannequin';
  const material = new MeshStandardMaterial({ color, roughness: .77, metalness: 0 });
  material.name = 'Threadlab_Mannequin';
  scene.traverse(child => {
    if (!(child instanceof Mesh)) return;
    child.material = material;
    child.castShadow = true;
    child.receiveShadow = true;
  });
  return scene;
}
