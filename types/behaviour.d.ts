// crowdedjs/behaviour: no three.js, no drawing.

export type Point = { x: number; y: number; z: number } | [x: number, y: number, z: number];
export interface PlaceNow { x: number; y: number; z: number; heading: number; react: number }

/** 0 to 1 each. */
export interface Character {
  /** Notices faint and distant things, looks longer. */
  attention: number;
  /** Lets danger come nearer before giving way. */
  nerve: number;
  /** Greets, points, and follows the looks of others. */
  sociability: number;
}

export interface BehaviourFigure {
  /** Where the figure would be by itself: a fixed place, or `place` for one that moves. */
  position?: Point;
  heading?: number;
  /** Depends on the time only. May lower `out.react` where a plan by hand takes over. */
  place?: (time: number, out: PlaceNow) => void;
  /** `'stand'` can turn and step aside, `'walk'` can halt; anything else, such as `'sit'`, stays put. */
  posture?: 'stand' | 'walk' | 'sit' | string;
  /** Default: posture is `'walk'`. */
  moves?: boolean;
  /** False for walkers that must not halt. */
  halts?: boolean;
  /** Height of the eyes in metres, default 1.6. */
  eye?: number;
  /** Walking speed in metres per second, default 1.3. */
  speed?: number;
  /** False with an umbrella, a stick, a child in the hands. */
  hands?: boolean;
  /** False if the renderer cannot pose an arm without a clip. */
  arm?: boolean;
  /** Clips the figure has; numbers are seconds of clips that end. Without it every clip is taken to exist. */
  motions?: string[] | Set<string> | Map<string, number> | Record<string, number | null>;
  age?: number;
  role?: string;
  /** Those with the same group react together. */
  group?: string | number | null;
  profile?: string;
  /** Has a daily life of its own instead of `place`. Default: whether the behaviour has the option `daily`. */
  daily?: boolean;
  /** Metres it strolls from its place. */
  roam?: number;
  /** Speed when running, default 1.9 times the walk. */
  run?: number;
  character?: Partial<Character>;
  /** 0: set by hand, never reacts. A function may change it over time. */
  react?: number | ((time: number) => number);
  seed?: number | string;
  /** Handed to rules as `figure`; default: this object. */
  data?: unknown;
}

export interface EventKind {
  /** `'sight'` needs the field of view, `'sound'` does not and travels at 343 m/s. */
  sense: 'sight' | 'sound' | 'both';
  reach: number;
  /** Metres within which rules with `on: 'danger'` apply. */
  danger: number;
  /** How strongly looking spreads to neighbours. */
  spread: number;
  /** Share of the interest lost with every repetition. */
  tire: number;
  /** Chance of the rule with this name for somebody who noticed. */
  [rule: string]: number | string;
}

export interface RuleContext {
  figure: any; id: number; character: Character; age?: number; role?: string; group: string | number | null;
  posture: string; hands: boolean; moves: boolean; canStep: boolean;
  event: { id: number | string; kind: string; at: number; duration: number; strength: number };
  kind: any;
  /** Did not notice the event, but others who looked. */
  caught: boolean;
  /** Nearness of the danger, and the same with nerve taken into account. */
  near: number; fear: number;
}
export type Duration = number | [min: number, max: number] | ((c: RuleContext) => number);

export interface EventRule {
  name: string;
  /** Rules of one channel exclude each other. Built in: place, body, gaze, gesture. */
  channel: string;
  on: 'notice' | 'danger';
  when?: (c: RuleContext) => boolean;
  /** Chance from 0 to 1. Default: the number in the kind of event with the rule's name. */
  weight?: number | ((c: RuleContext) => number);
  duration?: Duration;
  priority?: number;
  gaze?: boolean;
  /** Name of a gesture in the profile. */
  gesture?: string;
  step?: 'aside' | 'away';
  halt?: boolean;
  /** Radians. */
  lean?: number;
}

export interface DailyContext {
  figure: any; id: number; character: Character; age?: number; role?: string; group: string | number | null;
  posture: string; hands: boolean; moves: boolean;
  /** People in the unit, and sights in reach. */
  size: number; sights: number;
}
/** What people do when nothing happens. */
export interface DailyRule {
  name: string;
  on: 'daily';
  when?: (c: DailyContext) => boolean;
  /** Default: the number in the profile's `daily` with the rule's name. */
  weight?: number | ((c: DailyContext) => number);
  duration?: number | [min: number, max: number] | ((c: DailyContext) => number);
  /** Asked for every member while the others stand; for `play`. */
  each?: boolean;
  /** Walk to another place nearby first. */
  move?: boolean;
  talk?: boolean;
  /** Look at one of the sights. */
  view?: boolean;
  /** Run round the others. */
  play?: boolean;
}
export type Rule = EventRule | DailyRule;

export interface GestureWay {
  name: string;
  /** A name in `motions`. Used if the figure has such a clip. */
  motion?: string;
  /** Made without a clip: the arm, a nod or a bow (radians). */
  arm?: 'point' | 'wave';
  nod?: number;
  bow?: number;
  /** Needs free hands. */
  hands?: boolean;
  when?: (c: RuleContext) => boolean;
  weight?: number;
  duration?: Duration;
}

export interface Profile {
  motions: Record<string, string | string[]>;
  gestures: Record<string, GestureWay[]>;
  limits: Record<string, number>;
  /** How often people do what when nothing happens. */
  daily: Record<string, number>;
  memory: number;
  body: { view: [number, number]; side: number; up: number; down: number; turn: number; step: [number, number]; room: number; vary: number; glance: number };
}
export type ProfileOptions = { [K in keyof Profile]?: Partial<Profile[K]> };

export type EventPosition =
  | Point
  /** Times in seconds after the start of the event. */
  | { at?: number; position: Point }[]
  /** Place at a time after the start. Must depend on its argument only. */
  | ((seconds: number, out: number[]) => Point | void);

export interface CrowdEvent {
  /** Default `'noise'`. */
  kind?: string;
  /** Start in scene seconds. Default: the latest time asked for. */
  at?: number;
  /** Seconds, default 3, for `'noise'` 0. `Infinity`, or `null` as in JSON, until `end`. */
  duration?: number | null;
  position: EventPosition;
  /** 1 is plain; more is noticed by more people and looked at longer. */
  strength?: number;
  /** Metres. Default: from the kind. */
  reach?: number;
  /** Index of the figure it comes from, which does not react itself. */
  source?: number;
  id?: number | string;
  /** Default: the id. */
  seed?: number | string;
}

export interface EventHandle {
  readonly id: number | string;
  /** The source goes to a new place from this time on. */
  moveTo(position: Point, time: number, glide?: number): void;
  end(time: number): void;
  /** Takes the event back, its past included. */
  remove(): void;
}

export interface Reaction {
  figure: number; start: number; end: number; caught: boolean;
  /** Name of the way it is made, or null. */
  gesture: string | null;
  /** Names of rules. */
  does: string[];
}

export interface Events {
  add(event: CrowdEvent): EventHandle;
  /** Drops events whose reactions were over before this time; all without one. */
  clear(before?: number): void;
  reactions(id: number | string): Reaction[];
  /** For replay: give each entry to `add`. */
  readonly list: CrowdEvent[];
}

/** What a figure does at one moment, on top of its own motion. */
export interface Answer {
  active: boolean;
  /** 0 where a plan by hand has taken over. Already contained in the other numbers. */
  react: number;
  priority: number;
  /** Seconds behind on its way: draw a walker where it would be at `time - delay`. */
  delay: number;
  /** Speed on its way in relation to the usual one. */
  rate: number;
  /** With `settled`: read the choice of the figure's own clips at `time - pause`. */
  pause: number;
  /** Clip to blend over the own motion, its time in seconds, and its weight. */
  motion: string | null; motionTime: number; share: number;
  /** The clip is the walk, for turning and stepping. Its time may run backwards. */
  stepping: boolean;
  gesture: string | null;
  /** Add to heading and place. */
  turn: number; dx: number; dz: number;
  /** Weight of the gaze, its angles in the figure's space, and its target in the world. */
  look: number; yaw: number; pitch: number; lookX: number; lookY: number; lookZ: number;
  /** Weight and direction of the arm in the figure's space. */
  arm: number; armX: number; armY: number; armZ: number;
  /** Upper body forwards and to its right, in radians, and its share of the gaze. */
  lean: number; roll: number; bend: number;
  feet: number; step: number;
}

/** Place and clips of daily life: two at most, `clipB` over `clip` with the share `mix`. */
export interface Life {
  x: number; y: number; z: number; heading: number;
  clip: string | null; time: number;
  clipB: string | null; timeB: number; mix: number;
  /** `clipB` is the walk or run; its time follows the ground. */
  stepping: boolean;
}
export interface Doing {
  /** Name of the rule. */
  does: string | null;
  plays: boolean; walking: boolean;
  speaker: number | null;
  /** Everybody in the unit. */
  group: number[];
}

export interface Recording { version: 1; seed: number; events: CrowdEvent[]; reserves: { figure: number; from: number; to: number | null; fade: number }[] }

export interface BehaviourOptions {
  seed?: number;
  /** Laid over the neutral profile. */
  profile?: ProfileOptions;
  /** More profiles by name, each laid over `profile`. */
  profiles?: Record<string, ProfileOptions>;
  kinds?: Record<string, Partial<EventKind>>;
  /** Added to the built-in rules, or laid over the one of the same name. */
  rules?: ((Partial<EventRule> | Partial<DailyRule>) & { name: string })[];
  /** Daily life. Sights are what people look at, `roam` how many metres they stroll (default 6). */
  daily?: { sights?: { position: Point; reach?: number }[]; roam?: number } | null;
  /** Is this place free to step on? */
  accept?: ((x: number, z: number, figure: number) => boolean) | null;
  /** For renderers with two blend slots: earliest time from `time` on at which the own motion is not blending. */
  settled?: ((figure: number, time: number) => number) | null;
  /** 0 to 1 for all. */
  amount?: number;
  /** Events and changes that are dated back happen now instead. */
  live?: boolean;
}

export interface Behaviour {
  readonly events: Events;
  readonly kinds: Record<string, EventKind>;
  /** Everything about one figure at a time. False if it goes on with its own motion. */
  query(figure: number, time: number, out: Answer): boolean;
  /** `query` in two halves, for hosts that place their figures themselves: first the delay … */
  steer(figure: number, time: number, out: Answer): boolean;
  /** … then the rest, for the place at `time - delay`. */
  answer(figure: number, time: number, place: PlaceNow, out: Answer): Answer;
  /** Daily life by itself; add `turn`, `dx` and `dz` of the answer. False for figures without it. */
  life(figure: number, time: number, out: Life): boolean;
  doing(figure: number, time: number): Doing | null;
  /** Sets a figure aside for a plan by hand. */
  reserve(figure: number, from: number, to?: number, fade?: number): void;
  record(): Recording;
  replay(recording: Recording): void;
  /** No events: nobody needs to be asked. */
  readonly quiet: boolean;
}

export function createBehaviour(options: BehaviourOptions & { figures: BehaviourFigure[] }): Behaviour;
export function createAnswer(): Answer;
export function mergeProfile(base: Profile, own?: ProfileOptions): Profile;
export const KINDS: Readonly<Record<'sky' | 'pass' | 'noise' | 'greet', EventKind>>;
export const RULES: readonly EventRule[];
export const DAILY: readonly DailyRule[];
export const NEUTRAL: Profile;
export const PRIORITY: { readonly hand: 3; readonly avoid: 2; readonly reaction: 1; readonly daily: 0 };

export interface JointAngles { bodyYaw: number; bodyPitch: number; bodyRoll: number; headYaw: number; headPitch: number; armShare: number; armYaw: number; armPitch: number }
export function jointAngles(answer: Answer, out?: Partial<JointAngles>): JointAngles;
