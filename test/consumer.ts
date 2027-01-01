import { AnimationClip, Mesh, PerspectiveCamera } from 'three';
import { bakeModel, createCrowd, type Crowd } from 'crowdedjs';
import { createAnswer } from 'crowdedjs/behaviour';
import { jointAngles } from 'crowdedjs/body';
import { nodeMaterials } from 'crowdedjs/nodes';
import { createSwarm, perchLine, FLYING, SPECIES, type Species, type SwarmOptions, type SwarmRecord } from 'crowdedjs/swarm';
import type { PersonClip } from 'crowdedjs/people';

export function sample(mesh: Mesh, clips: AnimationClip[], clip: PersonClip): Crowd {
  const marker = bakeModel(mesh, clips);
  const crowd = createCrowd({models:{marker}, figures:[{clip}], materials:nodeMaterials()});
  return crowd.setTime(1, new PerspectiveCamera());
}
export const neutral = jointAngles(createAnswer());

export function flock(marker: ReturnType<typeof bakeModel>): Crowd {
  const gull: Species = { ...SPECIES.bird, cruise: 9 };
  const options: SwarmOptions = {
    count: 20, species: gull, seed: 1, home: { position: [0, 20, 0], radius: 30, height: [8, 30] },
    obstacles: [{ sphere: [0, 20, 0], radius: 3 }, { box: [9, 4, 0], size: [2, 8, 2], turn: 0.3 }],
    attractors: [{ position: (time) => [time, 20, 0], strength: -1 }], ground: () => 0,
  };
  const swarm = createSwarm(options).startle({ position: [0, 20, 0], at: 1 }).land({ perches: perchLine([0, 8, 0], [9, 8, 0]), at: 2 });
  const entries: SwarmRecord[] = swarm.takeOff({ at: 9 }).record();
  const member = swarm.replay(entries).update(0.1).sample(0, {});
  const flying: boolean = swarm.state.mode[0] === FLYING && member.y > 0;
  // @ts-expect-error a misspelt option
  createSwarm({ cuont: 3 });
  return createCrowd({ models: { marker }, figures: swarm.figures({ model: 'marker', clips: { fly: 'fly' } }), seed: flying ? 1 : 2 });
}
