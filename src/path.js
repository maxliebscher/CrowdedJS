import { CatmullRomCurve3, Vector3 } from 'three';
import { hash, wrap } from './random.js';

const flat = () => 0;

/**
 * A smooth way over the ground through `[x, z]` points. Distances are measured
 * on the map, because that is what an upright walk cycle covers.
 */
export function createPath(points, { closed = false, height = flat, step = 0.25 } = {}) {
  if (points.length < (closed ? 3 : 2)) throw new Error('crowd: a path needs more points');
  const curve = new CatmullRomCurve3(points.map(([x, z]) => new Vector3(x, 0, z)), closed, 'centripetal');
  const dense = curve.getPoints(Math.max(64, points.length * 64));
  const total = [0];
  for (let i = 1; i < dense.length; i++) total.push(total[i - 1] + dense[i].distanceTo(dense[i - 1]));
  const length = total[total.length - 1];
  if (!Number.isFinite(step) || step <= 0 || !(length / step <= 1000000)) throw new RangeError('crowd: step must be finite, above 0 and give at most 1000000 path segments');
  const count = Math.max(2, Math.ceil(length / step));
  const x = new Float64Array(count + 1);
  const z = new Float64Array(count + 1);
  for (let i = 0, j = 1; i <= count; i++) {
    const s = (i / count) * length;
    while (j < dense.length - 1 && total[j] < s) j++;
    const f = (s - total[j - 1]) / (total[j] - total[j - 1] || 1);
    x[i] = dense[j - 1].x + (dense[j].x - dense[j - 1].x) * f;
    z[i] = dense[j - 1].z + (dense[j].z - dense[j - 1].z) * f;
  }
  return { closed, height, length, count, x, z };
}

/**
 * One figure's own line along a path: a sideways offset that wanders a little.
 * It knows the true distance walked, so on a bend the outer figure takes faster
 * steps, the group stays together and no foot slides.
 */
export function createLane(path, { offset = 0, wander = 0, seed = 0, id = 0 } = {}) {
  if (!path || !Number.isInteger(path.count) || path.count < 2 || path.count > 1000000) throw new RangeError('crowd: path needs 2 to 1000000 segments');
  if (!Number.isFinite(offset) || !Number.isFinite(wander)) throw new RangeError('crowd: offset and wander must be finite');
  const { count, length, closed, height } = path;
  const step = length / count;
  const at = (i, a) => (closed ? a[((i % count) + count) % count] : a[Math.min(count, Math.max(0, i))]);
  const column = () => new Float64Array(count + 1);
  const x = column();
  const y = column();
  const z = column();
  const dx = column();
  const dz = column();
  const walked = column();
  // Whole waves over the path, so a closed lane meets itself again.
  const waves = [1, 2, 3].map((k) => ({
    n: Math.max(1, Math.round((length / 26) * k * (0.7 + 0.6 * hash(seed, id, k, 1)))),
    p: hash(seed, id, k, 2) * Math.PI * 2,
    a: wander / (k + 1),
  }));
  for (let i = 0; i <= count; i++) {
    const tx = at(i + 1, path.x) - at(i - 1, path.x);
    const tz = at(i + 1, path.z) - at(i - 1, path.z);
    const l = Math.hypot(tx, tz) || 1;
    let side = offset;
    for (const w of waves) side += w.a * Math.sin((i / count) * Math.PI * 2 * w.n + w.p);
    x[i] = path.x[i] + (tz / l) * side;
    z[i] = path.z[i] - (tx / l) * side;
    y[i] = height(x[i], z[i]);
    if (i) walked[i] = walked[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]);
  }
  for (let i = 0; i <= count; i++) {
    const tx = at(i + 1, x) - at(i - 1, x);
    const tz = at(i + 1, z) - at(i - 1, z);
    const l = Math.hypot(tx, tz) || 1;
    dx[i] = tx / l;
    dz[i] = tz / l;
  }
  const lap = walked[count];
  return {
    path, length, walkedLength: lap,
    /** Place at distance `s` along the path; `walked` is the distance on this lane. */
    sample(s, out = {}) {
      let laps = 0;
      if (closed) {
        const r = wrap(s, length);
        laps = Math.round((s - r) / length);
        s = r;
      }
      const inside = Math.min(length, Math.max(0, s));
      const f = inside / step;
      const i = Math.min(count - 1, Math.floor(f));
      const u = f - i;
      const mix = (a) => a[i] + (a[i + 1] - a[i]) * u;
      out.heading = Math.atan2(mix(dx), mix(dz));
      out.x = mix(x);
      out.y = mix(y);
      out.z = mix(z);
      out.walked = mix(walked) + laps * lap;
      // Open ends go on straight ahead.
      const over = s - inside;
      if (over !== 0) {
        out.x += Math.sin(out.heading) * over;
        out.z += Math.cos(out.heading) * over;
        out.y = height(out.x, out.z);
        out.walked += over;
      }
      return out;
    },
  };
}
