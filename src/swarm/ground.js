const { sqrt, min, max, abs } = Math;

/**
 * Velocities on the ground that lead into nobody for the next moments. Every
 * neighbour and every wall allows one half of all velocities; the one closest
 * to the wish that all allow is taken (van den Berg et al. 2011,
 * https://doi.org/10.1007/978-3-642-19457-3_1). `r` is the distance to keep, `tau` how many
 * seconds ahead people look, `dt` the time in which those too close part.
 */
export function createPlanner(r, tau, dt, capacity = 48) {
  // Each half-plane: a point on its edge and the direction into the allowed side.
  const px = new Float64Array(capacity);
  const pz = new Float64Array(capacity);
  const nx = new Float64Array(capacity);
  const nz = new Float64Array(capacity);
  const soft = new Uint8Array(capacity); // may be loosened when nothing fits
  let count = 0;
  const out = new Float64Array(2);
  const wish = new Float64Array(4); // x, z, fastest, and how far soft planes are moved back
  // Numbers come in here and not as arguments, which would cost memory each time.
  const who = new Float64Array(6); // from here to somebody, relative velocity, own velocity
  const wall = new Float64Array(4); // normal, distance, and the seconds until it may be reached

  /** Closest allowed velocity to the wish. */
  function fits() {
    const wx = wish[0];
    const wz = wish[1];
    const fastest = wish[2];
    const slack = wish[3];
    let x = wx;
    let z = wz;
    const l = sqrt(x * x + z * z);
    if (l > fastest) { x *= fastest / l; z *= fastest / l; }
    for (let i = 0; i < count; i++) {
      const give = soft[i] ? slack : 0;
      const ex = px[i] - nx[i] * give;
      const ez = pz[i] - nz[i] * give;
      if ((x - ex) * nx[i] + (z - ez) * nz[i] >= -1e-9) continue;
      // On this edge, as far as the speed and the planes before allow.
      const tx = -nz[i];
      const tz = nx[i];
      const off = ex * nx[i] + ez * nz[i];
      const room = fastest * fastest - off * off;
      if (room < 0) return false;
      let low = -sqrt(room);
      let high = -low;
      for (let j = 0; j < i; j++) {
        const back = soft[j] ? slack : 0;
        const slope = tx * nx[j] + tz * nz[j];
        const lack = (px[j] - nx[j] * back - off * nx[i]) * nx[j] + (pz[j] - nz[j] * back - off * nz[i]) * nz[j];
        if (abs(slope) < 1e-9) { if (lack > 1e-9) return false; continue; }
        const t = lack / slope;
        if (slope > 0) low = max(low, t); else high = min(high, t);
        if (low > high) return false;
      }
      const t = min(high, max(low, wx * tx + wz * tz));
      x = off * nx[i] + t * tx;
      z = off * nz[i] + t * tz;
    }
    out[0] = x; out[1] = z;
    return true;
  }

  return {
    out, wish, who, wall,
    begin() { count = 0; },

    /** A wall: come closer no faster than to touch it after `wall[3]` seconds. */
    addWall() {
      if (count === capacity) return;
      const k = -wall[2] / wall[3];
      px[count] = k * wall[0]; pz[count] = k * wall[1]; nx[count] = wall[0]; nz[count] = wall[1]; soft[count++] = 0;
    },

    /** Somebody in `who`, with the relative velocity own − other, */
    addOther() {
      if (count === capacity) return;
      const dx = who[0];
      const dz = who[1];
      const vx = who[2];
      const vz = who[3];
      const d2 = dx * dx + dz * dz;
      const r2 = r * r;
      let ux;
      let uz;
      let ax;
      let az;
      if (d2 > r2) {
        const wx = vx - dx / tau;
        const wz = vz - dz / tau;
        const w2 = wx * wx + wz * wz;
        const dot = wx * dx + wz * dz;
        if (dot < 0 && dot * dot > r2 * w2) {
          const w = sqrt(w2) || 1e-9;
          ax = wx / w; az = wz / w;
          ux = (r / tau - w) * ax; uz = (r / tau - w) * az;
        } else {
          // Nearest to one of the two legs of the cone.
          const leg = sqrt(d2 - r2);
          let lx;
          let lz;
          if (dx * wz - dz * wx > 0) { lx = (dx * leg - dz * r) / d2; lz = (dx * r + dz * leg) / d2; ax = -lz; az = lx; }
          else { lx = (dx * leg + dz * r) / d2; lz = (-dx * r + dz * leg) / d2; ax = lz; az = -lx; }
          const k = vx * lx + vz * lz;
          ux = k * lx - vx; uz = k * lz - vz;
        }
      } else {
        // Already too close: apart within a few steps.
        const wx = vx - dx / dt;
        const wz = vz - dz / dt;
        const w = sqrt(wx * wx + wz * wz) || 1e-9;
        ax = wx / w; az = wz / w;
        ux = (r / dt - w) * ax; uz = (r / dt - w) * az;
      }
      px[count] = who[4] + ux / 2; pz[count] = who[5] + uz / 2; nx[count] = ax; nz[count] = az; soft[count++] = 1;
    },

    /** The velocity for `wish` in `out`. */
    solve() {
      wish[3] = 0;
      if (fits()) return;
      // Too crowded for everybody's half: loosen all evenly, as little as works.
      let low = 0;
      let high = 0.5;
      for (wish[3] = high; high < 16 && !fits(); wish[3] = high) { low = high; high *= 2; }
      for (let i = 0; i < 6; i++) {
        const mid = (low + high) / 2;
        wish[3] = mid;
        if (fits()) high = mid; else low = mid;
      }
      wish[3] = high;
      if (!fits()) out[0] = out[1] = 0;
    },
  };
}
