import { Mesh, Vector3 } from 'three';

export const ARTICLE_NAMES = {
  hoodie: 'Hoodie',
  jacket: 'Jacket',
  top: 'Top',
  pants: 'Pants',
  shorts: 'Shorts',
  skirt: 'Skirt',
} as const;

export type Article = keyof typeof ARTICLE_NAMES;

const sportTops = new Set(['Object_2', 'Object_3', 'Object_4', 'Object_5', 'Object_6', 'Object_7', 'Object_8']);

export function namedArticle(model: string, meshName: string, materialName: string): Article | undefined {
  if (model === 'sports-set') return sportTops.has(meshName) ? 'top' : 'shorts';
  if (model !== 'jacket-set' && model !== 'custom') return undefined;
  const names = `${meshName} ${materialName}`;
  if (/hoodie/i.test(names)) return 'hoodie';
  if (/jacket|coat|outerwear/i.test(names)) return 'jacket';
  if (/pants|trousers|jeans|joggers/i.test(names)) return 'pants';
  if (/shorts/i.test(names)) return 'shorts';
  if (/skirt/i.test(names)) return 'skirt';
  if (/shirt|tee|\btop\b|blouse/i.test(names)) return 'top';
  return undefined;
}

const splitRules = {
  'streetwear-set': { upper: 'hoodie', cutoff: .514, fused: true },
  'crop-top-set': { upper: 'top', cutoff: .745, fused: true },
  'zip-and-pants': { upper: 'hoodie', cutoff: .55, fused: false },
  stitchedMannequin: { upper: 'hoodie', cutoff: .51, fused: false },
} as const;

// Some source files pack both pieces in one fabric primitive. Keep their
// existing vertices and UVs, and give each article its own index range.
export function splitArticleGeometry(model: string, mesh: Mesh, low: number, height: number): [Article, Article] | undefined {
  const rule = splitRules[model as keyof typeof splitRules];
  if (!rule || height <= 0 || Array.isArray(mesh.material)) return undefined;
  const geometry = mesh.geometry;
  const position = geometry.getAttribute('position');
  if (!position?.count) return undefined;
  const oldIndex = geometry.index;
  const vertexAt = (i: number) => oldIndex?.getX(i) ?? i;
  const indexCount = oldIndex?.count ?? position.count;
  const point = new Vector3();
  const levels = new Float32Array(position.count);
  const roots = new Int32Array(position.count);
  const coincident = new Map<string, number>();
  const precision = 40000 / height;
  const find = (index: number) => {
    while (roots[index] !== index) {
      roots[index] = roots[roots[index]];
      index = roots[index];
    }
    return index;
  };
  const join = (left: number, right: number) => {
    roots[find(right)] = find(left);
  };
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
    levels[i] = (point.y - low) / height;
    roots[i] = i;
    if (rule.fused) continue;
    const key = [point.x, point.y, point.z].map(v => Math.round(v * precision)).join(',');
    const existing = coincident.get(key);
    if (existing === undefined) coincident.set(key, i);
    else join(existing, i);
  }
  const sums = new Float64Array(position.count);
  const counts = new Uint32Array(position.count);
  if (!rule.fused) {
    for (let i = 0; i + 2 < indexCount; i += 3) {
      join(vertexAt(i), vertexAt(i + 1));
      join(vertexAt(i), vertexAt(i + 2));
    }
    for (let i = 0; i < position.count; i++) {
      const root = find(i);
      sums[root] += levels[i];
      counts[root]++;
    }
  }
  const top: number[] = [], bottom: number[] = [];
  for (let i = 0; i + 2 < indexCount; i += 3) {
    const a = vertexAt(i), b = vertexAt(i + 1), c = vertexAt(i + 2);
    const root = rule.fused ? a : find(a);
    const level = rule.fused ? (levels[a] + levels[b] + levels[c]) / 3 : sums[root] / counts[root];
    (level >= rule.cutoff ? top : bottom).push(a, b, c);
  }
  if (!top.length || !bottom.length) return undefined;
  mesh.geometry = geometry.clone();
  mesh.geometry.setIndex(top.concat(bottom));
  mesh.geometry.clearGroups();
  mesh.geometry.addGroup(0, top.length, 0);
  mesh.geometry.addGroup(top.length, bottom.length, 1);
  return [rule.upper, 'pants'];
}
