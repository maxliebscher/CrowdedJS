import { BufferAttribute, Matrix4, Vector3 } from 'three';
import { findJoints, jointWeights } from './joints.js';

/**
 * What `createTurns` needs to know about a skinned figure that is drawn by a
 * shader of your own. Read once, in the pose the file comes with: standing
 * upright and looking ahead.
 *
 * `attribute` holds the shares of upper body, head, arm and forearm for every
 * vertex. `read(matrixOf, out)` returns the places of the joints in a pose:
 * `matrixOf(bone, target)` writes the matrix your shader skins with, the bone's
 * matrix in figure space times its inverse of the bind pose.
 */
export function createRig(mesh, { root = null, joints: names = {} } = {}) {
  const { skeleton, geometry } = mesh;
  if (!skeleton) throw new TypeError('crowd: createRig needs a SkinnedMesh');
  let top = root;
  if (!top) for (top = mesh; top.parent && !top.parent.isScene; top = top.parent);
  top.updateWorldMatrix(true, true);
  const slots = skeleton.bones.map((bone) => ({ bone, root: top, mesh }));
  const joints = findJoints(slots, top, new Matrix4(), names);
  if (!joints) throw new Error('crowd: no head found; name the bones in `joints`');
  const own = new Matrix4().copy(top.matrixWorld).invert();
  const m = new Matrix4();
  // Forward is where the head looks in the pose of the file, whatever way its bones and nodes are turned.
  m.multiplyMatrices(own, skeleton.bones[joints.head].matrixWorld).multiply(skeleton.boneInverses[joints.head]);
  const front = new Vector3(0, 0, 1).transformDirection(m.invert());
  const parts = {};
  for (const part of ['spine', 'neck', 'arm', 'forearm', 'hand']) {
    const bone = joints[part];
    if (bone >= 0) parts[part] = { bone, rest: new Vector3().setFromMatrixPosition(m.copy(skeleton.boneInverses[bone]).invert()) };
  }
  const make = () => ({ spine: new Vector3(), neck: new Vector3(), front: new Vector3(), shoulder: new Vector3(), elbow: new Vector3(), hand: new Vector3() });
  const put = (part, matrixOf, out) => {
    if (!part) return null;
    matrixOf(part.bone, m);
    return (out ?? new Vector3()).copy(part.rest).applyMatrix4(m);
  };
  return {
    joints,
    attribute: new BufferAttribute(jointWeights(joints, geometry.attributes.skinIndex.array, weightsOf(geometry.attributes.skinWeight)), 4),
    read(matrixOf, out = make()) {
      out.spine = put(parts.spine, matrixOf, out.spine);
      out.neck = put(parts.neck, matrixOf, out.neck);
      out.shoulder = parts.arm ? put(parts.arm, matrixOf, out.shoulder) : null;
      out.elbow = parts.arm ? put(parts.forearm, matrixOf, out.elbow) : null;
      out.hand = parts.arm ? put(parts.hand, matrixOf, out.hand) : null;
      matrixOf(joints.head, m);
      out.front.copy(front).transformDirection(m);
      return out;
    },
  };
}

/** Files may store weights as whole numbers; `getX` turns them into shares. */
function weightsOf(attribute) {
  const out = new Float32Array(attribute.count * 4);
  for (let i = 0; i < attribute.count; i++) for (let k = 0; k < 4; k++) out[i * 4 + k] = attribute.getComponent(i, k);
  return out;
}
