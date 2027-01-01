import { clamp, length, nearTurn, TURN } from './util.js';
import { locate } from './events.js';

export const STEP = 1 / 15; // seconds between two states
const WIDE = 9; // numbers per state: turn, place x and z, way of the feet, share of the walk, turning speed, speed x and z, turning

/**
 * Turning round and stepping aside of one figure that stands, from the first
 * reaction until it is home again. The states are kept and only added to, so
 * they do not depend on which moments were asked for. What the figure wants is
 * read from the reactions of each moment: the one with the highest priority
 * counts, among equals the latest. New kinds of goals only need another branch.
 */
export class Walk {
  constructor(begin, place, figure, records) {
    this.begin = begin;
    this.x = place.x;
    this.z = place.z;
    this.heading = place.heading;
    this.figure = figure;
    this.records = records;
    this.states = new Float32Array(32 * WIDE);
    this.last = 0;
    this.until = Infinity;
    this.spot = [0, 0, 0];
  }

  /** Forgets what comes after a time, because an event changed then. */
  cut(time) {
    if (this.until <= time) return;
    this.last = clamp(Math.floor((time - this.begin) / STEP) + 1, 0, this.last);
    this.until = Infinity;
  }

  extend(time) {
    const target = Math.floor((time - this.begin) / STEP) + 1;
    while (this.last < target && this.until === Infinity) this.step();
  }

  goal(t) {
    let best = null;
    let level = -1;
    for (const r of this.records) {
      if (r.first > t) break;
      if (t >= r.end) continue;
      const p = r.room > 0 && t >= r.alarm ? r.stepPriority : t >= r.start && r.facing ? r.priority : -1;
      if (p >= 0 && p >= level) { best = r; level = p; }
    }
    return best;
  }

  step() {
    const { figure, spot, heading } = this;
    const { body } = figure.profile;
    let a = this.states;
    const o = this.last * WIDE;
    let yaw = a[o];
    let x = a[o + 1];
    let z = a[o + 2];
    let share = a[o + 4];
    let spin = a[o + 5];
    let vx = a[o + 6];
    let vz = a[o + 7];
    let turning = a[o + 8] > 0;
    const t = this.begin + this.last * STEP;
    const r = this.goal(t);
    if (!r && length(x, z) < 1e-3 && Math.abs(nearTurn(yaw)) < 2e-3 && share < 0.01) { this.until = t; return; }
    let want = yaw;
    let go = false;
    let fast = figure.speed * 0.9;
    let tx = 0; // the place to be
    let tz = 0;
    if (r) {
      const steps = r.room > 0 && t >= r.alarm;
      tx = steps ? r.ax * r.room : x;
      tz = steps ? r.az * r.room : z;
      locate(r.event, t, spot);
      const toward = nearTurn(Math.atan2(spot[0] - this.x - x, spot[2] - this.z - z) - heading - yaw);
      const away = steps && length(tx - x, tz - z) > 0.02;
      if (away) { go = true; fast = figure.speed * 1.15; }
      if (away && r.step === 'aside') {
        want = yaw + nearTurn(Math.atan2(tx - x, tz - z) - heading - yaw);
        go = Math.cos(want - yaw) > 0.5;
      } else {
        // Only when the eyes have to go far to the side do the feet follow.
        if (Math.abs(toward) > (r.gesture ? 0.5 : 1.15)) turning = true;
        if (Math.abs(toward) < 0.3) turning = false;
        if (turning && r.turns && r.facing) want = yaw + toward;
      }
    } else if (length(x, z) > 0.02) {
      want = yaw + nearTurn(Math.atan2(-x, -z) - heading - yaw);
      go = Math.cos(want - yaw) > 0.6;
    } else want = yaw - nearTurn(yaw);
    const left = length(tx - x, tz - z);
    const speed = go && left > 1e-6 ? Math.min(fast, Math.sqrt(4.4 * left), left / STEP) / left : 0;
    let dx = (tx - x) * speed - vx;
    let dz = (tz - z) * speed - vz;
    const change = length(dx, dz);
    if (change > 5 * STEP) { dx *= (5 * STEP) / change; dz *= (5 * STEP) / change; }
    vx += dx;
    vz += dz;
    const pace = length(vx, vz);
    // Never past the goal.
    const most = go ? left / STEP : pace;
    if (pace > most) { vx *= most / pace; vz *= most / pace; }
    let mx = vx * STEP;
    let mz = vz * STEP;
    if (!r && left <= 0.02 && left > 0) {
      const slide = Math.min(1, (0.3 * STEP) / left);
      mx = -x * slide; mz = -z * slide;
      vx = vz = 0;
    }
    x += mx;
    z += mz;
    const wanted = clamp((want - yaw) * 5, -body.turn, body.turn);
    spin += clamp(wanted - spin, -16 * STEP, 16 * STEP);
    if (Math.abs(want - yaw) < 0.004 && Math.abs(spin) < 0.06) { yaw = want; spin = 0; } else yaw += spin * STEP;
    // Facing decides whether the feet go forwards or backwards.
    const face = heading + yaw;
    const feet = a[o + 3] + mx * Math.sin(face) + mz * Math.cos(face) + Math.abs(spin) * STEP * 0.22;
    const busy = clamp(length(mx, mz) / STEP / (figure.speed * 0.45) + Math.max(0, Math.abs(spin) - 0.15) * 0.45, 0, 1);
    share += clamp(busy - share, -4 * STEP, 5 * STEP);
    const n = o + WIDE;
    if (n >= a.length) {
      a = new Float32Array(a.length * 2);
      a.set(this.states);
      this.states = a;
    }
    a[n] = yaw; a[n + 1] = x; a[n + 2] = z; a[n + 3] = feet; a[n + 4] = share; a[n + 5] = spin; a[n + 6] = vx; a[n + 7] = vz; a[n + 8] = turning ? 1 : 0;
    this.last++;
  }

  /** Writes turn, dx, dz, feet and step of a moment that `extend` has reached. */
  read(time, out) {
    if (time < this.begin || time > this.until || this.last < 1) return false;
    const at = Math.min((time - this.begin) / STEP, this.last);
    const i = Math.min(Math.floor(at), this.last - 1);
    const u = at - i;
    const a = this.states;
    const o = i * WIDE;
    const n = o + WIDE;
    out.turn = a[o] + (a[n] - a[o]) * u;
    out.dx = a[o + 1] + (a[n + 1] - a[o + 1]) * u;
    out.dz = a[o + 2] + (a[n + 2] - a[o + 2]) * u;
    out.feet = a[o + 3] + (a[n + 3] - a[o + 3]) * u;
    out.step = a[o + 4] + (a[n + 4] - a[o + 4]) * u;
    return true;
  }
}

export const shorter = (turn) => (Math.abs(turn) > TURN / 2 ? nearTurn(turn) : turn);

const EASE = 0.4; // seconds to halt
const CATCH_UP = 0.35;

/** Works out when somebody who halts is back with the group. */
export function planHalt(r) {
  const hold = Math.max(0, r.end - r.start - EASE);
  r.peak = EASE / 2 + hold; // seconds behind when setting off again
  const top = r.peak + (EASE * (1 - CATCH_UP)) / 2;
  r.coast = Math.max(0, (top - (CATCH_UP * EASE) / 2) / CATCH_UP);
  r.until = Math.max(r.until, r.start + EASE + hold + EASE + r.coast + EASE);
}

/** Seconds behind the group, and the pace in relation to it. */
export function readHalt(r, time, out) {
  let x = time - r.start;
  if (x <= 0) return;
  const hold = Math.max(0, r.end - r.start - EASE);
  let late;
  let slow;
  if (x < EASE) { late = (x * x) / (2 * EASE); slow = x / EASE; } else if ((x -= EASE) < hold) { late = EASE / 2 + x; slow = 1; } else if ((x -= hold) < EASE) {
    late = r.peak + x - ((1 + CATCH_UP) * x * x) / (2 * EASE);
    slow = 1 - ((1 + CATCH_UP) * x) / EASE;
  } else {
    late = r.peak + (EASE * (1 - CATCH_UP)) / 2;
    x -= EASE;
    if (x < r.coast) { late -= CATCH_UP * x; slow = -CATCH_UP; } else {
      x = Math.min(EASE, x - r.coast);
      late -= CATCH_UP * (r.coast + x - (x * x) / (2 * EASE));
      slow = -CATCH_UP * (1 - x / EASE);
    }
  }
  out.delay = Math.max(0, late);
  out.rate = 1 - slow;
}
