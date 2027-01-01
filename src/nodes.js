// Drawing with WebGPURenderer, on WebGPU as well as on its WebGL 2 fallback. Written once in TSL.
import * as THREE from 'three/webgpu';
import {
  Fn, If, attribute, cos, cross, dot, float, int, ivec2, mat3, materialColor, mix, normalLocal, normalize, positionGeometry, sin, tangentLocal, texture, textureLoad, transpose, uv, varying, vec3, vec4,
} from 'three/tsl';
import { TEXELS } from './body/index.js';

const KINDS = { MeshStandardMaterial: 'MeshStandardNodeMaterial', MeshPhysicalMaterial: 'MeshPhysicalNodeMaterial', MeshLambertMaterial: 'MeshLambertNodeMaterial', MeshPhongMaterial: 'MeshPhongNodeMaterial', MeshToonMaterial: 'MeshToonNodeMaterial', MeshBasicMaterial: 'MeshBasicNodeMaterial' };
const OWN = new Set(['uuid', 'id', 'type', 'version', 'userData', '_listeners']);

/** A node material that looks like the given one. */
function convert(source) {
  if (source.isNodeMaterial) return source.clone();
  const Kind = THREE[KINDS[source.type]];
  if (!Kind) throw new Error(`crowd: no node material for ${source.type}; use a built-in mesh material or a node material`);
  const material = new Kind();
  for (const [key, value] of Object.entries(source)) {
    if (OWN.has(key) || value === undefined || typeof value === 'function') continue;
    if (value && material[key]?.copy && !value.isTexture) material[key].copy(value);
    else material[key] = value;
  }
  // Accessors on the prototype, not listed above.
  material.alphaTest = source.alphaTest;
  material.userData = source.userData;
  return material;
}

const at = (map, i) => {
  const { width } = map.image;
  return textureLoad(map, ivec2(i.mod(width), i.div(width)));
};

/** The pose of one vertex as three rows of a matrix. */
function pose(model, turns) {
  const index = attribute('crowdIndex', 'uvec4');
  const weight = attribute('crowdWeight', 'vec4');
  const a = attribute('crowdA', 'vec4');
  const b = attribute('crowdB', 'vec4');
  const rows = [0, 1, 2].map(() => vec4(0).toVar());
  const add = (frame, share) => {
    for (const k of ['x', 'y', 'z', 'w']) {
      const w = weight[k].mul(share).toVar();
      If(w.greaterThan(0), () => {
        const i = int(frame).mul(model.stride).add(int(index[k]).mul(3)).toVar();
        rows.forEach((row, n) => row.addAssign(at(model.texture, i.add(n)).mul(w)));
      });
    }
  };
  const row = int(b.w).sub(1).toVar();
  const whole = float(1).toVar();
  const turn = (n) => at(turns, row.mul(TEXELS).add(n));
  if (turns) {
    If(row.greaterThanEqual(0), () => {
      const extra = turn(0).toVar();
      whole.assign(extra.w.oneMinus());
      add(extra.x, extra.w.mul(extra.z.oneMinus()));
      add(extra.y, extra.w.mul(extra.z));
    });
  }
  const second = whole.mul(a.w).toVar();
  const first = whole.sub(second).toVar();
  add(a.x, first.mul(a.z.oneMinus()));
  add(a.y, first.mul(a.z));
  If(second.greaterThan(0), () => {
    add(b.x, second.mul(b.z.oneMinus()));
    add(b.y, second.mul(b.z));
  });
  return { rows, row, turn };
}

/** Turns a direction by a share of a quaternion. */
const spin = (q, share, v) => {
  const r = normalize(mix(vec4(0, 0, 0, 1), q, share)).toVar();
  const t = cross(r.xyz, v).mul(2).toVar();
  return v.add(t.mul(r.w)).add(cross(r.xyz, t));
};

/**
 * For the `materials` option of `createCrowd`, when a `WebGPURenderer` draws.
 *
 * `position(p)` may move the finished vertex, `p` being its place in the space
 * of the crowd; `material(source)` may supply a node material of your own.
 */
export function nodeMaterials({ position = null, material: make = convert } = {}) {
  return {
    packed: true,
    create(source, model, tint, turns) {
      const material = make(source);
      const mask = tint?.isTexture ? tint : null;
      if (mask && !source.map) throw new Error('crowd: a tint mask needs a material with a colour map');
      material.positionNode = Fn(() => {
        const { rows, row, turn } = pose(model, turns);
        const p = vec4(positionGeometry, 1);
        const point = vec3(...rows.map((r) => dot(r, p))).toVar();
        const linear = transpose(mat3(...rows.map((r) => r.xyz)));
        const normal = linear.mul(normalLocal).toVar();
        if (turns) {
          If(row.greaterThanEqual(0), () => {
            const joints = attribute('crowdJoints', 'vec4');
            for (const [share, n] of [['w', 7], ['z', 5], ['y', 3], ['x', 1]]) {
              If(joints[share].greaterThan(0), () => {
                const q = turn(n).toVar();
                const pivot = turn(n + 1).xyz.toVar();
                point.assign(spin(q, joints[share], point.sub(pivot)).add(pivot));
                normal.assign(spin(q, joints[share], normal));
              });
            }
          });
        }
        // Size and direction of the figure: sine and cosine, height and width.
        const c = attribute('crowdTurn', 'vec4');
        const place = attribute('crowdPlace', 'vec4');
        const wide = vec3(c.w, c.z, c.w);
        // Leaning to the side, then the nose up or down, then the direction.
        const sp = sin(place.w).toVar();
        const cp = cos(place.w).toVar();
        const lean = attribute('crowdTint', 'vec4').w;
        const sb = sin(lean).toVar();
        const cb = cos(lean).toVar();
        const turned = (v) => {
          const x = v.x.mul(cb).add(v.y.mul(sb)).toVar();
          const up = v.y.mul(cb).sub(v.x.mul(sb)).toVar();
          const z = v.z.mul(cp).sub(up.mul(sp)).toVar();
          return vec3(x.mul(c.y).add(z.mul(c.x)), up.mul(cp).add(v.z.mul(sp)), z.mul(c.y).sub(x.mul(c.x)));
        };
        normalLocal.assign(normalize(turned(normal.div(wide))));
        if (material.normalMap && model.levels.every((l) => l.parts.every((m) => m.geometry.attributes.tangent))) tangentLocal.assign(normalize(turned(linear.mul(tangentLocal).mul(wide))));
        const out = turned(point.mul(wide)).add(place.xyz).toVar();
        return position ? position(out) : out;
      })();
      if (tint) {
        const strength = mask ? texture(mask, uv()).r : float(Number(tint));
        const base = vec4(material.colorNode ?? materialColor);
        material.colorNode = vec4(base.rgb.mul(mix(vec3(1), varying(attribute('crowdTint', 'vec4').rgb), strength)), base.a);
      }
      return { source, color: material, depth: undefined, distance: undefined };
    },
  };
}
