export const TURN = Math.PI * 2;
export const clamp = (x, low, high) => (x < low ? low : x > high ? high : x);
export const nearTurn = (a) => a - Math.round(a / TURN) * TURN;

const before = (a, b) => a.time < b.time || (a.time === b.time && a.id < b.id);

/** Small binary heap of figure numbers ordered by time. */
export class Queue {
  constructor() { this.items = []; }

  push(time, id) {
    const a = this.items;
    let i = a.push({ time, id }) - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!before(a[i], a[p])) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }

  pop() {
    const a = this.items;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        let c = 2 * i + 1;
        if (c >= a.length) break;
        if (c + 1 < a.length && before(a[c + 1], a[c])) c++;
        if (!before(a[c], a[i])) break;
        [a[c], a[i]] = [a[i], a[c]];
        i = c;
      }
    }
    return top;
  }
}

/** Buckets of figures on the map. */
export class Grid {
  constructor(cell) { this.cell = cell; this.map = new Map(); }

  key(i, j) { return i * 1048576 + j; }

  add(x, z, value) {
    const k = this.key(Math.floor(x / this.cell), Math.floor(z / this.cell));
    const list = this.map.get(k);
    if (list) list.push(value); else this.map.set(k, [value]);
  }

  each(x, z, r, visit) {
    const c = this.cell;
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++) {
      for (let j = Math.floor((z - r) / c); j <= Math.floor((z + r) / c); j++) {
        const list = this.map.get(this.key(i, j));
        if (list) for (const v of list) visit(v);
      }
    }
  }
}

export function pointOf(p) {
  const out = Array.isArray(p) ? [...p] : [p?.x, p?.y, p?.z];
  if (out.length !== 3 || !out.every(Number.isFinite)) throw new TypeError('crowd: an event needs a position of three numbers');
  return out;
}

/** A whole number from an id or a seed, which may be a word. */
export function keyOf(value) {
  if (Number.isInteger(value)) return value;
  let h = 7;
  for (const c of String(value)) h = Math.imul(h, 31) + c.charCodeAt(0) | 0;
  return h;
}

export const length = (x, z) => Math.sqrt(x * x + z * z); // Math.hypot is many times slower
