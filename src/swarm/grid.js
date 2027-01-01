const { floor, imul } = Math;
const LIMIT = 1023; // ten bits per axis; far apart cells may share a key and are told apart by distance

/**
 * Members sorted into cells by counting, copied into cell order so that
 * neighbours lie together in memory. Built anew for every step.
 */
export function createGrid(count, cell, flat = false) {
  let size = 64;
  while (size < count * 2) size *= 2;
  const mask = size - 1;
  const start = new Int32Array(size + 1);
  const keyOf = new Int32Array(count);
  const bucketOf = new Int32Array(count);
  const order = new Int32Array(count); // sorted place -> member
  const keys = new Int32Array(count);
  const X = new Float64Array(count);
  const Y = new Float64Array(count);
  const Z = new Float64Array(count);
  const K = 16;
  const near = new Int32Array(K); // sorted places of the nearest, closest first
  const far = new Float64Array(K); // their squared distances

  const pack = (i, j, k) => ((i & LIMIT) << 20) | ((j & LIMIT) << 10) | (k & LIMIT);
  const bucket = (key) => { const h = imul(key ^ (key >>> 15), 0x2c1b3c6d); return (h ^ (h >>> 13)) & mask; };

  let pairs = new Int32Array(count * 8);
  const grid = {
    order, X, Y, Z, near, far, size: cell, pairCount: 0,
    get pairs() { return pairs; },

    build(x, y, z) {
      start.fill(0);
      for (let i = 0; i < count; i++) {
        const key = pack(floor(x[i] / cell), flat ? 0 : floor(y[i] / cell), floor(z[i] / cell));
        const b = bucket(key);
        keyOf[i] = key;
        bucketOf[i] = b;
        start[b + 1]++;
      }
      for (let b = 0; b < size; b++) start[b + 1] += start[b];
      for (let i = count - 1; i >= 0; i--) {
        const s = --start[bucketOf[i] + 1];
        order[s] = i;
        keys[s] = keyOf[i];
        X[s] = x[i]; Y[s] = y[i]; Z[s] = z[i];
      }
      // Every entry has moved down to the beginning of its own bucket.
      for (let b = 0; b < size; b++) start[b] = start[b + 1];
      start[size] = count;
      grid.pairCount = 0;
    },

    /**
     * The `k` nearest of the member at the sorted place `s`, looked for in the
     * cells around it and, if those are empty, one ring further. Notes every
     * pair closer than `touch` once. Returns how many were found.
     */
    nearest(s, k, sight, touch) {
      const x = X[s];
      const y = Y[s];
      const z = Z[s];
      const ci = floor(x / cell);
      const cj = flat ? 0 : floor(y / cell);
      const ck = floor(z / cell);
      let found = 0;
      let limit = sight * sight;
      for (let ring = 1; ring <= 3; ring++) {
        for (let i = -ring; i <= ring; i++) {
          for (let j = flat ? 0 : -ring; j <= (flat ? 0 : ring); j++) {
            for (let m = -ring; m <= ring; m++) {
              if (ring > 1 && i > -ring && i < ring && (flat || (j > -ring && j < ring)) && m > -ring && m < ring) { m = ring - 1; continue; }
              const key = pack(ci + i, cj + j, ck + m);
              const b = bucket(key);
              for (let q = start[b], end = start[b + 1]; q < end; q++) {
                if (keys[q] !== key || q === s) continue;
                const dx = X[q] - x;
                const dy = Y[q] - y;
                const dz = Z[q] - z;
                const d = dx * dx + dy * dy + dz * dz;
                if (d < touch && q > s) {
                  if (2 * grid.pairCount + 2 > pairs.length) { const more = new Int32Array(pairs.length * 2); more.set(pairs); pairs = more; }
                  pairs[2 * grid.pairCount] = order[s];
                  pairs[2 * grid.pairCount++ + 1] = order[q];
                }
                if (d >= limit) continue;
                let at = found < k ? found++ : k - 1;
                while (at > 0 && far[at - 1] > d) { far[at] = far[at - 1]; near[at] = near[at - 1]; at--; }
                far[at] = d;
                near[at] = q;
                if (found === k) limit = far[k - 1];
              }
            }
          }
        }
        if (found >= k || ring * cell >= sight) break;
      }
      return found;
    },
  };
  return grid;
}
