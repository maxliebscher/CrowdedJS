import { hash, pickWeighted, smoothstep } from '../random.js';
import { clamp, Grid, length, nearTurn } from './util.js';
import { motionOf } from './stream.js';

const TURNING = 1.3; // seconds in which everybody has turned round
const RAMP = 0.6; // seconds from standing to full pace
const FADE = 0.5; // from one clip to the next
const HALT = 0.4; // until everything stands still for a reaction
const RESUME = 0.7;
const REST = 0.7; // before setting off nobody talks any more
const GAZE = 3.6; // seconds to look at one thing

/** Way and pace of somebody who sets off, walks and halts. */
function travel(t, way, pace, out) {
  const v = Math.min(pace, way / RAMP);
  const whole = way / v + RAMP;
  if (t <= 0 || !(way > 0)) { out.way = 0; out.pace = 0; } else if (t < RAMP) { out.way = (v * t * t) / (2 * RAMP); out.pace = (v * t) / RAMP; } else if (t < whole - RAMP) { out.way = v * (t - RAMP / 2); out.pace = v; } else {
    const left = Math.max(0, whole - t);
    out.way = way - (v * left * left) / (2 * RAMP);
    out.pace = (v * left) / RAMP;
  }
  return out;
}
const lasting = (way, pace) => (way > 0 ? way / Math.min(pace, way / RAMP) + RAMP : 0);

/**
 * What people do when nothing happens. Those of a group, or one alone, form a
 * unit with a plan: a list of entries, each a rule with its time and place,
 * only added to and a function of the seed. The plan runs on a clock of its own
 * that stands still while somebody of the unit reacts, so a reaction interrupts
 * daily life and nothing is lost.
 *
 * Every unit keeps to the part of the ground that is nearer to it than to any
 * other. These parts are convex, so straight ways inside never cross.
 */
export function createDaily({ people, seed, rules, sights = [], roam = 6, accept }) {
  const units = [];
  const unitOf = new Array(people.length).fill(null);
  const shared = rules.filter((r) => !r.each);
  const single = rules.filter((r) => r.each);
  const spots = sights.map((s) => { const p = s.position ?? s; return { x: p.x ?? p[0], y: p.y ?? p[1], z: p.z ?? p[2], reach: s.reach ?? 25 }; });

  const byGroup = new Map();
  for (const f of people) {
    if (!f.daily) continue;
    const list = f.group === null ? null : byGroup.get(f.group);
    if (list) list.push(f); else { const own = [f]; units.push(own); if (f.group !== null) byGroup.set(f.group, own); }
  }
  const grid = new Grid(6);
  units.forEach((list, n) => {
    const x = list.reduce((s, f) => s + f.x, 0) / list.length;
    const z = list.reduce((s, f) => s + f.z, 0) / list.length;
    const members = list.map((f, i) => ({ f, i, ox: f.x - x, oz: f.z - z, r: length(f.x - x, f.z - z), a: Math.atan2(f.x - x, f.z - z) }));
    const unit = units[n] = {
      key: list[0].key, x, z, members, radius: Math.max(...members.map((m) => m.r)) + 0.3,
      pace: Math.min(...list.map((f) => f.speed)) * 0.85, fixed: list.some((f) => f.posture !== 'stand' || f.walk === null || !(f.speed > 0)),
      roam: Math.min(...list.map((f) => f.roam ?? roam)), walls: null, plan: [], holds: [], kept: 0, at: NaN, now: 0, rate: 1,
    };
    members.forEach((m) => { unitOf[m.f.id] = { unit, m }; });
    grid.add(x, z, unit);
  });
  for (const f of people) if (!f.daily && !f.moves) grid.add(f.x, f.z, { x: f.x, z: f.z, radius: 0.3 });

  // ---------------------------------------------------------------- the ground

  /** Half-planes round the ground of a unit, for its centre. */
  function wallsOf(unit) {
    if (unit.walls) return unit.walls;
    unit.walls = [];
    grid.each(unit.x, unit.z, 2 * unit.roam + 8, (o) => {
      if (o === unit) return;
      const dx = o.x - unit.x;
      const dz = o.z - unit.z;
      const d = length(dx, dz);
      const room = (d - unit.radius - o.radius) / 2;
      if (room > unit.roam + 3) return;
      if (d < 1e-3) unit.walls.push([1, 0, -1]); else unit.walls.push([dx / d, dz / d, room]);
    });
    return unit.walls;
  }

  /** Free metres round a unit that stands there. */
  function slack(unit, x, z) {
    let free = Infinity;
    for (const [nx, nz, room] of wallsOf(unit)) free = Math.min(free, room - (x - unit.x) * nx - (z - unit.z) * nz);
    return free;
  }

  function open(unit, x, z, r) {
    if (!accept) return true;
    if (!accept(x, z, unit.members[0].f.id)) return false;
    for (let k = 0; k < 6; k++) if (!accept(x + r * Math.sin(k), z + r * Math.cos(k), unit.members[0].f.id)) return false;
    return true;
  }

  /** Somewhere else to stand, with a free straight way. */
  function nextPlace(unit, k, from) {
    for (let n = 0; n < 8; n++) {
      const r = unit.roam * Math.sqrt(hash(seed, unit.key, k * 16 + n, 61));
      const a = hash(seed, unit.key, k * 16 + n, 62) * Math.PI * 2;
      const x = unit.x + r * Math.sin(a);
      const z = unit.z + r * Math.cos(a);
      const way = length(x - from.x, z - from.z);
      if (way < 1.2 || slack(unit, x, z) < 0.05) continue;
      let free = true;
      for (let s = 0; free && s <= way; s += 0.5) free = open(unit, from.x + ((x - from.x) * s) / way, from.z + ((z - from.z) * s) / way, unit.radius);
      if (free && open(unit, x, z, unit.radius)) return { x, z, way };
    }
    return null;
  }

  // ---------------------------------------------------------------- the plan

  function contextOf(unit, m, near) {
    const { f } = m;
    return {
      figure: f.data, id: f.id, character: f.character, age: f.age, role: f.role, group: f.group, posture: f.posture, hands: f.hands,
      size: unit.members.length, sights: near, moves: !unit.fixed,
    };
  }

  function choose(own, c, f, u) {
    const fit = own.filter((r) => (!r.when || r.when(c)) && !(r.move && !c.moves));
    const weights = fit.map((r) => (r.weight === undefined ? f.profile.daily[r.name] ?? 0 : typeof r.weight === 'function' ? r.weight(c) : r.weight));
    return weights.some((w) => w > 0) ? fit[pickWeighted(weights, u)] : null;
  }

  const seconds = (rule, c, u) => {
    const { duration = [10, 30] } = rule ?? {};
    if (typeof duration === 'function') return duration(c);
    return Array.isArray(duration) ? duration[0] + (duration[1] - duration[0]) * u : duration;
  };

  function extend(unit) {
    const k = unit.plan.length;
    const before = unit.plan[k - 1] ?? null;
    const place = before ?? unit;
    const { f } = unit.members[0];
    const near = spots.filter((s) => length(s.x - place.x, s.z - place.z) < s.reach);
    const c = contextOf(unit, unit.members[0], near.length);
    const rule = choose(shared, c, f, hash(seed, unit.key, k, 51));
    const stay = Math.max(3, seconds(rule, c, hash(seed, unit.key, k, 52)));
    const e = { k, rule, at: 0, x: place.x, z: place.z, fromX: place.x, fromZ: place.z, way: 0, travel: 0, stand: 0, end: 0, heading: 0, sight: null, faces: null, talk: null, legs: null };
    if (before) {
      e.at = before.end;
      const next = rule?.move && !unit.fixed ? nextPlace(unit, k, place) : null;
      if (next) {
        e.x = next.x; e.z = next.z; e.way = next.way;
        e.travel = lasting(next.way, unit.pace);
        e.heading = Math.atan2(e.x - e.fromX, e.z - e.fromZ);
      }
      e.stand = e.at + (e.way ? 2 * TURNING + e.travel : TURNING);
      e.end = e.stand + stay;
    } else {
      // Life has been going on for a while when the scene begins.
      e.at = e.stand = -hash(seed, unit.key, 0, 53) * stay * 0.8;
      e.end = e.at + stay;
    }
    if (rule?.view && near.length) e.sight = near[Math.floor(hash(seed, unit.key, k, 54) * near.length)];
    e.faces = unit.members.map((m) => {
      if (m.f.posture !== 'stand' || unit.fixed) return m.f.heading;
      if (e.sight) return Math.atan2(e.sight.x - e.x - m.ox, e.sight.z - e.z - m.oz) + (hash(seed, m.f.key, k, 55) - 0.5) * 0.4;
      if (m.r > 0.15) return Math.atan2(-m.ox, -m.oz) + (hash(seed, m.f.key, k, 55) - 0.5) * 0.5;
      return !before ? m.f.heading : e.way ? e.heading + (hash(seed, m.f.key, k, 55) - 0.5) * 2.4 : before.faces[m.i] + (hash(seed, m.f.key, k, 55) - 0.5) * 1.2;
    });
    unit.plan.push(e);
    return e;
  }

  function entryAt(unit, u) {
    const { plan } = unit;
    let e = plan[plan.length - 1] ?? extend(unit);
    while (e.end <= u) e = extend(unit);
    if (u >= e.at || !e.k) return e;
    let low = 0;
    let high = e.k;
    while (low < high) { const mid = (low + high + 1) >> 1; if (plan[mid].at <= u) low = mid; else high = mid - 1; }
    return plan[low];
  }

  /** Who speaks when. Everybody who does not run about may. */
  function talkOf(unit, e) {
    if (e.talk) return e.talk;
    e.talk = [];
    const legs = legsOf(unit, e);
    const who = unit.members.filter((m) => !legs[m.i]);
    if (!e.rule?.talk || who.length < 2) return e.talk;
    const weights = who.map((m) => 0.25 + m.f.character.sociability);
    let last = null;
    for (let t = e.stand, n = 0; t < e.end - REST - 1.5; n++) {
      let m = who[pickWeighted(weights, hash(seed, unit.key, e.k * 256 + n, 56))];
      if (m === last) m = who[(who.indexOf(m) + 1) % who.length];
      last = m;
      e.talk.push({ at: t, speaker: m });
      t += 1.8 + 5 * hash(seed, unit.key, e.k * 256 + n, 57) * (0.5 + m.f.character.sociability);
    }
    return e.talk;
  }

  /** The ways of those who run round the others, as arcs in the time the unit stands. */
  function legsOf(unit, e) {
    if (e.legs) return e.legs;
    e.legs = unit.members.map(() => null);
    if (unit.fixed || !single.length || unit.members.length < 2) return e.legs;
    const free = slack(unit, e.x, e.z);
    const playing = unit.members.filter((m) => choose(single, contextOf(unit, m, 0), m.f, 0.5)?.play);
    if (playing.length === unit.members.length) playing.shift();
    const inner = Math.max(...unit.members.filter((m) => !playing.includes(m)).map((m) => m.r));
    playing.forEach((m, n) => {
      const chance = m.f.profile.daily.play ?? 0;
      const draw = (i, s) => hash(seed, m.f.key, e.k * 256 + i, s);
      const ring = Math.max(inner + 0.65, m.r) + n * 0.45;
      if (draw(0, 63) >= chance || ring > unit.radius - 0.3 + free || !open(unit, e.x, e.z, ring)) return;
      const pace = m.f.run;
      const out = [];
      const home = m.a;
      const turning = (from, to) => 0.25 + Math.abs(nearTurn(to - from)) / 5;
      const turn = 0.9; // the longest
      let t = e.stand + 1.5 * draw(0, 64);
      let a = home;
      let r = m.r;
      let h = e.faces[m.i];
      const go = (a1, r1, rest) => {
        const da = a1 - a;
        const dr = r1 - r;
        const mean = (r + r1) / 2;
        const way = Math.sqrt((da * mean) ** 2 + dr * dr);
        const at = (x, rr) => Math.atan2(dr * Math.sin(x) + rr * da * Math.cos(x), dr * Math.cos(x) - rr * da * Math.sin(x));
        const last = r1 === m.r && a1 === home + round;
        const leg = { at: t, go: 0, way, pace, arrive: 0, end: 0, a, da, r, dr, from: h, out: at(a, r), in: at(a1, r1), face: last ? e.faces[m.i] : a1 + Math.PI + 1.2 * (draw(out.length, 65) - 0.5) };
        leg.go = t + turning(h, leg.out);
        leg.arrive = leg.go + lasting(way, pace);
        leg.end = leg.arrive + turning(leg.in, leg.face);
        out.push(leg);
        t = leg.end + rest;
        a = a1; r = r1; h = leg.face;
      };
      let round = 0; // whole turns
      const back = () => (2 * Math.PI * ring) / pace + RAMP + 2 * turn + lasting(Math.max(0.3, ring - m.r), pace) + 2 * turn + 0.6;
      if (t + 2 * back() > e.end - REST) return;
      if (ring - m.r > 0.05) go(a + 0.15, ring, 0.1);
      for (let i = 1; i < 60; i++) {
        const far = (draw(i, 66) < 0.5 ? -1 : 1) * (1 + 4.5 * draw(i, 67));
        const rest = 0.3 + 2.5 * draw(i, 68) ** 2;
        if (t + 2 * turn + (Math.abs(far) * ring) / pace + RAMP + rest + back() > e.end - REST) break;
        go(a + far, ring, rest);
      }
      // Home again, the shorter way round.
      round = Math.round((a - home) / (2 * Math.PI)) * 2 * Math.PI;
      if (Math.abs(a - home - round) > 0.05) go(home + round + (ring - m.r > 0.05 ? 1e-3 : 0), ring, 0.1);
      if (ring - m.r > 0.05) go(home + round, m.r, 0);
      e.legs[m.i] = out;
    });
    return e.legs;
  }

  // ---------------------------------------------------------------- the clock

  const windows = []; // reused
  /** Times in which the unit stands still, as known from the events before `event`, or from all. */
  function windowsOf(unit, time, event) {
    let n = 0;
    for (const r of unit.holds) {
      if (r.first > time) break;
      if (event && (r.event === event || r.event.at > event.at || (r.event.at === event.at && r.event.salt > event.salt))) continue;
      const last = n ? windows[n - 1] : null;
      let begin = r.first;
      if (last && begin <= last.end) { last.end = Math.max(last.end, r.holdEnd); continue; }
      if (last) begin = Math.max(begin, last.end + RESUME);
      // Not in the middle of a change of clips: it would freeze half and half.
      begin = calm(unit, begin, begin - unit.kept - lost(n, begin));
      if (r.holdEnd <= begin + HALT) continue;
      const w = windows[n] ??= { begin: 0, end: 0 };
      w.begin = begin; w.end = r.holdEnd;
      n++;
    }
    return n;
  }

  function lost(n, time) {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const { begin, end } = windows[i];
      if (time <= begin) break;
      const x = Math.min(time, end) - begin;
      sum += x < HALT ? (x * x) / (2 * HALT) : x - HALT / 2;
      const y = Math.min(RESUME, time - end);
      if (y > 0) sum += y - (y * y) / (2 * RESUME);
    }
    return sum;
  }

  function calm(unit, time, u) {
    const e = entryAt(unit, u);
    const soon = u + HALT / 2; // the clock still gets so far
    const past = (at) => (at <= soon && u < at + FADE ? at + FADE - u : 0);
    let wait = Math.max(past(e.stand), past(e.end - REST));
    if (soon >= e.stand) for (const { at } of talkOf(unit, e)) wait = Math.max(wait, past(at));
    return time + wait;
  }

  const clock = { now: 0, rate: 1 };
  function clockOf(unit, time, event) {
    if (!unit.holds.length) { clock.now = time - unit.kept; clock.rate = 1; return clock; }
    if (!event && unit.at === time) { clock.now = unit.now; clock.rate = unit.rate; return clock; }
    const n = windowsOf(unit, time, event);
    clock.now = time - unit.kept - lost(n, time);
    clock.rate = 1;
    if (n && time > windows[n - 1].begin) {
      const { begin, end } = windows[n - 1];
      clock.rate = time < end ? Math.max(0, 1 - (time - begin) / HALT) : Math.min(1, (time - end) / RESUME);
    }
    if (!event) { unit.at = time; unit.now = clock.now; unit.rate = clock.rate; }
    return clock;
  }

  // ---------------------------------------------------------------- one moment

  const step = { way: 0, pace: 0 };
  const body = { x: 0, z: 0, heading: 0, feet: 0, pace: 0, spin: 0, runs: false };

  function turnBetween(from, to, t, whole) {
    const x = clamp(t / whole, 0, 1);
    const d = nearTurn(to - from);
    body.heading = from + d * smoothstep(x);
    body.spin = Math.abs((d * 6 * x * (1 - x)) / whole);
    body.feet += Math.abs(d) * smoothstep(x) * 0.22;
  }

  /** Each in the own time within the span that all have for it. */
  function turnInTime(m, k, from, to, t) {
    const own = Math.min(TURNING, 0.35 + Math.abs(nearTurn(to - from)) / 3.3);
    turnBetween(from, to, t - (TURNING - own) * hash(seed, m.f.key, k, 58), own);
  }

  /** Place, heading and feet of a member at a time of the unit's clock. */
  function bodyAt(unit, m, e, u) {
    body.feet = body.pace = body.spin = 0;
    body.runs = false;
    const { x, z } = e;
    if (u >= e.stand) {
      body.x = x + m.ox; body.z = z + m.oz;
      body.heading = e.faces[m.i];
      if (u >= e.end || !single.length) return;
      const legs = legsOf(unit, e)[m.i];
      if (!legs || u < legs[0].at) return;
      let i = legs.length - 1;
      while (legs[i].at > u) i--;
      const l = legs[i];
      travel(u - l.go, l.way, l.pace, step);
      const s = l.way ? step.way / l.way : 1;
      const a = l.a + l.da * s;
      const r = l.r + l.dr * s;
      body.x = x + r * Math.sin(a); body.z = z + r * Math.cos(a);
      body.runs = true;
      if (u < l.go) turnBetween(l.from, l.out, u - l.at, l.go - l.at);
      else if (u < l.arrive) body.heading = Math.atan2(l.dr * Math.sin(a) + r * l.da * Math.cos(a), l.dr * Math.cos(a) - r * l.da * Math.sin(a));
      else turnBetween(l.in, l.face, u - l.arrive, l.end - l.arrive);
      body.feet += step.way;
      body.pace = step.pace;
      return;
    }
    const before = unit.plan[e.k - 1];
    const from = before.faces[m.i];
    if (!e.way) {
      body.x = x + m.ox; body.z = z + m.oz;
      turnInTime(m, e.k, from, e.faces[m.i], u - e.at);
      return;
    }
    travel(u - e.at - TURNING, e.way, unit.pace, step);
    const s = step.way / e.way;
    body.x = e.fromX + (x - e.fromX) * s + m.ox; body.z = e.fromZ + (z - e.fromZ) * s + m.oz;
    body.heading = e.heading;
    if (u < e.at + TURNING) turnInTime(m, e.k, from, e.heading, u - e.at);
    else if (u > e.at + TURNING + e.travel) turnInTime(m, e.k, e.heading, e.faces[m.i], u - e.at - TURNING - e.travel);
    body.feet += step.way;
    body.pace = step.pace;
  }

  const turnOf = (talk, u) => { let i = talk.length - 1; while (i > 0 && talk[i].at > u) i--; return i; };
  const clipFor = (f, name) => (f.clips[name] === undefined ? f.clips[name] = motionOf(f, name) ?? motionOf(f, 'idle') : f.clips[name]);

  const at = { x: 0, y: 0, z: 0 };
  /** Direction from a figure to a point, in the figure's own space. */
  function angleTo(place, heading, eye, p, out) {
    const dx = p.x - place.x;
    const dz = p.z - place.z;
    out.yaw = nearTurn(Math.atan2(dx, dz) - heading);
    out.pitch = Math.atan2(p.y - place.y - eye, Math.max(0.2, length(dx, dz)));
    return out;
  }
  const a0 = { yaw: 0, pitch: 0 };
  const a1 = { yaw: 0, pitch: 0 };
  function partner(unit, talk, i, m) {
    const { speaker } = talk[Math.max(0, i)];
    if (speaker !== m) return speaker;
    const others = unit.members.length - 1;
    return unit.members[(m.i + 1 + Math.floor(hash(seed, m.f.key, i, 59) * others)) % (others + 1)];
  }

  return {
    get any() { return units.length > 0; },
    of: (id) => unitOf[id] !== null,

    /** Where the figure is, without any reaction of its own but with the halts of its unit. */
    place(f, time, out, event = null) {
      const { unit, m } = unitOf[f.id];
      const u = clockOf(unit, time, event).now;
      bodyAt(unit, m, entryAt(unit, u), u);
      out.x = body.x; out.z = body.z; out.heading = body.heading;
      return out;
    },

    /** Is it on its way at this moment? */
    walking(f, time, event) {
      const { unit, m } = unitOf[f.id];
      const { now, rate } = clockOf(unit, time, event);
      bodyAt(unit, m, entryAt(unit, now), now);
      return body.pace * rate > 0.15;
    },

    /** Place and clips: two at most, `clipB` over `clip` with the share `mix`. */
    pose(f, time, out) {
      const { unit, m } = unitOf[f.id];
      const { now: u, rate } = clockOf(unit, time, null);
      const e = entryAt(unit, u);
      bodyAt(unit, m, e, u);
      out.x = body.x; out.z = body.z; out.heading = body.heading;
      const busy = clamp((body.pace * rate) / ((body.runs ? f.run : f.speed) * 0.45) + Math.max(0, body.spin * rate - 0.15) * 0.25, 0, 1);
      out.still = rate === 0;
      out.clip = clipFor(f, 'idle');
      out.time = out.timeB = time;
      out.clipB = null;
      out.mix = 0;
      out.stepping = false;
      if (busy > 0 && f.walk) {
        const run = body.runs && motionOf(f, 'run');
        out.clipB = run || f.walk;
        out.timeB = body.feet / (run ? f.run : f.speed);
        out.mix = busy;
        out.stepping = true;
        return out;
      }
      if (u < e.stand || body.runs) return out;
      const talk = talkOf(unit, e);
      let now = out.clip;
      let before = now;
      let since = Infinity;
      if (talk.length) {
        const role = (i) => (i < 0 ? out.clip : clipFor(f, talk[i].speaker === m ? 'talk' : 'listen'));
        const i = turnOf(talk, u);
        if (u > e.end - REST) { before = role(i); since = u - e.end + REST; } else { now = role(i); before = role(i - 1); since = u - talk[i].at; }
      } else if (!legsOf(unit, e)[m.i]) {
        const own = clipFor(f, e.rule?.view ? 'view' : 'wait');
        if (u > e.end - REST) { before = own; since = u - e.end + REST; } else { now = own; since = u - e.stand; }
      }
      if (now !== before && since < FADE) {
        out.clip = before; out.clipB = now; out.mix = smoothstep(since / FADE);
      } else out.clip = now;
      return out;
    },

    /** Where the eyes go when nothing else draws them. */
    gaze(f, time, place, heading, out) {
      const { unit, m } = unitOf[f.id];
      const { now: u } = clockOf(unit, time, null);
      const e = entryAt(unit, u);
      if (u < e.stand) return;
      const legs = legsOf(unit, e)[m.i];
      if (legs) return;
      const talk = talkOf(unit, e);
      const first = e.k ? smoothstep((u - e.stand) / 0.8) : 1;
      let weight = 0.85 * first * smoothstep((e.end - u) / 0.6);
      if (!(weight > 0)) return;
      const { profile: { body: own } } = f;
      const reach = (a) => 1 - smoothstep((Math.abs(a.yaw) - own.side - 0.2) / 0.8);
      /** From one thing to the next; what is behind is let go. */
      const blend = (x) => {
        const w = reach(a0) + (reach(a1) - reach(a0)) * x;
        const from = clamp(a0.yaw, -own.side, own.side);
        a1.yaw = from + (clamp(a1.yaw, -own.side, own.side) - from) * x;
        a1.pitch = a0.pitch + (a1.pitch - a0.pitch) * x;
        return w;
      };
      let part = 1;
      let nod = 0;
      if (talk.length) {
        const i = turnOf(talk, u);
        const x = smoothstep((u - talk[i].at - 0.1 - 0.5 * hash(seed, f.key, i, 60)) / 0.5);
        const to = (o, a) => {
          bodyAt(unit, o, e, u);
          at.x = body.x; at.y = place.y + o.f.eye * 0.98 + o.f.y - f.y; at.z = body.z;
          return angleTo(place, heading, f.eye, at, a);
        };
        to(partner(unit, talk, i, m), a1);
        if (x < 1 && i > 0) {
          to(partner(unit, talk, i - 1, m), a0);
          part = blend(x);
        } else part = reach(a1);
        if (talk[i].speaker !== m && hash(seed, f.key, e.k * 256 + i, 69) < 0.5) {
          const since = (u - talk[i].at - 1) / 1.2;
          if (since > 0 && since < 1) nod = 0.16 * Math.sin(since * Math.PI * 2) ** 2;
        }
      } else {
        const t = (u - e.stand) / GAZE + hash(seed, f.key, e.k, 70);
        const k = Math.floor(t);
        const look = (n, a) => {
          const u1 = hash(seed, f.key, e.k * 256 + n, 71);
          const u2 = hash(seed, f.key, e.k * 256 + n, 72);
          if (e.sight && u1 < 0.75) { angleTo(place, heading, f.eye, e.sight, a); a.yaw += (u2 - 0.5) * 0.25; } else {
            a.yaw = u1 > 0.6 && !e.sight ? 0 : (u2 - 0.5) * 2.2;
            a.pitch = (hash(seed, f.key, e.k * 256 + n, 73) - 0.55) * 0.35;
          }
        };
        look(k, a1);
        const x = smoothstep(((t - k) * GAZE) / 0.6);
        if (x < 1) { look(k - 1, a0); part = blend(x); } else part = reach(a1);
      }
      weight *= part;
      out.look = weight;
      out.yaw = clamp(a1.yaw, -own.side, own.side);
      out.pitch = clamp(a1.pitch, -own.down, own.up) - nod;
      const h = heading + out.yaw;
      out.lookX = place.x + 3 * Math.sin(h); out.lookY = place.y + f.eye + 3 * Math.tan(out.pitch); out.lookZ = place.z + 3 * Math.cos(h);
    },

    /** The unit stands still from the start of this reaction until `holdEnd`. */
    hold(id, r) {
      const { holds } = unitOf[id].unit;
      let k = holds.length;
      while (k > 0 && (holds[k - 1].first > r.first || (holds[k - 1].first === r.first && holds[k - 1].figure > r.figure))) k--;
      holds.splice(k, 0, r);
      unitOf[id].unit.at = NaN;
    },
    /** Something about the holds has changed. */
    touch(event = null) {
      for (const unit of units) {
        unit.at = NaN;
        if (event && unit.holds.length) unit.holds = unit.holds.filter((r) => r.event !== event);
      }
    },
    /** Drops events that are over; the clocks stay as they are at this time. */
    forget(gone, time) {
      for (const unit of units) {
        if (!unit.holds.some((r) => gone.has(r.event))) continue;
        const { now } = clockOf(unit, time, null);
        unit.holds = unit.holds.filter((r) => !gone.has(r.event));
        unit.at = NaN;
        unit.kept += clockOf(unit, time, null).now - now;
        unit.at = NaN;
      }
    },
    /** What the unit of a figure is about: for sound, props and tests. */
    now(id, time) {
      const own = unitOf[id];
      if (!own) return null;
      const { unit, m } = own;
      const u = clockOf(unit, time, null).now;
      const e = entryAt(unit, u);
      const walking = u < e.stand && e.way > 0;
      const talk = walking || u < e.stand ? [] : talkOf(unit, e);
      return {
        does: e.rule?.name ?? null, plays: Boolean(u >= e.stand && legsOf(unit, e)[m.i]), walking,
        speaker: talk.length && u < e.end - REST ? talk[turnOf(talk, u)].speaker.f.id : null, group: unit.members.map((o) => o.f.id),
      };
    },
  };
}
