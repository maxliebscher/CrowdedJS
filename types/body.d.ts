// crowdedjs/body: turning head, upper body and arm after skinning.
import type { BufferAttribute, DataTexture, Matrix4, Object3D, SkinnedMesh, Vector3 } from 'three';
import type { Answer } from './behaviour.js';
export { jointAngles, type JointAngles } from './behaviour.js';

/** Places of the pose as it is drawn now, in figure space. Null for what the figure has not. */
export interface Rig {
  spine: Vector3 | null;
  neck: Vector3 | null;
  /** Where the head looks, unit length. */
  front: Vector3;
  shoulder: Vector3 | null;
  elbow: Vector3 | null;
  hand: Vector3 | null;
}

/** Joints of a figure that a shader of your own draws, found in the pose the file comes with. */
export interface FigureRig {
  /** Shares of upper body, head, arm and forearm per vertex, for `crowdTurnJoints`. */
  readonly attribute: BufferAttribute;
  /** `matrixOf` writes the matrix your shader skins with. Reuse `out`. */
  read(matrixOf: (bone: number, target: Matrix4) => void, out?: Rig): Rig;
}
export function createRig(mesh: SkinnedMesh, options?: {
  /** The figure's own space. Default: the topmost object below the scene. */
  root?: Object3D | null;
  /** Bone names, if yours are unusual. */
  joints?: Partial<Record<'head' | 'neck' | 'spine' | 'arm' | 'forearm' | 'hand', string | string[]>>;
}): FigureRig;

export interface Turns {
  readonly texture: DataTexture;
  readonly rows: number;
  begin(): void;
  /** The row plus one, or 0 if there is nothing to turn. */
  write(answer: Answer, rig: Rig | null, keep?: boolean): number;
  note(row: number, a: number, b: number, c: number, d: number): void;
  finish(): void;
  dispose(): void;
}
export function createTurns(count: number): Turns;
export const TURNS_GLSL: string;
export const TEXELS: 9;
