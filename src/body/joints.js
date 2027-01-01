import { Matrix4, Vector3 } from 'three';

// Joints that can be turned after skinning, without a clip: the upper body, the
// head and one arm. Found by their usual names, or named by the host.

const plain = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const PATTERNS = {
  head: /head$/,
  neck: /neck(twist)?\d*$/,
  spine: /(spine|chest|torso|waist)\d*$/,
  arm: /(rightarm|rightupperarm|upperarmr|rupperarm|(?<!fore|lower|upper)armr|(?<!uppe|lowe)rarm)$/,
  forearm: /(rightforearm|rightlowerarm|lowerarmr|forearmr|rforearm|rlowerarm|forer)$/,
  hand: /(righthand|handr|rhand)$/,
};

const depth = (bone) => { let n = 0; for (let o = bone; o; o = o.parent) n++; return n; };

function nameList(value) { return value === undefined || value === null ? null : Array.isArray(value) ? value : [value]; }

/** `{ head, neck, spine, arm, forearm, hand }`: slots of the first level, and a weight per slot for each joint. */
export function findJoints(slots, root, base, names = {}) {
  if (names === false) return null;
  const pick = (part) => {
    const wanted = nameList(names[part]);
    const found = slots.map((s, i) => i).filter((i) => {
      const { bone, root: own } = slots[i];
      return bone && own === root && (wanted ? wanted.includes(bone.name) : PATTERNS[part].test(plain(bone.name)));
    });
    if (wanted && !found.length) throw new Error(`crowd: no bone named ${wanted.join(', ')}`);
    const seen = new Set();
    return found.sort((a, b) => depth(slots[a].bone) - depth(slots[b].bone)).filter((i) => !seen.has(slots[i].bone.name) && seen.add(slots[i].bone.name));
  };
  const [head] = pick('head');
  if (head === undefined) return null;
  const neck = pick('neck');
  const spine = pick('spine');
  const [arm] = pick('arm');
  const [forearm] = pick('forearm');
  const [hand] = pick('hand');
  const share = [new Map(), new Map(), new Map(), new Map()];
  const label = (map, slot, value) => { if (slot !== undefined) map.set(slots[slot].bone.name, value); };
  spine.forEach((s, i) => label(share[0], s, (i + 1) / spine.length));
  neck.forEach((s, i) => label(share[1], s, (i + 1) / (neck.length + 1)));
  label(share[1], head, 1);
  label(share[2], arm, 1);
  label(share[3], forearm, 1);
  const weights = slots.map((slot) => share.map((map) => {
    for (let o = slot.bone ?? slot.mesh; o && o !== slot.root; o = o.parent) if (map.has(o.name)) return map.get(o.name);
    return 0;
  }));
  // Which way of the unposed head is forward: the model looks along +z as handed in.
  const { mesh } = slots[head];
  const rest = new Matrix4().copy(base).multiply(new Matrix4().copy(root.matrixWorld).invert()).multiply(mesh.matrixWorld);
  const front = new Vector3(0, 0, 1).transformDirection(rest.invert());
  const whole = arm !== undefined && hand !== undefined;
  return {
    head, neck: neck[0] ?? head, spine: spine[0] ?? -1, weights, front: front.toArray(),
    arm: whole ? arm : -1, forearm: whole && forearm !== undefined ? forearm : -1, hand: whole ? hand : -1,
  };
}

/** Vertex attribute with the share of each joint: upper body, head, arm, forearm. */
export function jointWeights(joints, index, weight) {
  const out = new Float32Array(index.length);
  for (let v = 0; v < index.length; v += 4) {
    for (let k = 0; k < 4; k++) {
      const w = weight[v + k];
      if (w > 0) for (let j = 0; j < 4; j++) out[v + j] += w * joints.weights[index[v + k]][j];
    }
  }
  return out;
}
