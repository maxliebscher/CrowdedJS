// What people do about events, as data. A rule has a trigger, a condition, a
// weight, a duration and a priority; which movement it means is the profile's
// business. Rules of one channel exclude each other.

/** Higher wins. What the host sets by hand is above everything. */
export const PRIORITY = { hand: 3, avoid: 2, reaction: 1, daily: 0 };

/**
 * Kinds of events. The numbers named like a rule are its chance for somebody
 * who noticed; chances of `danger` rules grow with nearness inside `danger`
 * metres. `spread` is the pull on others who see them looking, `tire` the share
 * of interest lost with every repetition.
 */
export const KINDS = {
  sky: { sense: 'sight', reach: 400, danger: 0, spread: 0.5, tire: 0.3, look: 1, point: 0.16, greet: 0, stop: 0.6, back: 0, dodge: 0, flinch: 0 },
  pass: { sense: 'both', reach: 45, danger: 9, spread: 0.35, tire: 0.3, look: 0.95, point: 0.1, greet: 0, stop: 0.5, back: 0.35, dodge: 0.6, flinch: 0.8 },
  noise: { sense: 'sound', reach: 80, danger: 10, spread: 0.3, tire: 0.45, look: 0.85, point: 0.04, greet: 0, stop: 0.45, back: 0.6, dodge: 0, flinch: 0.8 },
  greet: { sense: 'sight', reach: 14, danger: 0, spread: 0.12, tire: 0.35, look: 0.95, point: 0, greet: 0.55, stop: 0.3, back: 0, dodge: 0, flinch: 0 },
};

const social = (c) => 0.4 + 1.2 * c.character.sociability;

/**
 * `on`: 'notice' or 'danger'. `when(c)` and `weight(c)` get the figure's
 * character, age, role, group, posture and hands, the event and its kind, and
 * whether the look was `caught` from others. Without `weight` the chance is the
 * number in the kind that is named like the rule.
 * Effects: `gaze`, `gesture` (a name in the profile), `step` ('aside', 'away'),
 * `halt`, `lean` (radians).
 */
export const RULES = [
  { name: 'dodge', channel: 'place', on: 'danger', priority: PRIORITY.avoid, step: 'aside', when: (c) => c.canStep, weight: (c) => c.kind.dodge * c.fear },
  { name: 'back', channel: 'place', on: 'danger', priority: PRIORITY.avoid, step: 'away', when: (c) => c.canStep, weight: (c) => c.kind.back * c.fear },
  { name: 'flinch', channel: 'body', on: 'danger', priority: PRIORITY.avoid, lean: 0.42, weight: (c) => c.kind.flinch * c.near },
  { name: 'look', channel: 'gaze', on: 'notice', priority: PRIORITY.reaction, gaze: true },
  { name: 'point', channel: 'gesture', on: 'notice', priority: PRIORITY.reaction, gesture: 'point', when: (c) => !c.caught, weight: (c) => c.kind.point * social(c) },
  { name: 'greet', channel: 'gesture', on: 'notice', priority: PRIORITY.reaction, gesture: 'greet', when: (c) => !c.caught, weight: (c) => c.kind.greet * social(c) },
  { name: 'stop', channel: 'place', on: 'notice', priority: PRIORITY.reaction, halt: true, when: (c) => c.moves },
];

/**
 * What people do when nothing happens, `on: 'daily'`. The unit is a group or
 * somebody alone; `when(c)` also gets its `size` and the number of `sights` in
 * reach. The weight is the number in the profile's `daily` that is named like
 * the rule. `each` is asked for every member while the others stand.
 * Effects: `move` (to another place nearby first), `talk`, `view` (one of the
 * sights), `play` (run round the others).
 */
export const DAILY = [
  { name: 'chat', on: 'daily', talk: true, when: (c) => c.size > 1, duration: [15, 45] },
  { name: 'stroll', on: 'daily', move: true, talk: true, duration: [6, 20] },
  { name: 'view', on: 'daily', view: true, when: (c) => c.sights > 0, duration: [8, 25] },
  { name: 'wait', on: 'daily', duration: [8, 25] },
  { name: 'play', on: 'daily', each: true, play: true, when: (c) => c.age < 12 },
];

/**
 * The neutral profile. A gesture is a list of ways to make it; the first draw
 * goes to those that fit: hands free if `hands`, `when(c)`, and either the
 * figure has the `motion` or the body can be posed (`arm`, `nod`, `bow`).
 * If nothing fits, people only look.
 */
export const NEUTRAL = {
  /** Names used by rules and gestures → names of your clips, best first. */
  motions: { walk: ['walk'], idle: ['idle'], point: ['point'], wave: ['wave'], talk: ['talk'], listen: ['listen'], wait: ['wait'], view: ['view'], run: ['run'] },
  gestures: {
    point: [{ name: 'point', motion: 'point', arm: 'point', hands: true }],
    greet: [
      { name: 'wave', motion: 'wave', arm: 'wave', hands: true, weight: 4 },
      { name: 'nod', nod: 0.3, duration: 1.3, weight: 1 },
    ],
  },
  /** How often people do what when nothing happens; for `play` the chance. */
  daily: { chat: 4, stroll: 1.5, view: 1.5, wait: 1, play: 0.8 },
  /** Most figures making the same gesture at once; below 1 a share of all. */
  limits: {},
  /** Seconds after which a repeated kind of event is fresh again. */
  memory: 60,
  body: {
    /** Sees fully up to the first angle from straight ahead, nothing beyond the second. */
    view: [1.2132, 1.9823],
    /** How far a gaze goes to the side, up and down, body and head together. */
    side: 1.8, up: 1.05, down: 0.7,
    /** Radians per second when turning on the spot. */
    turn: 3,
    /** Metres of a step out of the way, from far to near danger. */
    step: [0.5, 1.6],
    /** How much people differ in how they stand and look: 0 all alike, 1 plenty. */
    vary: 1,
    /** How often somebody who looks for long looks away for a moment. */
    glance: 0.4,
    /** Room one figure needs. */
    room: 0.5,
  },
};

/** A profile on top of another; gestures and motions are replaced name by name. */
export function mergeProfile(base, own = {}) {
  return {
    ...base, ...own,
    motions: { ...base.motions, ...own.motions },
    gestures: { ...base.gestures, ...own.gestures },
    limits: { ...base.limits, ...own.limits },
    daily: { ...base.daily, ...own.daily },
    body: { ...base.body, ...own.body },
  };
}
