// Joins the three layers for the instanced crowd: asks the behaviour, hands the
// answer to the body, and keeps what the crowd has to draw.
import { Vector3 } from 'three';
import { frameAt } from './bake.js';
import { createAnswer, createBehaviour } from './behaviour/index.js';
import { createTurns } from './body/index.js';

const EYES = 0.92; // of the height

export function createReactions(people, options, seed) {
  const { walk = 'walk', idle = 'idle', height = null, profile = {}, ...rest } = options;
  const own = { ...profile, motions: { walk, idle, ...profile.motions } };
  const raw = people.map((f) => {
    const { baked } = f.model;
    const has = (names) => [names].flat().find((name) => baked.clips.has(name) && baked.clips.get(name)) ?? null;
    const step = has(own.motions.walk);
    const moves = f.motion.moves !== false;
    f.delay = 0;
    f.rate = 1;
    f.rest = has(own.motions.idle);
    f.row = 0;
    const run = has(own.motions.run ?? 'run');
    const speed = (step && baked.clips.get(step).speed) || 0;
    const alive = f.motion.daily === true;
    return {
      ...f.traits, data: f, daily: alive, run: run && baked.clips.get(run).speed ? baked.clips.get(run).speed * f.scale * f.girth : undefined, moves, eye: EYES * baked.height * f.scale,
      position: [f.x, f.y, f.z], heading: f.heading,
      speed: (moves ? (baked.clips.get(f.motion.clips?.[0])?.speed || speed || 1.2) : speed) * f.scale * (moves ? 1 : f.girth),
      halts: Boolean(f.rest) || f.motion.clips?.length > 1,
      motions: new Map([...baked.clips.values()].map((c) => [c.name, c.loop ? Infinity : c.duration])),
      arm: (baked.joints?.arm ?? -1) >= 0,
      react: f.react, character: f.character,
      // Without the delay of an earlier reaction: this is what the figure would do by itself.
      place: alive ? null : (time, out) => sample(f, time, out),
    };
  });
  const probe = { x: 0, y: 0, z: 0, heading: 0, walked: 0, clip: '', time: 0, clipB: '', timeB: 0, mix: 0, visible: true, react: 1 };
  function sample(f, time, out) {
    const { delay, rate } = f;
    f.delay = 0;
    f.rate = 1;
    probe.x = f.x; probe.y = f.y; probe.z = f.z; probe.heading = f.heading; probe.react = f.visible ? 1 : 0; probe.visible = true;
    if (f.visible) f.motion.sample(time, probe, f, f.model.baked);
    f.delay = delay;
    f.rate = rate;
    out.x = probe.x; out.y = probe.y; out.z = probe.z; out.heading = probe.heading; out.react = probe.react;
  }

  const behaviour = createBehaviour({ ...rest, profile: own, figures: raw, seed });
  const life = { x: 0, y: 0, z: 0, heading: 0, clip: null, time: 0, clipB: null, timeB: 0, mix: 0, stepping: false };
  const clipTime = (f, baked, name, time, stepping) => f.phase * baked.clip(name).duration + time * (stepping ? 1 : f.tempo);
  for (const f of people) {
    if (!f.motion.daily) continue;
    f.life = (time, out, baked) => {
      behaviour.life(f.id, time, life);
      out.x = life.x; out.z = life.z; out.heading = life.heading;
      if (height) out.y = height(life.x, life.z);
      out.clip = life.clip ?? f.rest ?? baked.clips.keys().next().value;
      out.time = clipTime(f, baked, out.clip, time, false);
      out.mix = life.clipB ? life.mix : 0;
      if (life.clipB) { out.clipB = life.clipB; out.timeB = clipTime(f, baked, life.clipB, life.timeB, life.stepping); }
    };
  }
  const turns = createTurns(people.length);
  const answer = createAnswer();
  const frame = { a: 0, b: 0, mix: 0 };
  const stats = { reacting: 0, turned: 0 };

  const rig = { spine: new Vector3(), neck: new Vector3(), front: new Vector3(), shoulder: new Vector3(), elbow: new Vector3(), hand: new Vector3() };
  const view = { ...rig };
  const frames = new Int32Array(6);
  const shares = new Float64Array(6);

  function originOf(baked, slot, out) {
    out.set(0, 0, 0);
    for (let k = 0; k < 6; k++) {
      const w = shares[k];
      if (!w) continue;
      const o = (frames[k] * baked.bones + slot) * 3;
      out.x += baked.origins[o] * w; out.y += baked.origins[o + 1] * w; out.z += baked.origins[o + 2] * w;
    }
    return out;
  }

  function facingOf(baked, slot, front, out) {
    const m = baked.texture.image.data;
    const x = front[0];
    const y = front[1];
    const z = front[2];
    out.set(0, 0, 0);
    for (let k = 0; k < 6; k++) {
      const w = shares[k];
      if (!w) continue;
      const o = (frames[k] * baked.bones + slot) * 12;
      out.x += w * (m[o] * x + m[o + 1] * y + m[o + 2] * z);
      out.y += w * (m[o + 4] * x + m[o + 5] * y + m[o + 6] * z);
      out.z += w * (m[o + 8] * x + m[o + 9] * y + m[o + 10] * z);
    }
    return out.normalize();
  }

  return {
    texture: turns.texture, stats, behaviour,
    begin() {
      turns.begin();
      stats.reacting = stats.turned = 0;
    },
    /** Before the figure's own motion is sampled: is it to do anything, and how far is it behind? */
    steer(f, time) {
      const active = behaviour.steer(f.id, time, answer);
      f.delay = answer.delay;
      f.rate = answer.rate;
      if (answer.active) stats.reacting++;
      return active;
    },
    /** Turn and place on top of the figure's own motion. */
    move(f, time, pose) {
      behaviour.answer(f.id, time, pose, answer);
      pose.heading += answer.turn;
      if (answer.dx || answer.dz) {
        pose.x += answer.dx;
        pose.z += answer.dz;
        if (height) pose.y = height(pose.x, pose.z);
      }
    },
    /** Turns the joints of a figure that is drawn. Returns its row plus one, or 0. */
    turn(f) {
      const { baked } = f.model;
      const { joints } = baked;
      let l = 0;
      if (answer.share > 0) {
        l = answer.share;
        const clip = baked.clip(answer.motion);
        frameAt(clip, answer.motionTime + (answer.stepping ? f.phase * clip.duration : 0), frame);
      }
      frames[0] = f.a0; shares[0] = (1 - l) * (1 - f.mix) * (1 - f.am);
      frames[1] = f.a1; shares[1] = (1 - l) * (1 - f.mix) * f.am;
      frames[2] = f.b0; shares[2] = (1 - l) * f.mix * (1 - f.bm);
      frames[3] = f.b1; shares[3] = (1 - l) * f.mix * f.bm;
      frames[4] = frame.a; shares[4] = l * (1 - frame.mix);
      frames[5] = frame.b; shares[5] = l * frame.mix;
      if (joints) {
        view.spine = joints.spine >= 0 ? originOf(baked, joints.spine, rig.spine) : null;
        if (answer.look > 0) { originOf(baked, joints.neck, rig.neck); facingOf(baked, joints.head, joints.front, rig.front); }
        view.shoulder = null;
        if (answer.arm > 0 && joints.arm >= 0) {
          view.shoulder = originOf(baked, joints.arm, rig.shoulder);
          originOf(baked, joints.hand, rig.hand);
          view.elbow = joints.forearm >= 0 ? originOf(baked, joints.forearm, rig.elbow) : null;
        }
      }
      const row = turns.write(answer, joints ? view : null, l > 0.001);
      if (row) {
        if (l > 0) turns.note(row, frame.a, frame.b, frame.mix, l);
        stats.turned++;
      }
      return row;
    },
    finish: turns.finish,
    dispose: turns.dispose,
  };
}
