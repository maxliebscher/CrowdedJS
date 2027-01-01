import { keyOf, pointOf, clamp } from './util.js';

/** An event as the planner needs it. Times are scene seconds, never the clock. */
export function makeEvent(spec, now, kinds, serial) {
  const kind = spec.kind ?? 'noise';
  if (!kinds[kind]) throw new Error(`crowd: unknown kind of event "${kind}"; known are ${Object.keys(kinds).join(', ')}`);
  const at = spec.at ?? now;
  if (!Number.isFinite(at)) throw new TypeError('crowd: an event needs a time, or a crowd that already has one');
  const id = spec.id ?? serial;
  const event = {
    id, kind, at, seed: spec.seed ?? null, salt: keyOf(spec.seed ?? id),
    duration: spec.duration === null ? Infinity : spec.duration ?? (kind === 'noise' ? 0 : 3), // JSON turns Infinity into null
    strength: spec.strength ?? 1, reach: spec.reach ?? kinds[kind].reach, source: spec.source ?? -1,
    keys: null, path: null, moves: false, state: null, now: [0, 0, 0], nowAt: NaN,
  };
  if (!(event.duration >= 0) || !(event.strength >= 0) || !(event.reach > 0)) throw new RangeError('crowd: duration, strength and reach of an event must be positive');
  if (typeof spec.position === 'function') { event.path = spec.position; event.moves = true; }
  else if (Array.isArray(spec.position) && spec.position[0]?.position) {
    event.keys = spec.position.map((k) => ({ at: at + (k.at ?? 0), position: pointOf(k.position) })).sort((a, b) => a.at - b.at);
    event.moves = event.keys.length > 1;
  } else event.keys = [{ at, position: pointOf(spec.position) }];
  return event;
}

/** Where the event is; before and after its time it rests at its ends. */
export function locate(event, time, out) {
  const t = clamp(time, event.at, event.at + event.duration);
  if (event.path) {
    const p = event.path(t - event.at, out);
    if (p && p !== out) { out[0] = p.x ?? p[0]; out[1] = p.y ?? p[1]; out[2] = p.z ?? p[2]; }
    return out;
  }
  const { keys } = event;
  let i = keys.length - 1;
  while (i > 0 && keys[i].at > t) i--;
  const a = keys[i];
  const b = keys[i + 1];
  const u = b && t > a.at ? (t - a.at) / (b.at - a.at) : 0;
  for (let k = 0; k < 3; k++) out[k] = b ? a.position[k] + (b.position[k] - a.position[k]) * u : a.position[k];
  return out;
}

/** Plain data to give to `add` again. */
export const describe = (e) => ({
  id: e.id, kind: e.kind, at: e.at, duration: e.duration, strength: e.strength, reach: e.reach, source: e.source,
  ...(e.seed === null ? {} : { seed: e.seed }),
  position: e.path ?? e.keys.map((k) => ({ at: k.at - e.at, position: [...k.position] })),
});
