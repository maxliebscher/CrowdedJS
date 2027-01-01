import { createFlight } from './flight.js';
import { readOptions } from './options.js';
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
  let now = 0;
  let share = 0;

  function restart() {
    flight.reset();
    steps = next = 0;
    now = share = 0;
  }
  function advance() {
    while (next < log.length && log[next].step <= steps) flight[log[next].name](log[next++].data);
    flight.step();
    steps++;
  }
  function order(name, data, at) {
    const when = at === undefined ? steps : Math.max(0, Math.ceil(at / step - 1e-6));
    if (!Number.isFinite(when)) throw new TypeError('swarm: at is a time in seconds');
    const entry = { step: when, name, data };
    let i = log.length;
    while (i > 0 && log[i - 1].step > when) i--;
    log.splice(i, 0, entry);
    if (when < steps) { const t = now; restart(); swarm.setTime(t); } else if (i < next) next = i;
    return swarm;
  }

  const swarm = {
    count: o.count,
    species: o.kind,
    step,
    /** Live state of all members: x y z, heading, pitch, bank, beat, glide, mode, … Read only. */
    state: flight.state,
    stats: flight.stats,
    get time() { return now; },

    /** The state at a time in seconds. Every step on the way is worked out; going back starts over. */
    setTime(seconds) {
      if (!Number.isFinite(seconds) || seconds < 0) throw new TypeError('swarm: setTime needs seconds from 0 on');
      if (seconds < now && Math.floor(seconds / step + 1e-7) + 1 < steps) restart();
      now = seconds;
      const whole = Math.floor(seconds / step + 1e-7);
      while (steps < whole + 1) advance();
      share = Math.min(1, Math.max(0, seconds / step - whole));
      return swarm;
    },
    /** For a live page: moves on by the time since the last picture, at most a tenth of a second. */
    update(seconds) { return swarm.setTime(now + Math.min(0.1, Math.max(0, seconds || 0))); },

    /** Place, direction and wing beat of one member at the time shown, between two steps. */
    sample(i, out) { return flight.sample(i, share, out); },

    /** A fright that starts at a place and is handed on from one to the next. */
    startle({ position, radius = o.kind.spacing * 4, strength = 1, at } = {}) {
      return order('startle', { position: point(position, 'startle'), radius, strength }, at);
    },
    /** Come down on these perches, as many as there are or the given `share` of the swarm. */
    land({ perches, share: part = 1, at } = {}) {
      if (!perches?.length) throw new Error('swarm: land() needs perches');
      return order('land', { part, places: perches.map((p) => ({ position: point(p.position ?? p, 'a perch'), heading: p.heading ?? null })) }, at);
    },
    /** Leave the perches, from one place outwards or all over within `over` seconds. */
    takeOff({ from = null, speed = o.kind.wave * 0.6, over = 1.5, at } = {}) {
      return order('takeOff', { from: from && point(from, 'from'), speed, over }, at);
    },
    /** Figures for `createCrowd` that follow the members. */
    figures(given) { return swarmFigures(swarm, given); },
    motion(clips) { return createSwarmMotion(swarm, clips); },
    /** Everything that was asked for, to repeat it elsewhere with `replay`. */
    record() { return log.map(({ step: s, name, data }) => ({ step: s, name, data })); },
    replay(entries) {
      log.length = 0;
      log.push(...entries);
      const t = now;
      restart();
      return swarm.setTime(t);
    },
  };
  for (const key of ['startle', 'land', 'takeOff']) if (o.onGround && key !== 'startle') swarm[key] = () => { throw new Error(`swarm: ${key}() is for members that fly or swim`); };
  return swarm.setTime(0);
}
