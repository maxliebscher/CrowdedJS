import { hash, pickWeighted, smoothstep, wrap } from './random.js';

// A motion is `sample(time, out, figure, model)`. It names one or two clips with
// their clip times and may move the figure. It must depend on its arguments only.

const local = (clip, figure, time) => figure.phase * clip.duration + time * figure.tempo;

/** Play one clip. */
export function hold(clip) {
  return {
    clips: [clip],
    moves: false,
    sample(time, out, figure, model) {
      out.clip = clip;
      out.time = local(model.clip(clip), figure, time);
      out.mix = 0;
    },
  };
}

/**
 * Clips at given times: `[{ at: 0, clip: 'idle' }, { at: 4, clip: 'cheer', fade: 0.4 }]`.
 * A clip that does not loop starts at its beginning, the others keep their own phase.
 * `delay` shifts the whole plan, so a reaction can run through a crowd.
 *
 * What is planned by hand wins: automatic reactions rest during a step, unless
 * the step or the whole plan has `react: true` (or a share between 0 and 1).
 */
export function sequence(steps, { delay = 0, react = 0 } = {}) {
  if (!steps.length) throw new Error('crowd: an empty sequence');
  const plan = steps.map((s) => ({ fade: 0.35, react, ...s })).sort((a, b) => a.at - b.at);
  const clipTime = (step, time, figure, model) => {
    const clip = model.clip(step.clip);
    return clip.loop ? local(clip, figure, time) : (time - step.at) * figure.tempo;
  };
  return {
    clips: plan.map((s) => s.clip),
    moves: false,
    sample(time, out, figure, model) {
      const t = time - delay;
      let i = plan.length - 1;
      while (i > 0 && plan[i].at > t) i--;
      const now = plan[i];
      const before = plan[i - 1];
      out.clip = now.clip;
      out.time = clipTime(now, t, figure, model);
      out.mix = 0;
      out.react = Number(now.react);
      if (!before) return;
      // Never reach back over more than one change.
      const fade = Math.min(now.fade, (plan[i + 1]?.at ?? Infinity) - now.at);
      const share = fade > 0 ? (t - now.at) / fade : 1;
      if (share < 1) {
        out.clipB = before.clip;
        out.timeB = clipTime(before, t, figure, model);
        out.mix = 1 - smoothstep(share);
        out.react += (Number(before.react) - out.react) * out.mix;
      }
    },
  };
}

/**
 * Endless change between clips, each figure in its own rhythm.
 * `clips` is a list or a map of weights, `every` the shortest and longest stay.
 */
export function shuffle(clips, { every = [4, 11], fade = 0.6, seed = 0 } = {}) {
  const names = Array.isArray(clips) ? clips : Object.keys(clips);
  const weights = Array.isArray(clips) ? clips.map(() => 1) : Object.values(clips);
  const choice = (id, slot) => names[pickWeighted(weights, hash(seed, id, slot, 11))];
  const mean = (every[0] + every[1]) / 2;
  const spread = (every[1] - every[0]) / 2 / mean;
  if (!(every[0] > 0) || spread < 0) throw new Error('crowd: shuffle needs every: [shortest, longest]');
  return {
    clips: names,
    moves: false,
    sample(time, out, figure, model) {
      const id = figure.id;
      const begins = (slot) => (slot + (hash(seed, id, slot, 13) - 0.5) * spread) * mean;
      const moved = time + hash(seed, id, 0, 14) * 1000;
      let slot = Math.floor(moved / mean);
      if (moved < begins(slot)) slot--;
      else if (moved >= begins(slot + 1)) slot++;
      const now = choice(id, slot);
      const before = choice(id, slot - 1);
      const since = moved - begins(slot);
      out.clip = now;
      out.time = local(model.clip(now), figure, time);
      out.mix = 0;
      if (now !== before && since < fade) {
        out.clipB = before;
        out.timeB = local(model.clip(before), figure, time);
        out.mix = 1 - smoothstep(since / fade);
      }
    },
  };
}

/**
 * Daily life: standing in groups and talking, strolling, looking at things,
 * waiting, children running about. What happens is up to the rules and the
 * profile in the `reactions` of the crowd. Members of a group need a `group`.
 */
export function daily() {
  return {
    clips: [], moves: false, daily: true,
    sample(time, out, figure, model) { figure.life(time, out, model); },
  };
}

/**
 * Distance over time for a group that sets off and halts:
 * `[{ at: 0, speed: 0 }, { at: 3, speed: 1.4, ease: 1 }, { at: 9, speed: 0 }]`.
 * Each entry changes the speed evenly over `ease` seconds. Use it as `travel`.
 */
export function pace(steps) {
  const plan = steps.map((s) => ({ ease: 1, ...s })).sort((a, b) => a.at - b.at);
  if (!plan.length) throw new Error('crowd: an empty pace');
  const knots = [];
  let d = 0;
  plan.forEach((step, i) => {
    const before = plan[i - 1];
    const ease = i ? Math.max(1e-3, step.ease) : 0;
    if (before && step.at < before.at + (i > 1 ? before.ease : 0)) throw new Error('crowd: a change of pace starts before the last one ended');
    const from = before ? before.speed : step.speed;
    if (i) d += from * (step.at - knots[knots.length - 1].t);
    knots.push({ t: step.at, d, from, to: step.speed, ease });
    if (i) {
      d += ((from + step.speed) / 2) * ease;
      knots.push({ t: step.at + ease, d, from: step.speed, to: step.speed, ease: 0 });
    }
  });
  return (time) => {
    let i = knots.length - 1;
    while (i > 0 && knots[i].t > time) i--;
    const { t, d: start, from, to, ease } = knots[i];
    const x = time - t;
    return start + from * x + (ease ? ((to - from) * x * x) / (2 * ease) : 0);
  };
}

/**
 * Walk along a lane. The clip runs on the distance walked and not on time, so
 * feet hold their ground at any speed.
 *
 * `travel(time)` gives the distance covered by the whole group; without it the
 * group walks at `speed`, or at the speed of the clip. `idle` is blended in
 * while the group stands.
 */
export function follow(lane, { clip = 'walk', idle = null, start = 0, speed = null, travel = null, sway = 0, end = 'walk', seed = 0 } = {}) {
  const open = !lane.path.closed;
  if (!['walk', 'stop', 'wrap'].includes(end)) throw new Error('crowd: end is "walk", "stop" or "wrap"');
  return {
    clips: idle ? [clip, idle] : [clip],
    moves: true,
    sample(time, out, figure, model) {
      const walk = model.clip(clip);
      const natural = walk.speed * figure.scale * figure.girth;
      if (!(natural > 0)) throw new Error(`crowd: clip "${clip}" has no ground speed; give it one: bakeModel(…, { clips: { ${clip}: { speed: 1.4 } } })`);
      const cruise = speed ?? walk.speed;
      const distance = travel ?? ((t) => t * cruise);
      const phase = hash(seed, figure.id, 0, 21) * Math.PI * 2;
      const place = (t) => {
        const d = distance(t);
        // Falling back and catching up, driven by distance: whoever stands, stands.
        return start + d + sway * (Math.sin(d * 0.21 + phase) + 0.5 * Math.sin(d * 0.083 + phase * 2.7));
      };
      // Who stopped to look is behind the group by "delay" and catches up at "rate".
      const { delay = 0, rate = 1 } = figure;
      const own = time - delay;
      const rest = idle ?? (rate < 1 ? figure.rest : null);
      let s = place(own);
      let arriving = 1;
      if (open && end === 'stop') {
        // Slows down over the last steps; the clip slows with the distance.
        const soft = 0.22 * natural;
        const left = (lane.length - s) / soft;
        arriving = 1 / (1 + Math.exp(-left));
        s = lane.length - soft * (left > 40 ? left : Math.log1p(Math.exp(left)));
      } else if (open && end === 'wrap') s = wrap(s, lane.length);
      lane.sample(s, out);
      out.clip = clip;
      out.time = figure.phase * walk.duration + out.walked / natural;
      out.mix = 0;
      if (rest) {
        const h = 0.2;
        const moving = (rate * Math.abs(distance(own + h) - distance(own - h))) / (2 * h);
        out.mix = 1 - smoothstep((moving * arriving) / (natural * 0.4));
        out.clipB = rest;
        out.timeB = local(model.clip(rest), figure, time);
      }
    },
  };
}
