import { Box3, BufferAttribute, Mesh, Vector3 } from 'three';

export const REPEAT_PRINT_UV_CHANNEL = 3;
const UV_ATTRIBUTE = 'uv3';

/** Projects the print on the garment as a whole, apart from the model's baked UV islands. */
export function writeRepeatPrintUV(mesh: Mesh, bounds: Box3) {
  const geometry = mesh.geometry;
  const position = geometry.getAttribute('position');
  const center = bounds.getCenter(new Vector3());
  const size = bounds.getSize(new Vector3());
  const point = new Vector3();
  const radiusX = Math.max(size.x / 2, .001);
  const radiusZ = Math.max(size.z / 2, .001);
  const circumference = Math.PI * (3 * (radiusX + radiusZ) - Math.sqrt((3 * radiusX + radiusZ) * (radiusX + 3 * radiusZ)));
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
    uv[2 * i] = Math.atan2((point.x - center.x) / radiusX, (point.z - center.z) / radiusZ) / (2 * Math.PI) + .5;
    uv[2 * i + 1] = (point.y - bounds.min.y) / circumference;
  }

  const indices = geometry.index;
  const count = indices?.count ?? position.count;
  const indexAt = (i: number) => indices?.getX(i) ?? i;
  const crossesBack = (i: number) => {
    const a = uv[2 * indexAt(i)], b = uv[2 * indexAt(i + 1)], c = uv[2 * indexAt(i + 2)];
    return Math.max(a, b, c) - Math.min(a, b, c) > .5;
  };
  const duplicate = new Map<number, number>();
  const adjusted: number[] = [];
  for (let i = 0; i + 2 < count; i += 3) {
    const wraps = crossesBack(i);
    for (let corner = i; corner < i + 3; corner++) {
      const vertex = indexAt(corner);
      if (!wraps || uv[vertex * 2] >= .5) {
        adjusted.push(vertex);
        continue;
      }
      if (!duplicate.has(vertex)) duplicate.set(vertex, position.count + duplicate.size);
      adjusted.push(duplicate.get(vertex)!);
    }
  }

  const result = geometry.clone();
  mesh.geometry = result;
  if (!duplicate.size) {
    result.setAttribute(UV_ATTRIBUTE, new BufferAttribute(uv, 2));
    return;
  }

  // Duplicate only the low-U edge vertices. Every other triangle keeps its
  // original indices, including the material groups used by outfit articles.
  const extend = (attribute: typeof position) => {
    const source = attribute.clone() as BufferAttribute;
    const ArrayType = source.array.constructor as new (length: number) => typeof source.array;
    const extended = new ArrayType((source.count + duplicate.size) * source.itemSize);
    extended.set(source.array);
    for (const [from, to] of duplicate) {
      const start = from * source.itemSize;
      extended.set(source.array.subarray(start, start + source.itemSize), to * source.itemSize);
    }
    const resultAttribute = new BufferAttribute(extended, source.itemSize, source.normalized);
    resultAttribute.name = source.name;
    resultAttribute.gpuType = source.gpuType;
    return resultAttribute;
  };
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    if (name !== UV_ATTRIBUTE) result.setAttribute(name, extend(attribute));
  }
  for (const [name, attributes] of Object.entries(geometry.morphAttributes)) {
    result.morphAttributes[name as keyof typeof result.morphAttributes] = attributes.map(extend);
  }
  const mapped = new Float32Array((position.count + duplicate.size) * 2);
  mapped.set(uv);
  for (const [from, to] of duplicate) {
    mapped[to * 2] = uv[from * 2] + 1;
    mapped[to * 2 + 1] = uv[from * 2 + 1];
  }
  result.setIndex(adjusted);
  result.setAttribute(UV_ATTRIBUTE, new BufferAttribute(mapped, 2));
}
