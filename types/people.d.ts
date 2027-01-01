// crowdedjs/people: dressed people made in code.
import type { AnimationClip, Color, ColorRepresentation, Material, MeshStandardMaterial, Skeleton, SkinnedMesh, Texture } from 'three';
import type { BakedModel, BakeOptions, LevelOptions } from './index.js';

export type CostumeName = 'gentleman' | 'labourer' | 'sailor' | 'soldier' | 'carrier' | 'townswoman' | 'maid' | 'boy' | 'girl'
  | 'medieval-townsman' | 'medieval-merchant' | 'medieval-labourer' | 'medieval-woman' | 'medieval-guard' | 'medieval-child'
  | 'baroque-cavalier' | 'baroque-townsman' | 'baroque-labourer' | 'baroque-woman' | 'baroque-pikeman'
  | 'modern-man' | 'modern-woman' | 'modern-child';
export type PersonClip = 'idle' | 'talk' | 'walk' | 'carry' | 'stand-look' | 'sit' | 'haul' | 'sow' | 'ride' | 'wash' | 'work' | 'row' | 'pole';

/** A colour, or a colour with the pattern it is woven in. */
export type Dye = ColorRepresentation | { color: ColorRepresentation; region?: 'plain' | 'stripe' | 'wicker' | 'hair' };
/** Name of a garment and its settings. `if` names an option that must be set, or `{ option: value }`. */
export type Piece = [garment: string, settings?: { if?: string | Record<string, unknown>; [setting: string]: unknown }];

export interface Costume {
  body: 'man' | 'woman' | 'child';
  /** Garments from the inside out. */
  pieces: Piece[];
  /** Colours by name; one of a list is chosen by the seed. */
  colors: Record<string, Dye | Dye[]>;
  /** Names of the colours that a tint may change. */
  tint?: string[];
  /** Defaults for `options`. */
  options?: Record<string, unknown>;
  /** List in `DYES` that suits the tinted garment. */
  dyes?: string;
  /** Costume that supplies whatever is missing here. */
  extends?: string;
}

export interface PersonOptions {
  /** Default `'labourer'`. */
  costume?: CostumeName | Costume | (Partial<Costume> & { extends: string });
  /** Decides face, build and colours. */
  seed?: number;
  /** Metres, without the hat. */
  height?: number;
  /** 1 is average, 0.9 slim, 1.2 stout. */
  build?: number;
  skin?: ColorRepresentation;
  hair?: ColorRepresentation;
  colors?: Record<string, Dye | Dye[]>;
  /** Leaves the garments that take a tint white. */
  undyed?: boolean;
  /** Switches of the costume, such as `{ musket: true }`. */
  options?: Record<string, unknown>;
  clips?: PersonClip[];
  /** Number of simpler versions, 0 to 3. */
  levels?: number;
  /** Replaces the garments of the costume. */
  pieces?: Piece[];
}

export interface Person {
  /** The skinned mesh itself with its bones below it. */
  scene: SkinnedMesh;
  animations: AnimationClip[];
  /** Simpler versions on the same skeleton, for `bakeModel`. */
  lodRoots: SkinnedMesh[];
  lods: LevelOptions[];
  material: MeshStandardMaterial;
  skeleton: Skeleton;
  height: number;
  /** Per level, finest first. */
  triangles: number[];
  dyes: string[] | null;
  dispose(): void;
}

export function createPerson(options?: PersonOptions): Person;
/** `createPerson` and `bakeModel` in one step. */
export function bakePerson(options?: PersonOptions, bake?: BakeOptions): BakedModel & { person: Person };
/** For the `tint` option of `createCrowd`. */
export function clothTint(material: Material): Texture | number;
/** For the `tints` option of `vary`. */
export function dyesFor(models: Record<string, BakedModel & { person?: Person }>): Record<string, Color[]>;

export const COSTUMES: Record<CostumeName, Costume>;
export const DYES: Record<string, string[]>;
/** Names of the costumes by time. */
export const ERAS: Record<'1400' | '1640' | '1780' | 'today', CostumeName[]>;
/** The clips everybody gets; `sit`, `haul`, `sow`, `ride`, `wash` and `work` are made when asked for: `clips: ['sit']`. */
export const CLIPS: PersonClip[];
/** Height of the seat for `sit` in metres, for a person of 1.72 m. */
export const SEAT: number;
/** Height of the saddle for `ride` in metres; move the figure up or down with the horse. */
export const SADDLE: number;
/** Where the clip `haul` holds a pair of shafts, in metres from the walker. */
export const SHAFTS: { height: number; behind: number; apart: number };
/** Place of the oars for the clip `row`, metres above the floor of the boat. */
export const ROWING: { seat: number; thole: [number, number, number]; inboard: number; stroke: number };
/** Angles of the oars at a second of the clip `row`. */
export function oarAt(seconds: number, out?: { sweep?: number; dip?: number; pull?: number }): { sweep: number; dip: number; pull: number };
/** Place and measure of the pole for the clip `pole`, metres above the deck. */
export const POLING: { side: number; travel: number; grip: number; stroke: number; push: number };
/** Middle of the grip, tilt and push of the pole at a second of the clip `pole`, and the way the boat has come. */
export function poleAt(seconds: number, out?: { y?: number; z?: number; tilt?: number; push?: number; way?: number }): { y: number; z: number; tilt: number; push: number; way: number };
export const GARMENTS: string[];
