import { AnimationClip, BoxGeometry, Group, Mesh, NumberKeyframeTrack } from 'three';
import { bakeModel, createCrowd } from 'crowdedjs';

const root = new Group();
const marker = new Mesh(new BoxGeometry(1, 0.4, 0.2));
marker.name = 'marker';
root.add(marker);
const turn = new NumberKeyframeTrack('marker.rotation[y]', [0, 1], [0, 2 * Math.PI]);
const model = bakeModel(root, [new AnimationClip('spin', 1, [turn])], { lods: false });
const figures = Array.from({ length: 10 }, (_, i) => ({ position: [2 * i, 0, 0] }));
const crowd = createCrowd({ models: { marker: model }, figures });
crowd.setTime(0.25);
console.log(crowd.stats.visible);
crowd.dispose();
model.dispose();
marker.geometry.dispose();
marker.material.dispose();
