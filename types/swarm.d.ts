// crowdedjs/swarm: flocks, shoals, insects and people who keep clear of each other. No three.js needed.
import type { ColorRepresentation, Vector3 } from 'three';
import type { FigureOptions, Motion } from './index.js';

export type Point = [x: number, y: number, z: number] | Vector3 | { x: number; y: number; z: number };

/** How a kind of animal moves, in metres, seconds and radians. */
export interface Species {
  medium: 'air' | 'water' | 'ground';
  /** How many of the nearest count, 1 to 16. By default 7, for insects 6. */
  neighbours: number;
  /** Metres beyond which nobody is noticed. */
  sight: number;
  /** Distance they like to keep. */
  spacing: number;
  /** Distance between two centres that is never undercut, except by those on perches, landing or taking off: see `perchGap`. */
  gap: number;
  /** Distance of the centre from walls and ground, less only on a perch and on the way to and from it. */
  body: number;
  /** Smallest distance between perches in use. Of two closer ones only one is taken. */
  perchGap: number;
  cruise: number;
  /** Only those landing, sitting or taking off are slower than the slowest. */
  speed: [slowest: number, fastest: number];
  accel: number;
  /** Fastest change of direction, radians per second. */
  turn: number;
  /** Steepest way up or down, as the sine of the angle. */
  climb: number;
  /** How strongly they return to level flight. */
  level: number;
  separate: number;
  /** How strongly they are drawn to their neighbours. On the ground, metres per second towards those who go the same way. */
  cohere: number;
  /** How strongly they take on the velocity of their neighbours. On the ground a share from 0 to 1, of those who go the same way. */
  align: number;
  /** Share of a neighbour's turning that is copied, below 1. */
  relay: number;
  /** How strongly parts of a swarm look for each other. */
  reunite: number;
  wander: number;
  /** Seconds until a wish shows. */
  reaction: number;
  /** Largest lean in a turn. */
  bank: number;
  /** Fastest roll, radians per second. */
  roll: number;
  /** Beats of wings or tail per second. */
  beat: number;
  /** Share of the time spent gliding. */
  glide: number;
  /** Speed of a fright, metres per second. */
  wave: number;
  /** Metres after which a fright has lost about two thirds of its strength. */
  carry: number;
  dodge: number;
  /** Seconds the roll of a frightened member takes. */
  flash: number;
  /** Seconds they look ahead for obstacles. */
  look: number;
}
export type SpeciesName = 'bird' | 'fish' | 'insect' | 'person';
export const SPECIES: Record<SpeciesName, Species>;

export type Obstacle =
  | { sphere: Point; radius: number }
  /** `box` is the middle, `turn` the angle about the vertical. */
  | { box: Point; size: Point; turn?: number };

export interface Attractor {
  /** Read once; give a function for one that moves. It must depend on the time only. */
  position: Point | ((time: number) => Point);
  /** Above 0: drawn in from outside this radius. Below 0 in `strength`: driven out of it. Default 1. */
  radius?: number;
  /** Default 1; negative drives away. */
  strength?: number;
}
export interface Flyway { points: Point[]; radius?: number; closed?: boolean; strength?: number }
export interface Perch { position: Point; /** Where the member looks once it sits. */ heading?: number }

export interface SwarmOptions {
  /** Default 500. */
  count?: number;
  species?: SpeciesName | (Partial<Species> & { like?: SpeciesName });
  seed?: number;
  /** Seconds per step, default 1/60. */
  step?: number;
  /** Where they start. */
  center?: Point | null;
  spread?: number | null;
  /** Direction in which all set out. By default drawn from the seed, a little different for each; on the ground everybody has their own. */
  heading?: number | null;
  /** The area they stay in. */
  home?: { position: Point; radius?: number; height?: [lowest: number, highest: number] | null } | null;
  /** 0 to 1: how far the flock drifts about its home. Default 1. */
  roam?: number;
  /** On the ground: the places people walk between. */
  attractors?: Attractor[];
  flyways?: Flyway[];
  /** On the ground they count between knee and head, 0.25 to 1.7 m above the feet. */
  obstacles?: Obstacle[];
  ground?: ((x: number, z: number) => number) | null;
  /** Free distance at a place, below 0 inside. On the ground it is asked 0.9 m above the feet. */
  distance?: ((x: number, y: number, z: number) => number) | null;
  /** Height nobody rises above, such as the surface of the water. */
  ceiling?: number;
}

export interface Member {
  x: number; y: number; z: number;
  heading: number; pitch: number; bank: number;
  /** Beats since the start. */
  beat: number;
  glide: number;
  /** Metres walked. */
  walked: number;
  mode: number;
  /** Seconds since the mode changed. */
  age: number;
}
export const FLYING: 0;
export const LANDING: 1;
export const PERCHED: 2;
export const LEAVING: 3;

export interface SwarmState {
  readonly x: Float64Array; readonly y: Float64Array; readonly z: Float64Array;
  readonly heading: Float64Array; readonly pitch: Float64Array; readonly bank: Float64Array;
  readonly beat: Float64Array; readonly glide: Float64Array; readonly walked: Float64Array; readonly speed: Float64Array;
  readonly directionX: Float64Array; readonly directionY: Float64Array; readonly directionZ: Float64Array;
  readonly mode: Uint8Array;
  /** Index of the perch in use in the list last given to `land`, or -1. Older perches still in use come after the end of that list. */
  readonly perch: Int32Array;
}
export interface SwarmClips {
  /** Wing beat or swimming, default `'fly'`. */
  fly?: string;
  glide?: string | null;
  perch?: string | null;
  /** Default `'walk'`. */
  walk?: string;
  idle?: string | null;
  /** Beats in the flying clip, default 1. */
  beats?: number;
  /** Height about which the model leans, in model units. */
  pivot?: number;
}
/** Plain data, also as JSON. */
export interface SwarmRecord { step: number; name: string; data: unknown }

export interface Swarm {
  readonly count: number;
  readonly species: Species;
  readonly step: number;
  readonly state: SwarmState;
  /** As of the last step worked out. `corrected` counts the pairs that had to be moved apart. */
  readonly stats: { time: number; flying: number; landing: number; perched: number; alarmed: number; corrected: number };
  readonly time: number;
  /** Works out every step up to a time. Going back starts over from the seed. */
  setTime(seconds: number): Swarm;
  /** Moves on by the time since the last picture, at most 0.1 s. */
  update(seconds: number): Swarm;
  sample<T extends object>(member: number, out: T): T & Member;
  /** A fright that starts within `radius` and is handed on from neighbour to neighbour. Without `at` it happens now. */
  startle(options: { position: Point; radius?: number; strength?: number; at?: number }): Swarm;
  /** Not for people. `share` from 0 to 1 is the part of the swarm that comes down. */
  land(options: { perches: (Perch | Point)[]; share?: number; at?: number }): Swarm;
  /** Not for people. From `from` outwards at `speed`, or all within `over` seconds. */
  takeOff(options?: { from?: Point | null; speed?: number; over?: number; at?: number }): Swarm;
  motion(clips?: SwarmClips): Motion;
  /** One figure per member for `createCrowd`. */
  figures(options?: {
    model?: string; scale?: number; vary?: number; tint?: ColorRepresentation; clips?: SwarmClips;
    figure?: ((member: number) => FigureOptions) | null;
  }): FigureOptions[];
  record(): SwarmRecord[];
  replay(entries: SwarmRecord[]): Swarm;
}
export function createSwarm(options?: SwarmOptions): Swarm;

export function perchLine(from: Point, to: Point, options?: { spacing?: number; jitter?: number; sides?: 1 | 2; vacant?: number; seed?: number }): Perch[];
export function perchArea(options?: {
  center?: [x: number, z: number]; size?: [x: number, z: number]; count?: number; spacing?: number;
  height?: (x: number, z: number) => number; accept?: ((x: number, z: number) => boolean) | null; heading?: number | null; seed?: number;
}): Perch[];
