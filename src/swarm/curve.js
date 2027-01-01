/**
 * The way from a flying state onto a perch: one curve of fifth degree with
 * given place and velocity at both ends and no acceleration there. At s = 1 the
 * result is the perch itself, to the last digit. `out` holds place and velocity
 * and, on the way in, s as its last number.
 */
export function curveAt(a, o, out) {
  const s = out[6];
  const T = a[o + 12];
  const s2 = s * s;
  const s3 = s2 * s;
  const s4 = s3 * s;
  const s5 = s4 * s;
  const h5 = 10 * s3 - 15 * s4 + 6 * s5;
  const h0 = 1 - h5;
  const h1 = (s - 6 * s3 + 8 * s4 - 3 * s5) * T;
  const h4 = (-4 * s3 + 7 * s4 - 3 * s5) * T;
  const d5 = (30 * s2 - 60 * s3 + 30 * s4) / T;
  const d1 = 1 - 18 * s2 + 32 * s3 - 15 * s4;
  const d4 = -12 * s2 + 28 * s3 - 15 * s4;
  for (let k = 0; k < 3; k++) {
    const p = a[o + k];
    const v = a[o + 3 + k];
    const q = a[o + 6 + k];
    const w = a[o + 9 + k];
    out[k] = h0 * p + h1 * v + h5 * q + h4 * w;
    out[3 + k] = d5 * (q - p) + d1 * v + d4 * w;
  }
}
/** Numbers per curve: place, velocity, perch, velocity there, duration, beginning. */
export const CURVE = 14;
