import { hash, pickWeighted, smoothstep } from '../random.js';
import { locate } from './events.js';
import { PRIORITY } from './rules.js';
import { Grid, keyOf, Queue } from './util.js';
import { planHalt } from './walk.js';

export const SAMPLE = 0.2; // seconds between two looks at an event
const SPREAD = 0.1; // seconds over which one look of the whole crowd is worked out; nobody reacts sooner
const PASSING = 12; // seconds in which walkers may still come upon an event at rest
const NEAR = 4.5; // metres over which looking is catching

const each = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);

/** The first of the clips for a name in the profile that the figure has. */
export function motionOf(f, name) {
  if (!name) return null;
  for (const clip of each(f.profile.motions[name] ?? name)) if (!f.motions || f.motions.has(clip)) return clip;
  return null;
}

/** The clip of a gesture, or null if the body makes it or cannot. */
const clipOf = (f, way) => (f.motions || !(way.arm && f.arm) ? motionOf(f, way.motion) : null);

/**
 * Who reacts to an event and how, worked out along with the time: nothing is
 * decided before its moment has come. So the work of a large event is spread
 * over the seconds in which people notice it, and the result is the same
 * whether time runs, jumps, or the event changes on the way.
 */
export function createStream({ people, groups, table, channels, named, seed, amount, accept, stand, freedom, daily }) {
  const count = people.length;
  const spot = [0, 0, 0];
  const last = [0, 0, 0];

  /** 0 to 1: how clearly somebody with this place and heading takes in the event. */
  function sense(kind, event, inner, outer, x, y, z, heading) {
    const dx = spot[0] - x;
    const dy = spot[1] - y;
    const dz = spot[2] - z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d >= event.reach) return 0;
    const fade = Math.sqrt(1 - d / event.reach) * event.strength;
    if (kind.sense === 'sound') return fade;
    const facing = d > 1e-6 ? (dx * Math.sin(heading) + dz * Math.cos(heading)) / d : 1;
    const seen = fade * smoothstep((facing - outer) / Math.max(1e-3, inner - outer));
    return kind.sense === 'both' ? Math.max(seen, fade * 0.6) : seen;
  }

  const drawer = (salt) => (id, n) => hash(salt, people[id].key, n, 41);

  /** Before the first moment of an event. Earlier events must have come up to its start. */
  function begin(event, events) {
    const kind = table[event.kind];
    const salt = seed * 7919 + event.salt;
    // Who saw the like a while ago cares less. Danger stays danger.
    const seen = new Uint8Array(count);
    for (const e of events) {
      if (e === event) break;
      if (e.kind !== event.kind || !e.state) continue;
      for (const r of e.state.list) {
        if (r.start >= event.at) break;
        if (!r.danger && r.start > event.at - people[r.figure].profile.memory) seen[r.figure]++;
      }
    }
    const floats = () => new Float32Array(count);
    event.state = {
      event, kind, salt, draw: drawer(salt), seen, list: [], committed: 0, reached: -Infinity,
      sample: 0, figure: 0, moved: true, fresh: true, looked: -1,
      grid: new Grid(NEAR), claimed: new Grid(1), queue: new Queue(),
      px: floats(), py: floats(), pz: floats(), face: floats(), sin: floats(), cos: floats(), will: floats(), bar: floats(), near: floats(),
      placed: new Int32Array(count), wx: floats(), wy: floats(), wz: floats(), wh: floats(),
      start: new Float64Array(count).fill(Infinity), alarm: new Float64Array(count).fill(Infinity),
      own: new Float64Array(count).fill(Infinity), from: new Int32Array(count),
      noticed: new Uint8Array(count), settled: new Uint8Array(count), caught: new Uint8Array(count),
      records: new Array(count).fill(null), lead: new Map(), halts: new Map(),
    };
    return event.state;
  }

  /** The last look that can still bring something new. */
  function lastSample({ keys, at, duration }) {
    const rest = keys ? keys[keys.length - 1].at - at + PASSING : 60;
    return Math.ceil(Math.min(duration, rest) / SAMPLE);
  }

  /** Is this look worth it: for those who stand if the event moved, for those who walk for a while longer. */
  function open(st) {
    const { event, sample } = st;
    const t = event.at + sample * SAMPLE;
    locate(event, t, spot);
    if (!sample) { st.moved = st.fresh = true; return; }
    locate(event, t - SAMPLE, last);
    st.moved = spot[0] !== last[0] || spot[1] !== last[1] || spot[2] !== last[2];
    st.fresh = st.moved || !event.keys;
    if (st.fresh) return;
    let k = event.keys.length - 1;
    while (k > 0 && event.keys[k].at > t) k--;
    st.fresh = t - event.keys[k].at <= PASSING;
  }

  function look(st, i) {
    const { event, kind, draw, sample } = st;
    const f = people[i];
    if (!sample) {
      const place = stand(f, event.at, event);
      st.px[i] = st.wx[i] = place.x; st.py[i] = st.wy[i] = place.y; st.pz[i] = st.wz[i] = place.z; st.face[i] = st.wh[i] = place.heading;
      st.sin[i] = Math.sin(place.heading); st.cos[i] = Math.cos(place.heading);
      const will = i !== event.source ? place.react * freedom(f, event.at) * amount : 0;
      st.will[i] = draw(i, 1) < will ? will : 0;
      st.bar[i] = (0.05 + 0.9 * draw(i, 2)) / (0.4 + 1.2 * f.character.attention);
      st.grid.add(place.x, place.z, i);
      if (st.seen[i] && draw(i, 18) >= (1 - kind.tire) ** st.seen[i]) st.noticed[i] = 2; // tired of it
    }
    if (!(st.will[i] > 0) || (st.noticed[i] && (!kind.danger || st.alarm[i] < Infinity)) || !(st.moved || f.roams)) return;
    const t = event.at + sample * SAMPLE;
    if (f.roams) {
      // Places on the way are looked up every third time, not for all at once.
      const when = Math.max(0, sample - ((sample + i) % 3));
      if (st.placed[i] !== when) {
        const place = stand(f, event.at + when * SAMPLE, event);
        st.wx[i] = place.x; st.wy[i] = place.y; st.wz[i] = place.z; st.wh[i] = place.heading;
        st.placed[i] = when;
      }
    }
    const x = st.wx[i];
    const y = st.wy[i] + f.eye;
    const z = st.wz[i];
    const d = Math.sqrt((spot[0] - x) ** 2 + (spot[1] - y) ** 2 + (spot[2] - z) ** 2);
    if (!st.noticed[i] && d < event.reach) {
      const clear = sense(kind, event, f.inner, f.outer, x, y, z, st.wh[i]);
      if (clear > st.bar[i]) {
        const travel = kind.sense === 'sound' ? d / 343 : 0;
        const start = t + travel + 0.18 + 0.5 * draw(i, 3) + (1 - Math.min(1, clear)) * 1.6 * draw(i, 4);
        st.noticed[i] = 1;
        notice(st, i, start);
      }
    }
    if (st.alarm[i] === Infinity && d < f.danger * kind.danger) {
      st.alarm[i] = t + 0.15 + 0.3 * draw(i, 5);
      st.near[i] = 1 - (d / (f.danger * kind.danger)) * 0.6;
      st.queue.push(st.alarm[i], i);
    }
  }

  /** By themselves or with the group; stays valid if a look that would have caught them comes to nothing. */
  function notice(st, i, time) {
    if (time >= st.own[i]) return;
    st.own[i] = time;
    st.queue.push(time, i);
    if (time < st.start[i]) { st.start[i] = time; st.caught[i] = 0; }
  }

  /** Works the event out up to a time. */
  function run(event, events, time) {
    const st = event.state ?? begin(event, events);
    if (time <= st.reached) return;
    st.reached = time;
    const { queue } = st;
    const end = lastSample(event);
    while (st.sample <= end && event.at + st.sample * SAMPLE <= time) {
      if (st.looked !== st.sample || !st.figure) { open(st); st.looked = st.sample; } else locate(event, event.at + st.sample * SAMPLE, spot);
      if (st.fresh) {
        const from = event.at + st.sample * SAMPLE;
        const to = Math.min(count, Math.floor(((time - from) / SPREAD) * count));
        while (st.figure < to) look(st, st.figure++);
        if (st.figure < count) break;
      }
      st.sample++;
      st.figure = 0;
    }
    while (queue.items.length && queue.items[0].time <= time) {
      const { time: t, id } = queue.pop();
      if (!st.settled[id] && st.caught[id] && t === st.start[id]) {
        // Is the one who drew the look still looking? Only now it is known.
        const o = st.from[id];
        if (t >= finish(st, o, st.start[o], span(st, o))) { st.start[id] = st.own[id]; st.caught[id] = 0; }
      }
      if (!st.settled[id] && (t === st.start[id] || t === st.alarm[id])) settle(st, id, t);
      if (t === st.alarm[id]) decide(st, id, t, true);
    }
  }

  const span = (st, i) => {
    const { draw, event } = st;
    const u = draw(i, 6);
    return (2 + 4 * u + 9 * draw(i, 7) ** 3) * (0.6 + 0.8 * people[i].character.attention) * (0.6 + 0.5 * Math.min(1.5, event.strength));
  };
  const finish = (st, i, begun, seconds) => Math.min(Math.max(st.event.at + st.event.duration, begun) + 0.6 + 2.2 * st.draw(i, 8), begun + seconds);

  /** Somebody notices. Looking is catching, and those who belong together all look. */
  function settle(st, id, time) {
    const { kind, salt, will, start, settled, grid } = st;
    settled[id] = 1;
    start[id] = time;
    const { group } = people[id];
    if (group !== null && !st.lead.has(group)) {
      st.lead.set(group, id);
      for (const other of groups.get(group)) {
        if (settled[other] || !(will[other] > 0) || st.noticed[other] === 2) continue;
        const t = time + 0.15 + 0.7 * hash(salt, people[id].key, people[other].key, 45);
        notice(st, other, t);
      }
    }
    decide(st, id, time, false);
    if (st.draw(id, 9) >= kind.look || !(kind.spread > 0)) return;
    const x = st.px[id];
    const z = st.pz[id];
    const a = people[id].key;
    grid.each(x, z, NEAR, (other) => {
      if (settled[other] || !(will[other] > 0) || st.noticed[other] === 2 || time + 0.35 >= start[other]) return;
      const dx = x - st.px[other];
      const dz = z - st.pz[other];
      const square = dx * dx + dz * dz;
      if (square >= NEAR * NEAR || square < 1e-8) return;
      const d = Math.sqrt(square);
      if (dx * st.sin[other] + dz * st.cos[other] < -0.25 * d) return;
      const b = people[other].key;
      if (hash(salt, a, b, 43) >= kind.spread * (0.4 + 1.2 * people[other].character.sociability) * (1 - d / NEAR)) return;
      const t = time + 0.35 + 1.1 * hash(salt, a, b, 44);
      if (t < start[other]) { start[other] = t; st.caught[other] = 1; st.from[other] = id; st.queue.push(t, other); }
    });
  }

  /** What somebody does who noticed, or for whom it becomes dangerous. */
  function decide(st, i, time, danger) {
    const { event, kind, draw } = st;
    const f = people[i];
    const leader = f.group === null ? i : st.lead.get(f.group) ?? i;
    const near = danger ? st.near[i] : 0;
    const strolls = f.daily && daily.walking(f, time, event);
    const c = {
      figure: f.data, id: i, character: f.character, age: f.age, role: f.role, group: f.group, posture: f.posture, hands: f.hands,
      moves: f.moves || strolls, canStep: f.canStep, event, kind, caught: st.caught[i] === 1, near, fear: near * (1.3 - 0.6 * f.character.nerve),
    };
    const r = {
      event, figure: i, leader, danger, rules: [], start: time, alarm: time, first: time, end: 0, until: 0,
      near, caught: c.caught, look: danger, facing: false, priority: PRIORITY.daily, lasts: 0,
      gesture: null, wanted: null, gestureAt: 0, gestureEnd: 0, seconds: Infinity, clip: null, clipAt: Infinity, clipEnd: -Infinity, window: null,
      step: null, stepPriority: 0, ax: 0, az: 0, room: 0, turns: danger || draw(i, 15) < 0.75, quick: 0.3 + 0.55 * draw(i, 16),
      halt: false, mute: false, peak: 0, coast: 0, lean: 0, leanAt: 0, leanEnd: 0, holds: false, holdEnd: 0,
    };
    for (const [channel, own] of channels) {
      // One draw per channel; a group shares the one about halting.
      let u = draw(f.moves && own.some((rule) => rule.halt) ? leader : i, channel === 'gaze' ? 9 : 100 + (keyOf(channel) % 9973));
      for (const rule of own) {
        if ((rule.on === 'danger') !== danger) continue;
        if (rule.when && !rule.when(c)) continue;
        const weight = rule.weight === undefined ? kind[rule.name] ?? 0 : typeof rule.weight === 'function' ? rule.weight(c) : rule.weight;
        if (u >= weight) { u -= weight; continue; }
        if (apply(rule, r, c, f, draw)) {
          r.rules.push(rule);
          r.priority = Math.max(r.priority, rule.priority);
          if (rule.duration !== undefined && !rule.gesture && rule.lean === undefined) r.lasts = Math.max(r.lasts, durationOf(rule.duration, c, draw(i, 19)));
        }
        break;
      }
    }
    if (r.halt && !f.daily) {
      if (!st.halts.has(leader)) {
        const all = f.group === null ? [i] : groups.get(f.group).filter((o) => people[o].moves && st.will[o] > 0);
        st.halts.set(leader, all.every((o) => mayHalt(o, r.lasts || span(st, leader), f.group, st)));
      }
      if (!st.halts.get(leader)) { r.halt = false; r.rules = r.rules.filter((rule) => !rule.halt); }
    }
    if (!r.rules.length) return;
    if (r.step) {
      findRoom(r, st, st.claimed, draw);
      if (!(r.room > 0)) {
        // Nowhere to go: duck instead.
        r.rules = r.rules.filter((rule) => !rule.step);
        r.step = null;
        if (!r.lean) { r.lean = 0.42 * r.near; r.leanAt = time; r.leanEnd = time + 0.5; r.rules.push(named.get('flinch')); }
      }
    }
    if (r.seconds !== Infinity) r.seconds = Math.max(0.3, r.seconds);
    r.facing = r.look || r.wanted !== null;
    if (f.daily) {
      // Daily life waits; only a glance on the way does not interrupt it.
      r.holds = r.halt || r.room > 0 || r.wanted !== null || !strolls;
      r.halt = false;
      if (!r.holds) r.facing = false;
    }
    st.list.push(r);
    if (!danger) st.records[i] = r;
    retime(st, r);
    if (r.holds) daily.hold(i, r);
  }

  /** Sets when a reaction is over; again when the event ends sooner or later than it was known. */
  function retime(st, r) {
    const { draw, start } = st;
    const i = r.figure;
    if (r.danger) r.end = Math.max(st.records[i]?.end ?? 0, finish(st, i, r.start, r.lasts || 2 + 2.5 * draw(i, 23)));
    else if (r.leader === i) r.end = finish(st, i, r.start, r.lasts || span(st, i));
    else r.end = Math.max(r.start + 0.8, finish(st, r.leader, start[r.leader], r.lasts || span(st, r.leader)) + 0.6 * draw(i, 17));
    if (r.wanted) r.gestureEnd = Math.min(r.end, r.gestureAt + r.seconds);
    r.until = r.end + 1;
    // Until it is back at its place.
    if (r.holds) r.holdEnd = r.end + 1.6 + (r.room > 0 ? 1.8 + (2 * r.room) / people[i].speed : 0);
    if (r.halt) planHalt(r);
  }

  function durationOf(value, c, u) {
    if (typeof value === 'function') return value(c);
    return Array.isArray(value) ? value[0] + (value[1] - value[0]) * u : value;
  }

  /** Writes the effect of a rule into the reaction; false if the figure cannot do it. */
  function apply(rule, r, c, f, draw) {
    const at = r.start;
    if (rule.gesture) {
      const ways = each(f.profile.gestures[rule.gesture]).filter((w) => (!w.hands || f.hands) && (!w.when || w.when(c))
        && (clipOf(f, w) !== null || (w.arm && f.arm) || w.nod || w.bow));
      if (!ways.length) return false;
      const way = ways[pickWeighted(ways.map((w) => w.weight ?? 1), draw(f.id, 20))];
      r.wanted = way;
      r.clip = clipOf(f, way);
      r.gestureAt = at + (r.clip ? 0 : 0.25);
      const own = rule.duration ?? way.duration;
      r.seconds = own !== undefined ? durationOf(own, c, draw(f.id, 21)) : r.clip ? f.motions?.get(r.clip) ?? Infinity : Infinity;
    }
    if (rule.step) { r.step = rule.step; r.stepPriority = rule.priority; }
    if (rule.halt) {
      if (!f.halts || !c.moves) return false;
      r.halt = true;
    }
    if (rule.gaze) r.look = true;
    if (rule.lean) {
      r.lean = rule.lean * (rule.on === 'danger' ? r.near : 1);
      r.leanAt = at;
      r.leanEnd = at + (rule.duration === undefined ? 0.5 : durationOf(rule.duration, c, draw(f.id, 22)));
    }
    return true;
  }

  /** Direction and free distance for a step away from the danger. */
  function findRoom(r, { px, pz, grid }, claimed, draw) {
    const i = r.figure;
    const f = people[i];
    const { body } = f.profile;
    const t = r.alarm;
    locate(r.event, t, spot);
    const [ex, , ez] = spot;
    let ax = px[i] - ex;
    let az = pz[i] - ez;
    if (r.step === 'aside') {
      // Out of its way, to the side where one already stands.
      locate(r.event, t - 0.1, spot);
      const vx = ex - spot[0];
      const vz = ez - spot[2];
      const v = Math.hypot(vx, vz);
      if (v > 1e-3) {
        const side = vz * ax - vx * az >= 0 ? 1 : -1;
        ax = (vz / v) * side;
        az = (-vx / v) * side;
      }
    }
    const l = Math.hypot(ax, az);
    const straight = l > 1e-3 ? Math.atan2(ax, az) : f.heading + Math.PI;
    const wanted = (body.step[0] + (body.step[1] - body.step[0]) * r.near) * (0.8 + 0.4 * draw(i, 17));
    const wide = body.room;
    let best = 0;
    for (const bend of [0, 0.5, -0.5, 1, -1]) {
      const a = straight + bend;
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      let free = wanted;
      const meet = (x, z) => {
        const along = (x - px[i]) * dx + (z - pz[i]) * dz;
        const aside = Math.abs((x - px[i]) * dz - (z - pz[i]) * dx);
        if (along > 0 && aside < wide) free = Math.min(free, along - Math.sqrt(wide * wide - aside * aside));
      };
      grid.each(px[i], pz[i], wanted + wide + 0.1, (o) => { if (o !== i) meet(px[o], pz[o]); });
      claimed.each(px[i], pz[i], wanted + wide + 1.1, (c) => {
        // Others move as well: keep clear of their whole way.
        for (let k = 0; k <= 4; k++) meet(c[0] + (c[2] - c[0]) * k / 4, c[1] + (c[3] - c[1]) * k / 4);
      });
      if (accept) for (let s = 0.25; s <= free; s += 0.25) if (!accept(px[i] + dx * s, pz[i] + dz * s, i)) { free = s - 0.25; break; }
      if (free > best + 0.15) { best = free; r.ax = dx; r.az = dz; }
      if (best > wanted * 0.8) break;
    }
    if (best < Math.min(0.3, wanted)) return;
    r.room = best;
    // One entry per part of the way, so that it is found from every side.
    const way = [px[i], pz[i], px[i] + r.ax * best, pz[i] + r.az * best];
    for (let s = 0; s <= 2; s++) claimed.add(px[i] + (r.ax * best * s) / 2, pz[i] + (r.az * best * s) / 2, way);
  }

  /** Nobody halts in front of others who follow close behind. */
  function mayHalt(i, seconds, group, { px, pz, face, grid }) {
    const f = people[i];
    if (!f.halts) return false;
    const way = f.speed * seconds + 0.8;
    const sin = Math.sin(face[i]);
    const cos = Math.cos(face[i]);
    let free = true;
    grid.each(px[i], pz[i], Math.min(way, 14), (o) => {
      if (o === i || !people[o].moves || (group !== null && people[o].group === group)) return;
      const dx = px[o] - px[i];
      const dz = pz[o] - pz[i];
      const back = -(dx * sin + dz * cos);
      if (back > -0.3 && back < way && Math.abs(dx * cos - dz * sin) < 0.6 && Math.cos(face[o] - face[i]) > 0) free = false;
    });
    return free;
  }

  return {
    run,
    /** Everything about an event, however late. */
    complete(event, events) {
      run(event, events, 1e9);
      return event.state.list;
    },
    retime(event) { for (const r of event.state.list) retime(event.state, r); },
  };
}
