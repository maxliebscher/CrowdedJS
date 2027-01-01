/**
 * How a kind of animal moves. Metres, seconds and radians. Copy one and change
 * what differs: `{ ...SPECIES.bird, cruise: 14 }`.
 */
export const SPECIES = {
  // A starling: about ten metres per second, forty centimetres from tip to tip.
  bird: {
    medium: 'air', neighbours: 7, sight: 14,
    spacing: 1.15, gap: 0.42, body: 0.2, perchGap: 0.16,
    cruise: 10.5, speed: [7, 16], accel: 7, turn: 2.9, climb: 0.62, level: 0.9,
    separate: 15, cohere: 6.5, align: 2.6, relay: 0.55, reunite: 4, wander: 1.5, reaction: 0.11,
    bank: 1.2, roll: 7, beat: 9, glide: 0.35,
    wave: 17, carry: 70, dodge: 9, flash: 0.62,
    look: 2.4,
  },
  // Small silver fish in a shoal: dense, level and quick to turn, nearly no roll.
  fish: {
    medium: 'water', neighbours: 7, sight: 4,
    spacing: 0.3, gap: 0.11, body: 0.06, perchGap: 0.11,
    cruise: 0.75, speed: [0.25, 2.6], accel: 4, turn: 4.5, climb: 0.5, level: 1.6,
    separate: 3.2, cohere: 1.5, align: 3.4, relay: 0.5, reunite: 0.25, wander: 0.4, reaction: 0.08,
    bank: 0.3, roll: 5, beat: 3.2, glide: 0.25,
    wave: 6, carry: 9, dodge: 4, flash: 0.45,
    look: 1.8,
  },
  // Butterflies and the like: loose, wayward, each on its own course.
  insect: {
    medium: 'air', neighbours: 6, sight: 3,
    spacing: 0.55, gap: 0.16, body: 0.07, perchGap: 0.1,
    cruise: 1.5, speed: [0.5, 3.2], accel: 5, turn: 6, climb: 0.9, level: 0.5,
    separate: 3, cohere: 0.7, align: 0.35, relay: 0, reunite: 0.15, wander: 4.2, reaction: 0.09,
    bank: 0.75, roll: 8, beat: 7, glide: 0.3,
    wave: 3, carry: 6, dodge: 4, flash: 0.3,
    look: 1.3,
  },
  // People crossing a square. They stay on the ground and never walk through each other.
  person: {
    medium: 'ground', neighbours: 7, sight: 5,
    spacing: 0.9, gap: 0.56, body: 0.28, perchGap: 0.56,
    cruise: 1.3, speed: [0, 2.6], accel: 3.2, turn: 3.6, climb: 0, level: 0,
    separate: 0, cohere: 0.12, align: 0.25, relay: 0, reunite: 0, wander: 0, reaction: 0.12,
    bank: 0, roll: 1, beat: 0.9, glide: 0,
    wave: 4, carry: 14, dodge: 2, flash: 0,
    look: 2.2,
  },
};

const PAIRS = new Set(['speed']);

/** A complete, checked species from a name or an object. */
export function readSpecies(given = 'bird') {
  if (given === null || (typeof given !== 'string' && typeof given !== 'object')) throw new TypeError('swarm: species must be a name or an object');
  const base = typeof given === 'string' ? SPECIES[given] : SPECIES[given.like ?? 'bird'];
  if (!base) throw new Error(`swarm: unknown species "${given.like ?? given}"; there are ${Object.keys(SPECIES).join(', ')}`);
  if (typeof given === 'object') {
    for (const key of Object.keys(given)) if (key !== 'like' && !(key in SPECIES.bird)) throw new TypeError(`swarm: unknown property "${key}" of the species; there are like, ${Object.keys(SPECIES.bird).join(', ')}`);
  }
  const s = { ...base, ...(typeof given === 'object' ? given : null) };
  if (!['air', 'water', 'ground'].includes(s.medium)) throw new Error('swarm: medium is "air", "water" or "ground"');
  for (const key of Object.keys(SPECIES.bird)) {
    if (key === 'medium') continue;
    const ok = PAIRS.has(key) ? s[key]?.length === 2 && s[key].every((v) => Number.isFinite(v) && v >= 0) : Number.isFinite(s[key]) && s[key] >= 0;
    if (!ok) throw new RangeError(`swarm: ${key} of the species needs ${PAIRS.has(key) ? 'two numbers' : 'a number'} from 0 on`);
  }
  if (s.neighbours < 1 || s.neighbours > 16 || !Number.isInteger(s.neighbours)) throw new RangeError('swarm: neighbours is a whole number from 1 to 16');
  if (!(s.gap > 0) || !(s.spacing >= s.gap)) throw new RangeError('swarm: spacing must be at least gap, and gap above 0');
  if (!(s.turn > 0) || !(s.speed[1] >= s.cruise) || s.speed[0] > s.cruise) throw new RangeError('swarm: cruise must lie within speed, and turn above 0');
  for (const key of ['body', 'perchGap', 'sight', 'accel', 'reaction', 'wave', 'carry', 'look']) if (!(s[key] > 0)) throw new RangeError(`swarm: ${key} of the species must be above 0`);
  return s;
}
