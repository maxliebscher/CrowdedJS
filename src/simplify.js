import { BufferAttribute, BufferGeometry } from 'three';

function indexOf(geometry) {
  if (geometry.index) return Uint32Array.from(geometry.index.array);
  return Uint32Array.from({ length: geometry.attributes.position.count }, (_, i) => i);
}

/**
 * Coarser copy of a crowd geometry by vertex clustering. Every vertex of a cell
 * shares one position and one set of bone weights, so no cracks open between
 * parts while the figure moves. Meant for figures that are small on screen.
 */
export function clusterGeometry(geometry, cell) {
  const { position, normal, uv, crowdIndex, crowdWeight } = geometry.attributes;
  const source = indexOf(geometry);
  const cellOf = new Int32Array(position.count).fill(-1);
  const cells = new Map();
  const anchors = [];
  for (const i of source) {
    if (cellOf[i] >= 0) continue;
    // The strongest bone is part of the key: an arm never melts into the body.
    let bone = 0;
    for (let k = 1; k < 4; k++) if (crowdWeight.getComponent(i, k) > crowdWeight.getComponent(i, bone)) bone = k;
    const key = `${Math.floor(position.getX(i) / cell)},${Math.floor(position.getY(i) / cell)},${Math.floor(position.getZ(i) / cell)},${crowdIndex.getComponent(i, bone)}`;
    let id = cells.get(key);
    if (id === undefined) {
      id = anchors.length;
      cells.set(key, id);
      anchors.push({ x: 0, y: 0, z: 0, n: 0, members: [] });
    }
    const a = anchors[id];
    a.x += position.getX(i); a.y += position.getY(i); a.z += position.getZ(i); a.n++;
    a.members.push(i);
    cellOf[i] = id;
  }
  // Keep a real vertex near the mean: averaging positions would shrink the body.
  for (const a of anchors) {
    let best = Infinity;
    for (const i of a.members) {
      const d = (position.getX(i) - a.x / a.n) ** 2 + (position.getY(i) - a.y / a.n) ** 2 + (position.getZ(i) - a.z / a.n) ** 2;
      if (d < best) { best = d; a.vertex = i; }
    }
  }
  // Colour seams and hard edges keep separate vertices at the shared position.
  const remap = new Int32Array(position.count).fill(-1);
  const keys = new Map();
  const out = [];
  const index = [];
  const vertexFor = (i) => {
    if (remap[i] >= 0) return remap[i];
    let key = `${cellOf[i]}`;
    if (normal) key += `,${Math.round(normal.getX(i))},${Math.round(normal.getY(i))},${Math.round(normal.getZ(i))}`;
    if (uv) key += `,${Math.round(uv.getX(i) * 12)},${Math.round(uv.getY(i) * 12)}`;
    let v = keys.get(key);
    if (v === undefined) {
      v = out.length;
      keys.set(key, v);
      out.push(i);
    }
    return (remap[i] = v);
  };
  const seen = new Set();
  for (let t = 0; t < source.length; t += 3) {
    const c = [cellOf[source[t]], cellOf[source[t + 1]], cellOf[source[t + 2]]];
    if (c[0] === c[1] || c[1] === c[2] || c[0] === c[2]) continue;
    const r = c[0] < c[1] && c[0] < c[2] ? 0 : c[1] < c[2] ? 1 : 2;
    const key = `${c[r]},${c[(r + 1) % 3]},${c[(r + 2) % 3]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    index.push(vertexFor(source[t]), vertexFor(source[t + 1]), vertexFor(source[t + 2]));
  }
  return collect(geometry, out, index, (i) => anchors[cellOf[i]].vertex);
}

/** Copies the used vertices. `shared(i)` names the vertex that owns position and weights. */
function collect(geometry, vertices, index, shared = (i) => i) {
  const result = new BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    const size = attribute.itemSize;
    const Type = name === 'crowdIndex' ? Uint16Array : Float32Array;
    const array = new Type(vertices.length * size);
    const common = name === 'position' || name === 'crowdIndex' || name === 'crowdWeight' || name === 'crowdJoints';
    vertices.forEach((v, i) => {
      const from = common ? shared(v) : v;
      for (let k = 0; k < size; k++) array[i * size + k] = attribute.getComponent(from, k);
    });
    result.setAttribute(name, new BufferAttribute(array, size));
  }
  result.setIndex(new BufferAttribute(vertices.length > 65535 ? new Uint32Array(index) : new Uint16Array(index), 1));
  return result;
}

/**
 * Coarser copy through meshoptimizer, which keeps the silhouette much better.
 * Pass `MeshoptSimplifier` from `three/addons/libs/meshopt_simplifier.module.js`
 * after awaiting its `ready` promise.
 */
export function meshoptGeometry(geometry, simplifier, ratio, error) {
  const { position } = geometry.attributes;
  const points = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) points.set([position.getX(i), position.getY(i), position.getZ(i)], i * 3);
  const source = indexOf(geometry);
  const target = Math.max(3, Math.floor((source.length * ratio) / 3) * 3);
  const [index] = simplifier.simplify(source, points, 3, target, error, []);
  const remap = new Map();
  const local = Array.from(index, (i) => {
    if (!remap.has(i)) remap.set(i, remap.size);
    return remap.get(i);
  });
  return collect(geometry, [...remap.keys()], local);
}
