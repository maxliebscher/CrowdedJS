import { hash, smoothstep } from '../random.js';

const LANDING = 1;
const PERCHED = 2;

/**
 * Draws the members with `createCrowd`. Clips by what they are for:
 * `{ fly, glide, perch }` in air and water, `{ walk, idle }` on the ground. The
 * flying clip is one wing beat or a few (`beats`); `pivot` is the height about
 * which the model leans, in model units.
 */
export function createSwarmMotion(swarm, { fly = 'fly', glide = null, perch = null, walk = 'walk', idle = null, beats = 1, pivot = 0 } = {}) {
  const onGround = swarm.species.medium === 'ground';
  const m = { x: 0, y: 0, z: 0, heading: 0, pitch: 0, bank: 0, beat: 0, glide: 0, walked: 0, mode: 0, age: 0 };
  return {
    clips: [...new Set((onGround ? [walk, idle] : [fly, glide, perch]).filter(Boolean))],
    moves: true,
    sample(time, out, figure, model) {
      const i = figure.member ?? figure.id;
      swarm.sample(i, m);
      out.x = m.x; out.y = m.y; out.z = m.z;
      out.heading = m.heading;
      out.mix = 0;
      if (onGround) {
        const clip = model.clip(walk);
        out.clip = walk;
        out.time = figure.phase * clip.duration + m.walked / ((clip.speed || 1) * figure.scale * figure.girth);
        if (idle && m.glide > 0.01) {
          out.clipB = idle;
          out.timeB = figure.phase * model.clip(idle).duration + time * figure.tempo;
          out.mix = m.glide;
        }
        return;
      }
      out.pitch = m.pitch;
      out.bank = m.bank;
      if (pivot) {
        // Lean about the body and not about the feet.
        const h = pivot * figure.scale;
        const up = Math.cos(m.pitch) * Math.cos(m.bank);
        const side = Math.sin(m.bank);
        const back = -Math.sin(m.pitch) * Math.cos(m.bank);
        const s = Math.sin(m.heading);
        const c = Math.cos(m.heading);
        out.x -= h * (c * side + s * back);
        out.y += h * (1 - up);
        out.z -= h * (c * back - s * side);
      }
      const clip = model.clip(fly);
      out.clip = fly;
      out.time = (m.beat * clip.duration) / beats;
      if (perch && m.mode === PERCHED) {
        out.clipB = perch;
        out.timeB = hash(11, i) * 20 + time * figure.tempo;
        out.mix = smoothstep(m.age / 0.3);
      } else if (glide && m.glide > 0.01 && m.mode !== LANDING) {
        out.clipB = glide;
        out.timeB = hash(11, i) * 20 + time;
        out.mix = m.glide;
      }
    },
  };
}

/** One figure per member, for `createCrowd({ figures })`. */
export function swarmFigures(swarm, { model, scale = 1, vary = 0.08, tint, clips = {}, figure = null } = {}) {
  const motion = createSwarmMotion(swarm, clips);
  return Array.from({ length: swarm.count }, (_, i) => ({
    model, motion, scale: scale * (1 + vary * (2 * hash(12, i) - 1)), girth: 1, tint, ...figure?.(i),
  }));
}
