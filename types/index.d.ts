import type {
  AnimationClip, Box3, BufferGeometry, Camera, ColorRepresentation, DataTexture, Group, Light, Material, Mesh, Object3D, Sphere, Texture, Vector3,
} from 'three';

import type { Behaviour, BehaviourOptions, Character, Events } from './behaviour.js';

export type Range = [min: number, max: number];
export type HeightFunction = (x: number, z: number) => number;

// ---------------------------------------------------------------- models

export interface ClipOptions {
  /** Name in the file or the clip itself. Default: the key. */
  clip?: string | AnimationClip;
  /** Default true. A clip that does not loop holds its last pose. */
  loop?: boolean;
  /** `'strip'` takes the travel out of a clip with root motion and stores it as `speed`. */
  rootMotion?: 'keep' | 'strip';
  /** Ground speed in model units per second. Measured from the feet when missing. */
  speed?: number;
}

export interface LevelOptions {
  /** Used when the figure is lower than this share of the picture height. */
  below: number;
  /** Cell size of the built-in simplification, as a share of the figure's height. */
  cell?: number;
  /** Share of triangles to keep, with `simplifier`. */
  ratio?: number;
  /** Largest error, as a share of the mesh size, with `simplifier`. */
  error?: number;
}

export interface BakeOptions {
  /** `{ walk: 'Walk_Loop', fall: { clip: 'Death', loop: false } }`. Default: all clips. */
  clips?: Record<string, string | AnimationClip | ClipOptions>;
  /** Poses per second, default 30. The shader blends between them. */
  fps?: number;
  /** Distance levels; `false` for none. */
  lods?: LevelOptions[] | false;
  /** Simpler versions of the same character with the same bone names, finest first. */
  lodRoots?: Object3D[];
  /** `MeshoptSimplifier` from three/addons, after its `ready` promise. */
  simplifier?: object | null;
  /** Turns the model about the vertical axis so that it looks along +z. */
  turn?: number;
  /** Height of the figure, used for distance levels. Default: from the first clip. */
  height?: number;
  /** Bone names for reactions where the usual names are not found; `false` for none. */
  joints?: false | {
    head?: string; neck?: string | string[]; spine?: string | string[];
    /** Upper arm, forearm and hand of the arm that points and waves. */
    arm?: string; forearm?: string; hand?: string;
  };
}

export interface BakedClip {
  name: string;
  loop: boolean;
  duration: number;
  steps: number;
  first: number;
  frames: number;
  speed: number;
  direction: number;
  box: Box3;
}

export interface ModelPart { level: number; mesh: Mesh; geometry: BufferGeometry; material: Material }

export interface BakedModel {
  readonly clips: Map<string, BakedClip>;
  readonly texture: DataTexture;
  readonly bones: number;
  readonly frames: number;
  readonly levels: { below: number; triangles: number; parts: ModelPart[] }[];
  readonly box: Box3;
  readonly sphere: Sphere;
  readonly height: number;
  readonly fps: number;
  /** Null when no head was found: such figures move, but do not turn their heads. */
  readonly joints: { head: number; neck: number; spine: number; arm: number; forearm: number; hand: number } | null;
  /** Size of the pose texture. */
  readonly bytes: number;
  clip(name: string): BakedClip;
  dispose(): void;
}

export function bakeModel(root: Object3D, animations: AnimationClip[], options?: BakeOptions): BakedModel;
export function measureStride(model: BakedModel, clip: string): { speed: number; direction: number };
export function frameAt(clip: BakedClip, time: number, out?: { a: number; b: number; mix: number }): { a: number; b: number; mix: number };
export function poseVertex(
  model: BakedModel, part: ModelPart, vertex: number,
  pose: { clip: string; time: number; clipB?: string; timeB?: number; mix?: number }, target?: Vector3,
): Vector3;

// ---------------------------------------------------------------- motions

/** State of one figure at one moment. `mix` is the weight of `clipB`. */
export interface Pose {
  x: number; y: number; z: number; heading: number;
  /** Nose up, in radians. 0 before every sample. */
  pitch: number;
  /** Leaning to the left, as in a turn with a rising heading. 0 before every sample. */
  bank: number;
  clip: string; time: number; clipB: string; timeB: number; mix: number;
  visible: boolean;
  /** 0 to 1: how far automatic reactions show. 1 before every sample. */
  react: number;
}

export interface Motion {
  /** Names to check when the crowd is made. */
  clips?: string[];
  /** `false` if it leaves the figure where it stands. Only such figures step aside. */
  moves?: boolean;
  /** Must depend on its arguments only. */
  sample(time: number, out: Pose, figure: Figure, model: BakedModel): void;
}

export function hold(clip: string): Motion;
export function sequence(steps: { at: number; clip: string; fade?: number; react?: boolean | number }[], options?: { delay?: number; react?: boolean | number }): Motion;
/** Standing in groups and talking, strolling, looking, waiting, children running about; see `daily` in the reactions. */
export function daily(): Motion;
export function shuffle(clips: string[] | Record<string, number>, options?: { every?: Range; fade?: number; seed?: number }): Motion;
export function pace(steps: { at: number; speed: number; ease?: number }[]): (time: number) => number;
export function follow(lane: Lane, options?: {
  clip?: string;
  idle?: string | null;
  /** Place on the path at distance zero. */
  start?: number;
  /** Metres per second of the group. Default: the speed of the clip. */
  speed?: number | null;
  /** Distance covered at a time; replaces `speed`. */
  travel?: ((time: number) => number) | null;
  /** Metres by which a figure falls back and catches up. */
  sway?: number;
  /** At the end of an open path: straight on, halt, or start again. */
  end?: 'walk' | 'stop' | 'wrap';
  seed?: number;
}): Motion;

// ---------------------------------------------------------------- places

export interface Place { x: number; y: number; z: number; heading: number }
export interface Spot extends Place {
  role: 'rank' | 'circle' | 'stray' | 'seller' | 'customer' | 'talker' | 'loose' | 'column' | 'walker';
  row?: number;
  file?: number;
  group?: number;
}
export interface LaneSpot extends Spot { lane: Lane; start: number; offset: number }
export interface Layout<S extends Spot = Spot> { spots: S[]; places: Place[] }

export interface Occupancy { free(x: number, z: number, gap?: number): boolean; add(x: number, z: number): void }
export function createOccupancy(distance?: number): Occupancy;

export interface GroundOptions {
  height?: HeightFunction;
  /** False where nobody may stand. */
  accept?: ((x: number, z: number) => boolean) | null;
  /** Steepest ground to stand on, as rise over run. Default 0.7. */
  maxSlope?: number;
  minDistance?: number;
  /** Share one between formations that touch. */
  occupancy?: Occupancy;
  center?: [x: number, z: number];
  seed?: number;
}

export function block(options: GroundOptions & {
  heading?: number; rows?: number; files?: number; spacing?: [file: number, row: number];
  jitter?: number; bend?: number; gaps?: number; ragged?: number; turn?: number;
}): Layout;
export function camp(options: GroundOptions & { radius?: number; groups?: number; perGroup?: Range; ring?: Range; gap?: number; strays?: number }): Layout;
export function market(options: GroundOptions & {
  heading?: number; aisles?: number; length?: number; aisleWidth?: number; stall?: number; vacant?: number; customers?: Range; talkers?: number;
}): Layout & { aisles: [x: number, z: number][][] };
export function scatter(options: GroundOptions & {
  radius?: number; count?: number; clumping?: number; heading?: number | ((x: number, z: number) => number) | null;
}): Layout;

export interface Path { closed: boolean; height: HeightFunction; length: number; count: number; x: Float64Array; z: Float64Array }
export interface Lane {
  path: Path;
  length: number;
  walkedLength: number;
  sample<T extends object>(distance: number, out?: T): T & Place & { walked: number };
}
export function createPath(points: [x: number, z: number][], options?: { closed?: boolean; height?: HeightFunction; step?: number }): Path;
export function createLane(path: Path, options?: { offset?: number; wander?: number; seed?: number; id?: number }): Lane;
export function column(options: {
  path: Path; ranks?: number; files?: number; spacing?: [file: number, rank: number];
  jitter?: number; bend?: number; wander?: number; gaps?: number; front?: number | null; seed?: number;
}): Layout<LaneSpot>;
export function stream(options: { path: Path; count?: number; width?: number; gap?: number; wander?: number; seed?: number }): Layout<LaneSpot>;

// ---------------------------------------------------------------- crowd

export interface FigureOptions {
  /** Default: the first model. */
  model?: string;
  position?: Vector3 | [x: number, y: number, z: number];
  /** Turn about the vertical axis; 0 looks along +z. */
  heading?: number;
  scale?: number;
  /** Width in relation to the height. */
  girth?: number;
  tint?: ColorRepresentation;
  clip?: string;
  motion?: Motion;
  /** 0 to 1, default seeded. */
  phase?: number;
  /** Speed of the clips, default seeded around 1. Walks follow the ground instead. */
  tempo?: number;
  /** 0 to 1: how readily this figure reacts to events; 0 is set by hand. Default 1. */
  react?: number | ((time: number) => number);
  /** 0 to 1 each, default seeded. */
  character?: Partial<Character>;
  age?: number;
  /** Default: the role of its spot. */
  role?: string;
  /** Those with the same group react together. */
  group?: string | number | null;
  /** Hands free for gestures, default true. */
  hands?: boolean;
  posture?: string;
  /** Name in `reactions.profiles`. */
  profile?: string;
  seed?: number | string;
}

export interface Figure {
  readonly id: number;
  motion: Motion;
  x: number; y: number; z: number; heading: number;
  scale: number; girth: number; tempo: number; phase: number;
  r: number; g: number; b: number;
  react: number | ((time: number) => number);
  character: Character;
  visible: boolean;
}

export function vary<S extends Spot>(spots: S[], options: {
  models: string | string[] | Record<string, number>;
  scale?: Range;
  girth?: Range;
  tempo?: Range;
  tints?: ColorRepresentation[] | Record<string, ColorRepresentation[]> | null;
  motion?: ((spot: S, random: Random, index: number) => Motion) | null;
  seed?: number;
}): (FigureOptions & { spot: S })[];

export interface CrowdStats { figures: number; visible: number; shadowOnly: number; triangles: number; shadowTriangles: number; levels: number[]; reacting: number; turned: number }

export interface CrowdModule {
  readonly id: string;
  readonly version: string;
  readonly crowd: Crowd;
  readonly ready: Promise<void>;
  init(ctx: { engine?: { scene?: Object3D; camera?: Camera } | null; signals?: { time?: number } }): void;
  prepareView(view?: { sceneTime?: number; camera?: Camera | null; lights?: Light[] | null }): void;
  dispose(): void;
}
export function createCrowdModule(options: {
  crowd: Crowd; id?: string; scene?: Object3D; lights?: Light[] | null; disposeCrowd?: boolean;
}): CrowdModule;

export interface Crowd {
  readonly object: Group;
  readonly figures: Figure[];
  readonly stats: CrowdStats;
  readonly ready: Promise<void>;
  readonly time: number;
  /** Null without the option `reactions`. */
  readonly events: Events | null;
  readonly behaviour: Behaviour | null;
  readonly materials: { source: Material; color: Material; depth?: Material; distance?: Material }[];
  /** Above 1 finer meshes last longer; can be changed at any time. */
  detail: number;
  setTime(seconds: number, camera?: Camera | null, lights?: Light[] | null): Crowd;
  dispose(): void;
}

export function createCrowd(options: {
  models: Record<string, BakedModel> | Map<string, BakedModel>;
  figures: FigureOptions[];
  seed?: number;
  detail?: number;
  /** Figures lower than this share of the picture height are left out. */
  minSize?: number;
  /** How far, in metres, the ground may lie below a figure where its shadow falls. */
  relief?: number;
  /** How much of the figure's tint a material takes: 0 to 1, or a mask texture (red). */
  tint?: (material: Material, mesh: Mesh, model: string) => number | Texture;
  reactions?: boolean | ReactionOptions | null;
  /** For `WebGPURenderer`: `nodeMaterials()` from `crowdedjs/nodes`. */
  materials?: CrowdMaterials;
}): Crowd;

/** Makes the materials of a crowd, see `crowdedjs/nodes`. */
export interface CrowdMaterials {
  /** All values of a figure in one buffer. */
  packed?: boolean;
  create(source: Material, model: BakedModel, tint: number | Texture, turns?: Texture): { source: Material; color: Material; depth?: Material; distance?: Material };
}

// ---------------------------------------------------------------- reactions

export * from './behaviour.js';
export { createTurns, TURNS_GLSL, type Rig, type Turns } from './body.js';

export interface ReactionOptions extends Omit<BehaviourOptions, 'settled'> {
  /** Clip for turning on the spot and stepping aside. Default `'walk'`. */
  walk?: string;
  /** Clip for walkers who halt, if their own motion has none. Default `'idle'`. */
  idle?: string;
  /** Ground height, so that people who step aside stay on it. */
  height?: HeightFunction | null;
}

// ---------------------------------------------------------------- random

export interface Random { (): number; range(min: number, max: number): number; signed(): number; bell(): number; int(count: number): number }
export function createRandom(seed: number, stream?: number): Random;
export function hash(seed: number, a?: number, b?: number, c?: number): number;
export function noise2(seed: number, x: number, y: number): number;
