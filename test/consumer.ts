import { AnimationClip, Mesh, PerspectiveCamera } from 'three';
import { bakeModel, createCrowd, type Crowd } from 'crowdedjs';
import { createAnswer } from 'crowdedjs/behaviour';
import { jointAngles } from 'crowdedjs/body';
import { nodeMaterials } from 'crowdedjs/nodes';
import type { PersonClip } from 'crowdedjs/people';

export function sample(mesh: Mesh, clips: AnimationClip[], clip: PersonClip): Crowd {
  const marker = bakeModel(mesh, clips);
  const crowd = createCrowd({models:{marker}, figures:[{clip}], materials:nodeMaterials()});
  return crowd.setTime(1, new PerspectiveCamera());
}
export const neutral = jointAngles(createAnswer());
