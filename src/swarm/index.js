import { createFlight } from './flight.js';
import { atLeast0, known, number, positive, readOptions } from './options.js';
import { point } from './world.js';
import { createSwarmMotion, swarmFigures } from './motion.js';

export { perchArea, perchLine } from './perches.js';
export { SPECIES } from './species.js';

/** What a member does, in `state.mode`. */
export const FLYING = 0;
export const LANDING = 1;
export const PERCHED = 2;
export const LEAVING = 3;

/**
 * A swarm on the processor: fixed steps from a seed, so the same calls give the
 * same flight every time. It knows nothing about drawing.
 */
export function createSwarm(options = {}) {
  const o = readOptions(options);
  const flight = createFlight(o);
  const { step } = o;
  const log = []; // everything that came in, with the step it belongs to
  let next = 0;
  let steps = 0;
  const clock = new Float64Array(1); // the time shown

  function restart() {
    flight.reset();
    steps = next = 0;
    clock[0] = flight.between[0] = 0;
  }
  function advance() {
    while (next < log.length && log[next].step <= steps) flight[log[next].name](log[next++].data);
    flight.step();
    steps++;
  }
  function order(name, data, at) {
    const when = at === undefined ? steps : Math.ceil(atLeast0(at, 'at') / step - 1e-6);
    const entry = { step: when, name, data };
    let i = log.length;
    while (i > 0 && log[i - 1].step > when) i--;
    log.splice(i, 0, entry);
    if (when < steps) { const t = clock[0]; restart(); swarm.setTime(t); } else if (i < next) next = i;
    return swarm;
  }

  const swarm = {
    count: o.count,
    species: o.kind,
    step,
    /** Live state of all members: x y z, heading, pitch, bank, beat, glide, mode, … Read only. */
    state: flight.state,
    stats: flight.stats,
    get time() { return clock[0]; },

    /** The state at a time in seconds. Every fixed step on the way is worked out; going back starts over. */
    setTime(seconds) {
      if (!Number.isFinite(seconds) || seconds < 0) throw new TypeError('swarm: setTime needs seconds from 0 on');
      if (seconds < clock[0] && Math.floor(seconds / step + 1e-7) + 1 < steps) restart();
      clock[0] = seconds;
      const whole = Math.floor(seconds / step + 1e-7);
      while (steps < whole + 1) advance();
      flight.between[0] = Math.min(1, Math.max(0, seconds / step - whole));
      return swarm;
    },
    /** For a live page: moves on by the time since the last picture, at most a tenth of a second. */
    update(seconds) { return swarm.setTime(clock[0] + Math.min(0.1, Math.max(0, seconds || 0))); },

    /** Place, direction and wing beat of one member at the time shown, between two steps. */
    sample(i, out) { return flight.sample(i, out); },

    /** A fright that starts at a place and is handed on from one to the next. */
    startle(given = {}) {
      const { position, radius = o.kind.spacing * 4, strength = 1, at } = known(given, ['position', 'radius', 'strength', 'at'], 'startle()');
      positive(radius, 'radius of startle()');
      positive(strength, 'strength of startle()');
      return order('startle', { position: point(position, 'startle'), radius, strength }, at);
    },
    /** Come down on these perches, as many as there are or the given `share` of the swarm. Whoever sits on one of them stays, others leave older perches. */
    land(given = {}) {
      const { perches, share: part = 1, at } = known(given, ['perches', 'share', 'at'], 'land()');
      if (!Array.isArray(perches) || !perches.length) throw new Error('swarm: land() needs perches, an array of places');
      if (!Number.isFinite(part) || part < 0 || part > 1) throw new RangeError('swarm: share of land() must be from 0 to 1');
      return order('land', { part, places: perches.map((p) => ({ position: point(p.position ?? p, 'a perch'), heading: p.heading == null ? null : number(p.heading, 'heading of a perch') })) }, at);
    },
    /** Leave the perches, from one place outwards or all over within `over` seconds. */
    takeOff(given = {}) {
      const { from = null, speed = o.kind.wave * 0.6, over = 1.5, at } = known(given, ['from', 'speed', 'over', 'at'], 'takeOff()');
      positive(speed, 'speed of takeOff()');
      atLeast0(over, 'over of takeOff()');
      return order('takeOff', { from: from && point(from, 'from'), speed, over }, at);
    },
    /** Figures for `createCrowd` that follow the members. */
    figures(given) { return swarmFigures(swarm, given); },
    motion(clips) { return createSwarmMotion(swarm, clips); },
    /** Everything that was asked for, to repeat it elsewhere with `replay`. */
    record() { return log.map(({ step: s, name, data }) => ({ step: s, name, data })); },
    replay(entries) {
      if (!Array.isArray(entries) || !entries.every((e) => Number.isInteger(e?.step) && e.step >= 0 && ['startle', 'land', 'takeOff'].includes(e.name) && e.data)) throw new TypeError('swarm: replay() takes what record() gave');
      log.length = 0;
      for (const e of entries) log.push(e);
      log.sort((a, b) => a.step - b.step);
      const t = clock[0];
      restart();
      return swarm.setTime(t);
    },
  };
  if (o.onGround) for (const key of ['land', 'takeOff']) swarm[key] = () => { throw new Error(`swarm: ${key}() is for members that fly or swim`); };
  return swarm.setTime(0);
}
