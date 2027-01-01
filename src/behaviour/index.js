// Who does what and when. No drawing and no three.js: plain numbers in, plain
// numbers out, also in Node and in a worker.
//
// A decision is made when its moment comes and never uses anything that
// happens later. So the same inputs and time give the same answer after any
// jump, and an event may also arrive while the scene runs.

import { hash, smoothstep } from '../random.js';
import { describe, locate, makeEvent } from './events.js';
import { DAILY, KINDS, mergeProfile, NEUTRAL, PRIORITY, RULES } from './rules.js';
import { createDaily } from './daily.js';
import { createStream, motionOf } from './stream.js';
import { clamp, keyOf, nearTurn, TURN } from './util.js';
import { readHalt, shorter, STEP, Walk } from './walk.js';

export { DAILY, KINDS, mergeProfile, NEUTRAL, PRIORITY, RULES };
export { jointAngles } from '../body/angles.js';

const FADE = 0.35; // of a gesture that is a clip
const LAG = 0.4; // seconds the head takes to follow something very near
const LAGS = 9;
const LAG_FROM = 5; // metres

/** Name → seconds of a clip that ends, Infinity for one that loops. Null: whatever is asked for exists. */
function motionTable(motions) {
  if (!motions) return null;
  if (motions instanceof Map) return motions;
  if (motions instanceof Set || Array.isArray(motions)) return new Map([...motions].map((name) => [name, Infinity]));
  return new Map(Object.entries(motions).map(([name, seconds]) => [name, typeof seconds === 'number' ? seconds : Infinity]));
}

function makeFigure(raw, id, seed, profiles) {
  const profile = raw.profile ? profiles[raw.profile] : profiles.default;
  if (!profile) throw new Error(`crowd: figure ${id} wants unknown profile "${raw.profile}"`);
  const key = keyOf(raw.seed ?? id);
  const p = raw.position ?? [raw.x ?? 0, raw.y ?? 0, raw.z ?? 0];
  const moves = raw.moves ?? raw.posture === 'walk';
  const f = {
    id, key, data: raw.data ?? raw, profile, motions: motionTable(raw.motions),
    x: p.x ?? p[0], y: p.y ?? p[1], z: p.z ?? p[2], heading: raw.heading ?? 0, place: raw.place ?? null,
    moves, posture: raw.posture ?? (moves ? 'walk' : 'stand'), eye: raw.eye ?? 1.6, speed: raw.speed ?? 1.3,
    hands: raw.hands ?? true, arm: raw.arm ?? true, halts: raw.halts ?? true,
    age: raw.age, role: raw.role, group: raw.group ?? null, react: raw.react ?? 1, held: null,
    character: {
      attention: raw.character?.attention ?? hash(seed, key, 4),
      nerve: raw.character?.nerve ?? hash(seed, key, 5),
      sociability: raw.character?.sociability ?? hash(seed, key, 6),
    },
    daily: raw.daily ?? false, roam: raw.roam, run: 0, roams: false, clips: {},
    walk: null, canStep: false, slot: -1, away: false, awayFrom: 0.5, awayFor: 0.5,
    inner: Math.cos(profile.body.view[0]), outer: profile.body.view[1] >= Math.PI ? -2 : Math.cos(profile.body.view[1]), danger: 1,
    // How this body does it: share of the upper body, lean to the side, rhythm.
    bend: 0.35 + (hash(seed, key, 8) - 0.5) * profile.body.vary * 0.5, tilt: (hash(seed, key, 9) - 0.5) * profile.body.vary, beat: hash(seed, key, 10),
  };
  f.danger = 0.6 + 0.8 * (1 - f.character.nerve);
  f.walk = motionOf(f, 'walk');
  if (moves || f.place) f.daily = false;
  f.roams = moves || f.daily;
  f.run = raw.run ?? f.speed * 1.9;
  f.canStep = !moves && f.posture === 'stand' && f.walk !== null && f.speed > 0;
  return f;
}

/** An answer to fill; keep one and hand it in again. */
export function createAnswer() {
  return {
    active: false, react: 1, priority: PRIORITY.daily,
    delay: 0, rate: 1, pause: 0,
    motion: null, motionTime: 0, share: 0, gesture: null, stepping: false,
    turn: 0, dx: 0, dz: 0,
    look: 0, yaw: 0, pitch: 0, lookX: 0, lookY: 0, lookZ: 0,
    arm: 0, armX: 0, armY: 0, armZ: 0, lean: 0, roll: 0, bend: 0.35,
    feet: 0, step: 0,
  };
}

function clearAnswer(out) {
  out.active = false;
  out.react = 1;
  out.priority = PRIORITY.daily;
  out.delay = 0;
  out.rate = 1;
  out.pause = 0;
  clearPose(out);
}

function clearPose(out) {
  out.motion = out.gesture = null;
  out.stepping = false;
  out.motionTime = out.share = out.turn = out.dx = out.dz = out.look = out.yaw = out.pitch = 0;
  out.lookX = out.lookY = out.lookZ = out.arm = out.armX = out.armY = out.armZ = out.lean = out.roll = out.feet = out.step = 0;
  out.bend = 0.35;
}

/**
 * Decides for any number of figures, one included.
 *
 * `settled(figure, time)`, for renderers that can blend only two clips: the
 * earliest time from `time` on at which the figure's own motion is not blending.
 */
export function createBehaviour({
  figures, seed = 0, profile = {}, profiles = {}, kinds = {}, rules = [], accept = null, settled = null, amount = 1, live = false, daily = null,
} = {}) {
  if (!Array.isArray(figures)) throw new TypeError('crowd: createBehaviour needs figures');
  const base = mergeProfile(NEUTRAL, profile);
  const book = { default: base };
  for (const [name, own] of Object.entries(profiles)) book[name] = mergeProfile(base, own);
  const table = {};
  for (const name of new Set([...Object.keys(KINDS), ...Object.keys(kinds)])) table[name] = { ...KINDS.noise, ...KINDS[name], ...kinds[name] };
  // A rule of the host replaces the one with its name.
  const named = new Map([...RULES, ...DAILY].map((r) => [r.name, r]));
  for (const rule of rules) named.set(rule.name, { ...named.get(rule.name), ...rule });
  const channels = new Map();
  for (const rule of named.values()) {
    if (rule.on === 'daily') continue;
    if (!rule.channel || !['notice', 'danger'].includes(rule.on)) throw new Error(`crowd: rule "${rule.name}" needs a channel, and on: 'notice' or 'danger'; or on: 'daily'`);
    const priority = rule.priority ?? PRIORITY.reaction;
    if (!channels.has(rule.channel)) channels.set(rule.channel, []);
    channels.get(rule.channel).push({ ...rule, priority });
  }
  for (const own of channels.values()) own.sort((a, b) => b.priority - a.priority);

  const people = figures.map((raw, id) => makeFigure(daily && raw.daily === undefined ? { ...raw, daily: true, data: raw.data ?? raw } : raw, id, seed, book));
  const count = people.length;
  const groups = new Map();
  for (const f of people) {
    if (f.group === null) continue;
    if (!groups.has(f.group)) groups.set(f.group, []);
    groups.get(f.group).push(f.id);
  }

  const life = createDaily({ people, seed, rules: [...named.values()].filter((r) => r.on === 'daily'), accept, ...daily });

  const kept = settled ? new Float64Array(count) : null; // pauses of events that were dropped
  const events = [];
  const reserves = [];
  const tracks = new Array(count).fill(null);
  let serial = 0;
  let frontier = -Infinity; // everything is worked out up to here
  let dirty = false; // something changed before the frontier
  let cutAt = Infinity; // earliest such change
  let latest = -Infinity;

  // ---------------------------------------------------------------- events

  const present = (time) => (live && latest > time ? latest : time);

  /** What an event brought is worked out again, with all that hangs on it. */
  function redo(event, time) {
    dirty = true;
    cutAt = Math.min(cutAt, time);
    event.state = null;
    if (life.any) life.touch(event);
    // Later ones of the kind meet people who may be tired differently, or who are elsewhere by now.
    for (const e of events) if (e.state && (life.any || e.kind === event.kind) && e.at >= event.at) { e.state = null; if (life.any) life.touch(e); }
  }

  /** Something changes from this time on: no work at all if that time has not come yet. */
  function change(event, time) {
    if (event.state && time < event.state.reached) redo(event, time);
  }

  function add(spec, now) {
    const event = makeEvent(spec, now ?? (latest > -Infinity ? latest : NaN), table, serial);
    if (events.some((e) => e.id === event.id)) throw new Error(`crowd: an event with the id ${event.id} exists`);
    if (live && latest > event.at) {
      const shift = latest - event.at;
      event.at += shift;
      if (event.keys) for (const k of event.keys) k.at += shift;
    }
    serial = Math.max(serial, Number.isInteger(event.id) ? event.id + 1 : 0);
    events.push(event);
    events.sort((a, b) => a.at - b.at || a.salt - b.salt);
    if (event.at < frontier || events.some((e) => e.state && (life.any || e.kind === event.kind) && e.at >= event.at)) redo(event, event.at);
    return {
      id: event.id,
      /** The source goes to a new place from this time on. */
      moveTo(position, time, glide = 0.15) {
        if (!event.keys) throw new Error('crowd: this event moves along its own function');
        const t = Math.max(present(time), event.at);
        const target = makeEvent({ at: 0, position }, 0, table, 0).keys[0].position;
        const start = locate(event, t, [0, 0, 0]);
        event.keys = event.keys.filter((k) => k.at < t);
        event.keys.push({ at: t, position: start }, { at: t + Math.max(1e-3, glide), position: target });
        event.moves = true;
        event.nowAt = NaN;
        change(event, t);
      },
      /** Ends an event of open duration. */
      end(time) {
        const t = present(time);
        const was = event.duration;
        event.duration = Math.max(0, t - event.at);
        event.nowAt = NaN;
        change(event, Math.min(t, event.at + was));
        if (!event.state) return;
        stream.retime(event);
        if (life.any) life.touch();
        for (const r of event.state.list.slice(0, event.state.committed)) {
          const track = tracks[r.figure];
          track.until = Infinity;
          track.done = -Infinity;
          if (r.halt && !r.mute) track.haltUntil = r.until;
          if (r.clipAt < Infinity) setClip(r);
        }
      },
      /** Takes the event back, its past included. */
      remove() {
        const i = events.indexOf(event);
        if (i < 0) return;
        events.splice(i, 1);
        if (event.state) redo(event, event.at);
      },
    };
  }

  // ---------------------------------------------------------------- figures by themselves

  const probe = { x: 0, y: 0, z: 0, heading: 0, react: 1, visible: true };

  /** Where the figure would be without any reaction. */
  function stand(f, time, event = null) {
    probe.x = f.x; probe.y = f.y; probe.z = f.z; probe.heading = f.heading; probe.react = 1; probe.visible = true;
    if (f.place) f.place(time, probe);
    else if (f.daily) life.place(f, time, probe, event);
    return probe;
  }

  /** 1: free to react, 0: set by hand. */
  function freedom(f, time) {
    let free = typeof f.react === 'function' ? Number(f.react(time)) : Number(f.react);
    if (f.held) for (const h of f.held) free *= 1 - smoothstep((time - h.from) / h.fade) * (1 - smoothstep((time - h.to) / h.fade));
    return clamp(free, 0, 1);
  }

  const stream = createStream({ people, groups, table, channels, named, seed, amount, accept, stand, freedom, daily: life });

  /** Where an event is now; asked for by many figures at the same time. */
  function whereIs(event, time) {
    if (event.nowAt !== time) { locate(event, time, event.now); event.nowAt = time; }
    return event.now;
  }

  /** Hands the reactions that have begun over to their figures, in order. */
  function commit(fresh) {
    fresh.sort((a, b) => a.first - b.first || a.event.at - b.event.at || a.event.salt - b.event.salt || a.figure - b.figure || a.danger - b.danger);
    for (const r of fresh) {
      const { profile: own } = people[r.figure];
      r.gesture = null;
      r.clipAt = Infinity;
      r.clipEnd = -Infinity;
      r.window = null;
      if (r.wanted) {
        const { name } = r.wanted;
        let limit = own.limits[name] ?? Infinity;
        if (limit < 1) limit = Math.ceil(limit * count);
        let others = busy.get(name);
        if (!others) busy.set(name, others = []);
        let n = 0;
        if (limit < Infinity) {
          for (let k = others.length - 1; k >= 0; k--) if (others[k].gestureEnd + 0.4 <= r.first) others.splice(k, 1); else n++;
        }
        if (n < limit) { r.gesture = r.wanted; if (limit < Infinity) others.push(r); }
      }
      const track = tracks[r.figure] ??= { records: [], walks: [], windows: [], clips: [], next: 0, nextClip: 0, kept: kept?.[r.figure] ?? 0, from: r.first, done: -Infinity, until: Infinity, old: past?.[r.figure]?.walks ?? null, haltUntil: -Infinity };
      track.until = Infinity;
      track.done = -Infinity;
      if (r.halt) {
        // One halt at a time: what comes during another keeps to looking.
        r.mute = r.start < track.haltUntil;
        if (!r.mute) track.haltUntil = r.until;
      }
      track.records.push(r);
      if (r.gesture && r.clip) {
        let k = track.clips.length;
        while (k > track.nextClip && track.clips[k - 1].gestureAt > r.gestureAt) k--;
        track.clips.splice(k, 0, r);
      }
    }
  }

  const busy = new Map(); // gesture with a limit → who makes it
  const fresh = []; // reused
  let past = null; // tracks before a change

  /** Works everything out up to a time. While time runs, that is a little for every picture. */
  function plan(time) {
    if (!dirty && time <= frontier) return;
    if (dirty) {
      past = tracks.slice();
      tracks.fill(null);
      busy.clear();
      for (const track of past) if (track) for (const w of track.walks) w.cut(cutAt);
      for (const e of events) if (e.state) e.state.committed = 0;
      time = Math.max(time, frontier);
    }
    frontier = time;
    for (const event of events) {
      if (event.at > time) break;
      stream.run(event, events, time);
      const { state } = event;
      while (state.committed < state.list.length && state.list[state.committed].first <= time) fresh.push(state.list[state.committed++]);
    }
    if (fresh.length) commit(fresh);
    fresh.length = 0;
    dirty = false;
    cutAt = Infinity;
    past = null;
  }

  // ---------------------------------------------------------------- one moment

  /** Seconds until `time` in which a clip of ours was shown instead of the figure's own motion. */
  function paused(track, time) {
    let sum = track.kept;
    let cover = -Infinity;
    for (const w of track.windows) {
      const a = Math.max(w.begin, cover);
      const b = Math.min(w.until, time);
      if (b > a) sum += b - a;
      cover = Math.max(cover, w.until);
    }
    return sum;
  }

  /** When one of our clips may begin: not while the figure's own motion blends. */
  function free(track, f, time) {
    if (!settled) return time;
    for (const w of track.windows) if (time >= w.begin && time < w.until) return time;
    if (f.daily) return calmFrom(f, time);
    const pause = paused(track, time);
    return Math.max(time, settled(f.id, time - pause) + pause);
  }

  const own = { x: 0, z: 0, heading: 0, clip: null, time: 0, clipB: null, timeB: 0, mix: 0, stepping: false, still: false };
  /** The same for daily life, which stands still by itself for a reaction. */
  function calmFrom(f, time) {
    for (let k = 0; k < 40; k++) if (life.pose(f, time + k * 0.05, own).still) return time + k * 0.05;
    return time;
  }

  function addWindow(track, w) {
    track.windows.push(w);
    track.windows.sort((a, b) => a.begin - b.begin);
  }

  function setClip(r) {
    r.clipEnd = Math.min(r.end, r.clipAt + r.seconds - FADE);
    if (r.window) r.window.until = r.clipEnd + FADE;
  }

  /** Works out everything about a figure up to a time. */
  function advance(track, f, time) {
    if (time < track.done) return;
    const { records, walks, clips } = track;
    for (;;) {
      const r = records[track.next];
      const c = clips[track.nextClip];
      const a = r ? r.first : Infinity;
      const b = c ? c.gestureAt : Infinity;
      if (Math.min(a, b) > time) break;
      let walk = walks[walks.length - 1];
      if (a <= b) {
        track.next++;
        if (!f.canStep || !(r.facing || r.room > 0)) continue;
        walk?.extend(a);
        if (walk && walk.until >= a) continue;
        const begin = free(track, f, a);
        walk = track.old?.find((w) => w.begin === begin);
        if (walk) walk.records = records; else walk = new Walk(begin, stand(f, begin), f, records);
        walks.push(walk);
        if (settled) addWindow(track, walk);
      } else {
        track.nextClip++;
        walk?.extend(b);
        c.clipAt = free(track, f, b);
        if (settled) c.window = { begin: c.clipAt, until: c.clipAt };
        setClip(c);
        if (settled) addWindow(track, c.window);
      }
    }
    const walk = walks[walks.length - 1];
    walk?.extend(time);
    // Nothing to do until then, unless something new is handed over.
    track.done = Math.min(records[track.next]?.first ?? Infinity, clips[track.nextClip]?.gestureAt ?? Infinity, walk?.until === Infinity ? walk.begin + walk.last * STEP : Infinity);
    if (track.next < records.length || track.nextClip < clips.length || walk?.until === Infinity) return;
    let until = walk?.until ?? -Infinity;
    for (const r of records) until = Math.max(until, r.until, r.clipEnd + FADE, r.leanEnd + 1.6);
    track.until = until;
  }

  /** Is anything going on at this moment? Between two reactions the figure is by itself. */
  function occupied(track, time) {
    const { walks, records } = track;
    for (let i = walks.length - 1; i >= 0; i--) if (time >= walks[i].begin && time <= walks[i].until) return true;
    for (let i = records.length - 1; i >= 0; i--) {
      const r = records[i];
      if (r.first > time) continue;
      if (time <= r.until || time <= r.clipEnd + FADE || time <= r.leanEnd + 1.6) return true;
    }
    return false;
  }

  /**
   * First half of an answer, before the figure is placed: how many seconds it
   * is behind on its way, and for how long its own changes of motion were held.
   * False if nothing is to be done.
   */
  function steer(id, time, out) {
    if (time > latest) latest = time;
    if (dirty || time > frontier) plan(time);
    const track = tracks[id];
    const f = people[id];
    if (!track || time < track.from) {
      if (out.active || out.pause || f.daily) clearAnswer(out);
      if (kept && !f.daily) out.pause = kept[id];
      return f.daily;
    }
    clearAnswer(out);
    if (time <= track.until) advance(track, f, time);
    if (settled && !f.daily) out.pause = paused(track, time);
    if (time > track.until || !occupied(track, time)) return f.daily;
    for (const r of track.records) if (r.halt && !r.mute && time < r.until) readHalt(r, time, out);
    out.active = true;
    return true;
  }

  /** Second half: everything else, for the place where the figure is now. */
  function answer(id, time, place, out) {
    clearPose(out);
    const track = tracks[id];
    const f = people[id];
    const { body } = f.profile;
    const react = clamp(place.react ?? 1, 0, 1) * freedom(f, time);
    out.react = react;
    if (!(react > 0)) return out;

    if (out.active) for (const w of track.walks) if (w.read(time, out)) break;
    // Where a plan by hand takes over, the figure is led back to it.
    if (react < 1) { out.turn = nearTurn(out.turn) * react; out.dx *= react; out.dz *= react; out.step *= react; }
    const heading = place.heading + out.turn;
    const x = place.x + out.dx;
    const y = place.y + f.eye;
    const z = place.z + out.dz;
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    if (f.daily) { spot3.x = x; spot3.y = place.y; spot3.z = z; life.gaze(f, time, spot3, heading, out); }
    let clip = null;
    let clipShare = 0;
    let clipTime = 0;
    let strongest = 0;
    let nod = 0;
    if (out.active) for (const r of track.records) {
      if (r.first > time) break;
      if (time > r.end + 1 && time > r.leanEnd + 1.6) continue;
      out.priority = Math.max(out.priority, r.priority);
      if (r.lean) {
        const v = time - r.leanAt;
        if (v > 0) out.lean = Math.max(out.lean, smoothstep(v / 0.18) * (1 - smoothstep((time - r.leanEnd) / 1.6)) * r.lean * react);
      }
      const { gesture } = r;
      if (gesture && r.clip) {
        const share = smoothstep((time - r.clipAt) / FADE) * (1 - smoothstep((time - r.clipEnd) / FADE)) * react;
        if (share > clipShare) { clip = r; clipShare = share; clipTime = time - r.clipAt; }
      }
      const on = smoothstep((time - r.start) / r.quick) * (1 - smoothstep((time - r.end) / 0.9)) * react;
      const byBody = gesture && !r.clip;
      if (!(on > 0) && !byBody) continue;
      const spot = whereIs(r.event, time);
      const dx = spot[0] - x;
      const dy = spot[1] - y;
      const dz = spot[2] - z;
      const side = Math.atan2(dx * cos - dz * sin, dx * sin + dz * cos); // left is positive
      const up = Math.atan2(dy, Math.sqrt(dx * dx + dz * dz));
      if (r.look && on > 0) {
        // Straight behind there is no better side: let go instead of whipping round.
        eyes.yaw = clamp(side, -body.side, body.side);
        eyes.pitch = clamp(up, -body.down, body.up);
        eyes.reach = 1 - smoothstep((Math.abs(side) - body.side - 0.4) / 0.8);
        if (r.event.moves) follow(r.event, time, x, y, z, heading, body, dx * dx + dy * dy + dz * dz);
        const w = on * eyes.reach * (r.danger ? 1 : 1 - glance(f, body, time - r.start));
        const sum = 1 - (1 - out.look) * (1 - w);
        if (sum > 0) {
          const part = w / sum;
          out.yaw += (eyes.yaw - out.yaw) * part;
          out.pitch += (eyes.pitch - out.pitch) * part;
          out.look = sum;
        }
        if (w >= strongest) { strongest = w; out.lookX = spot[0]; out.lookY = spot[1]; out.lookZ = spot[2]; }
      }
      if (!gesture || r.clip) continue;
      const since = time - r.gestureAt;
      const late = smoothstep(since / 0.55) * (1 - smoothstep((time - r.gestureEnd + 0.5) / 0.9)) * react;
      if (!(late > 0)) continue;
      out.gesture = gesture.name;
      if (gesture.bow) out.lean = Math.max(out.lean, gesture.bow * late);
      if (gesture.nod) nod = Math.max(nod, gesture.nod * Math.sin((since * TURN) / 1.3) ** 2 * late);
      if (!gesture.arm) continue;
      let ax;
      let ay;
      let az;
      if (gesture.arm === 'point') {
        const a = clamp(side, -1.7, 0.8);
        const b = clamp(up, -0.5, 1.2);
        ax = Math.sin(a) * Math.cos(b); ay = Math.sin(b); az = Math.cos(a) * Math.cos(b);
      } else {
        ax = -0.5 + 0.3 * Math.sin((time - r.start) * (8 + 2.5 * r.quick) + hash(seed, f.key, 7) * TURN);
        ay = 1; az = 0.3;
      }
      const l = Math.sqrt(ax * ax + ay * ay + az * az);
      const sum = 1 - (1 - out.arm) * (1 - late);
      const part = late / sum;
      out.armX += (ax / l - out.armX) * part;
      out.armY += (ay / l - out.armY) * part;
      out.armZ += (az / l - out.armZ) * part;
      out.arm = sum;
    }
    if (out.arm > 0) {
      const l = Math.sqrt(out.armX ** 2 + out.armY ** 2 + out.armZ ** 2) || 1;
      out.armX /= l; out.armY /= l; out.armZ /= l;
    }
    out.pitch -= nod * out.look;
    out.bend = f.bend;
    // Weight on one leg, and now and then on the other.
    out.roll = out.look * f.tilt * 0.12 * (0.5 + smoothstep(0.5 + 1.6 * Math.sin(time * (0.35 + 0.3 * f.beat) + f.beat * 40)));
    // One clip at a time, from one to the other only through the figure's own motion.
    const g = clipShare * (1 - out.step);
    if (out.step > g) {
      out.motion = f.walk;
      out.motionTime = out.feet / f.speed;
      out.share = out.step - g;
      out.stepping = true;
    } else if (g > out.step) {
      out.motion = clip.clip;
      out.motionTime = clipTime;
      out.share = g - out.step;
      out.gesture = clip.gesture.name;
    }
    out.turn = shorter(out.turn);
    return out;
  }

  const eyes = { yaw: 0, pitch: 0, reach: 0 };
  const past3 = [0, 0, 0];
  /** What flies by closely is faster than any neck: the head follows the mean of the last moments. */
  function follow(event, time, x, y, z, heading, body, square) {
    const share = 1 - smoothstep((Math.sqrt(square) - LAG_FROM) / 4);
    if (!(share > 0)) return;
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    let yaw = 0;
    let pitch = 0;
    let reach = 0;
    for (let k = 0; k < LAGS; k++) {
      locate(event, time - (k * LAG) / (LAGS - 1), past3);
      const dx = past3[0] - x;
      const dz = past3[2] - z;
      const side = Math.atan2(dx * cos - dz * sin, dx * sin + dz * cos);
      const w = 1 - smoothstep((Math.abs(side) - body.side - 0.4) / 0.8);
      const part = k ? (k === LAGS - 1 ? 0.5 : 1) : 0.5;
      // The side it was lost on counts less than the one where it is seen.
      yaw += clamp(side, -body.side, body.side) * (w + 0.01) * part;
      pitch += clamp(Math.atan2(past3[1] - y, Math.sqrt(dx * dx + dz * dz)), -body.down, body.up) * (w + 0.01) * part;
      reach += w * part;
    }
    const sum = reach + 0.01 * (LAGS - 1);
    eyes.yaw += (yaw / sum - eyes.yaw) * share;
    eyes.pitch += (pitch / sum - eyes.pitch) * share;
    eyes.reach += (reach / (LAGS - 1) - eyes.reach) * share;
  }

  /** 0 to 1: how far the eyes have left the event for a moment. */
  function glance(f, body, since) {
    since -= 1.4;
    if (!(body.glance > 0) || since < 0) return 0;
    const long = 2 + 2.4 * f.beat;
    const slot = Math.floor(since / long);
    if (f.slot !== slot) {
      // Drawn once per slot and kept.
      f.slot = slot;
      f.away = hash(seed, f.key, slot, 11) < body.glance;
      f.awayFrom = 0.4 * hash(seed, f.key, slot, 12);
      f.awayFor = 0.4 + 0.5 * hash(seed, f.key, slot, 13);
    }
    if (!f.away) return 0;
    const x = since - slot * long;
    const from = f.awayFrom;
    const stay = f.awayFor;
    return 0.85 * smoothstep((x - from) / 0.3) * (1 - smoothstep((x - from - 0.3 - stay) / 0.35));
  }

  const spot3 = { x: 0, y: 0, z: 0 };
  const place = { x: 0, y: 0, z: 0, heading: 0, react: 1, visible: true };

  const timeline = {
    /** Adds an event; without `at` it happens at the latest time asked for. */
    add,
    /** Drops events whose reactions were over before this time; all without one. */
    clear(before = Infinity) {
      const upTo = before === Infinity ? latest : before;
      plan(Math.max(upTo, frontier));
      const pauseOf = (i) => { const t = tracks[i]; if (!t) return kept[i]; advance(t, people[i], upTo); return paused(t, upTo); };
      const held = kept?.map((_, i) => pauseOf(i));
      let dropped = false;
      const gone = new Set();
      for (let i = events.length - 1; i >= 0; i--) {
        const e = events[i];
        if (before !== Infinity) {
          if (e.at + e.duration >= before) continue;
          if (stream.complete(e, events).some((r) => { const t = tracks[r.figure]; if (r.until >= before || !t) return true; advance(t, people[r.figure], before); return !t.walks.every((w) => w.until < before); })) continue;
        }
        events.splice(i, 1);
        gone.add(e);
        dropped = true;
      }
      if (!dropped) return;
      if (life.any) life.forget(gone, upTo);
      // The others keep what they brought, and the figures' own motions go on where they are.
      dirty = true;
      cutAt = Math.min(cutAt, before);
      plan(frontier);
      if (kept) held.forEach((seconds, i) => { kept[i] += seconds - pauseOf(i); if (tracks[i]) tracks[i].kept = kept[i]; });
    },
    /**
     * What the figures do about an event: for scripts, sound and tests. Works
     * the event out to its end, so do not ask for it in every picture.
     */
    reactions(id) {
      const event = events.find((e) => e.id === id);
      if (!event) return [];
      plan(Math.max(frontier, event.at));
      const all = stream.complete(event, events);
      if (all.length) plan(Math.max(frontier, all[all.length - 1].first));
      const byFigure = new Map();
      for (const r of all) {
        let entry = byFigure.get(r.figure);
        if (!entry) byFigure.set(r.figure, entry = { figure: r.figure, start: r.start, end: r.end, caught: r.caught, gesture: null, does: [] });
        entry.end = Math.max(entry.end, r.end);
        entry.gesture ??= r.gesture?.name ?? null;
        for (const rule of r.rules) if (!(rule.halt && r.mute) && !(rule.gesture && !r.gesture)) entry.does.push(rule.name);
      }
      return [...byFigure.values()];
    },
    get list() { return events.map(describe); },
  };

  return {
    events: timeline, kinds: table, figures: people, steer, answer,
    /**
     * What a figure does at a time. Fills `out` and returns true, or returns
     * false if it goes on with its own motion.
     */
    query(id, time, out) {
      if (!steer(id, time, out)) return false;
      const at = stand(people[id], time - out.delay);
      place.x = at.x; place.y = at.y; place.z = at.z; place.heading = at.heading; place.react = at.react;
      answer(id, time, place, out);
      return true;
    },
    /**
     * Daily life: place, heading and clips by itself, at most two, `clipB` over
     * `clip` with the share `mix`. False for figures without it.
     */
    life(id, time, out) {
      const f = people[id];
      if (!f.daily) return false;
      if (time > latest) latest = time;
      if (dirty || time > frontier) plan(time);
      out.y = f.y;
      life.pose(f, time, out);
      return true;
    },
    /** What a figure is about at a time: `{ does, plays, walking, speaker, group }`, or null. */
    doing(id, time) {
      if (dirty || time > frontier) plan(time);
      return life.now(id, time);
    },
    /** Sets a figure aside for a plan by hand; the automatic behaviour lets go of it. */
    reserve(id, start, end = Infinity, fade = 0.4) {
      const f = people[id];
      const entry = { figure: id, from: present(start), to: end ?? Infinity, fade };
      reserves.push(entry);
      (f.held ??= []).push(entry);
      // Who is set aside when an event begins does not notice it.
      for (const e of events) if (e.at > entry.from && e.state) redo(e, e.at);
    },
    /** Everything that was put in, as plain data. `replay` on the same figures gives the same answers. */
    record() {
      if (events.some((e) => e.path)) throw new Error('crowd: an event that moves along a function cannot be recorded; give it a list of positions');
      return { version: 1, seed, events: timeline.list, reserves: reserves.map((r) => ({ ...r })) };
    },
    replay(data) {
      if (data.version !== 1) throw new Error('crowd: unknown version of a recording');
      for (const r of data.reserves) this.reserve(r.figure, r.from, r.to, r.fade);
      for (const e of data.events) add(e, e.at);
    },
    /** Without an event nobody has to be asked. */
    get quiet() { return events.length === 0 && !life.any; },
  };
}
