const { sqrt, min, max, abs } = Math;

/**
 * Velocities on the ground that lead into nobody for the next moments. Every
 * neighbour and every wall allows one half of all velocities; the one closest
 * to the wish that all allow is taken (van den Berg et al. 2011).
 */
export function createPlanner(capacity = 48) {
  // Each half-plane: a point on its edge and the direction into the allowed side.
  const px = new Float64Array(capacity);
  const pz = new Float64Array(capacity);
  const nx = new Float64Array(capacity);
  const nz = new Float64Array(capacity);
  const soft = new Uint8Array(capacity); // may be loosened when nothing fits
  let count = 0;
  const out = new Float64Array(2);

  function add(x, z, ax, az, loose) {
    if (count === capacity) return;
    px[count] = x; pz[count] = z; nx[count] = ax; nz[count] = az; soft[count++] = loose ? 1 : 0;
  }

  /** Closest allowed velocity to (wx, wz) within `fastest`, all soft planes moved back by `slack`. */
  function solve(wx, wz, fastest, slack) {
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
    out,
    begin() { count = 0; },

    /** A wall at distance `d` along the normal (ax, az): come closer no faster than within `tau` seconds. */
    wall(ax, az, d, tau) { add((-d / tau) * ax, (-d / tau) * az, ax, az, false); },

    /**
     * Somebody at (dx, dz) from here with the relative velocity (vx, vz) = own − other;
     * `r` is the distance to keep, (ox, oz) the own velocity.
     */
    other(dx, dz, vx, vz, r, ox, oz, tau, dt) {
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
      add(ox + ux / 2, oz + uz / 2, ax, az, true);
    },

    solve(wx, wz, fastest) {
      if (solve(wx, wz, fastest, 0)) return out;
      // Too crowded for everybody's half: loosen all evenly, as little as works.
      let low = 0;
      let high = 0.5;
      while (high < 16 && !solve(wx, wz, fastest, high)) { low = high; high *= 2; }
      for (let i = 0; i < 6; i++) {
        const mid = (low + high) / 2;
        if (solve(wx, wz, fastest, mid)) high = mid; else low = mid;
      }
      if (!solve(wx, wz, fastest, high)) out[0] = out[1] = 0;
      return out;
    },
  };
}
