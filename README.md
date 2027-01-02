<h1 align="center">CrowdedJS</h1>
<p align="center">Flocks, herds and crowds for <strong>Three.js</strong>: one animated model, drawn many times over.</p>

<p align="center">
  <a href="https://github.com/maxliebscher/CrowdedJS/stargazers"><img src="https://img.shields.io/github/stars/maxliebscher/CrowdedJS?style=flat-square&amp;labelColor=1e2433&amp;color=d9ae74" alt="GitHub stars"></a>
  <a href="https://github.com/maxliebscher/CrowdedJS/releases"><img src="https://img.shields.io/github/package-json/v/maxliebscher/CrowdedJS?style=flat-square&amp;labelColor=1e2433&amp;color=434b63&amp;label=version" alt="Version"></a>
  <a href="https://github.com/maxliebscher/CrowdedJS/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-434b63?style=flat-square&amp;labelColor=1e2433" alt="License MIT"></a>
  <a href="https://threejs.org"><img src="https://img.shields.io/badge/three.js-r185%E2%80%93r188-434b63?style=flat-square&amp;labelColor=1e2433&amp;logo=threedotjs" alt="three.js r185 to r188"></a>
  <a href="https://maxliebscher.github.io/CrowdedJS/"><img src="https://img.shields.io/badge/WebGL%202%20%2B%20WebGPU-434b63?style=flat-square&amp;labelColor=1e2433" alt="WebGL 2 and WebGPU"></a>
  <a href="https://maxliebscher.github.io/CrowdedJS/"><img src="https://img.shields.io/badge/live-demo-434b63?style=flat-square&amp;labelColor=1e2433" alt="Live demo"></a>
  <a href="https://github.com/sponsors/maxliebscher"><img src="https://img.shields.io/badge/%E2%99%A5-sponsor-d9ae74?style=flat-square&amp;labelColor=1e2433" alt="Sponsor"></a>
</p>

<p align="center">
  <a href="https://maxliebscher.github.io/CrowdedJS/"><img src="https://raw.githubusercontent.com/maxliebscher/CrowdedJS/main/docs/media/open-demo.svg" width="300" alt="Open the live demo"></a>
</p>

<p align="center">
  <a href="https://maxliebscher.github.io/CrowdedJS/promo/CrowdedJS-Launch.mp4"><picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="https://raw.githubusercontent.com/maxliebscher/CrowdedJS/main/docs/media/launch.jpg">
    <img src="https://raw.githubusercontent.com/maxliebscher/CrowdedJS/main/docs/media/launch.webp" width="100%" alt="CrowdedJS launch film. A swarm of monarch butterflies over a meadow against a low sun.">
  </picture></a>
</p>

<p align="center">
  <a href="https://maxliebscher.github.io/CrowdedJS/promo/CrowdedJS-Launch.mp4"><strong>CrowdedJS launch film · 21 seconds</strong></a><br>
  <a href="#gallery">Gallery</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#api">API</a> ·
  <a href="https://github.com/maxliebscher/CrowdedJS/blob/main/docs/API.md#webgpu">WebGPU</a> ·
  <a href="#limits">Limits</a> ·
  <a href="#licence">MIT</a>
</p>

CrowdedJS samples animation clips once, then draws many copies of the model with GPU skinning. Each copy can follow its own path, start at a different point in a clip and react to nearby movement.

## Gallery

Each image opens that view of Monarch Valley.

<p>
  <a href="https://maxliebscher.github.io/CrowdedJS/?view=meadow"><img src="https://raw.githubusercontent.com/maxliebscher/CrowdedJS/main/docs/media/view-meadow.webp" width="49%" alt="Monarchs over a flowering meadow below violet hills"></a>
  <a href="https://maxliebscher.github.io/CrowdedJS/?view=landing"><img src="https://raw.githubusercontent.com/maxliebscher/CrowdedJS/main/docs/media/view-landing.webp" width="49%" alt="A monarch lands on a daisy"></a>
  <a href="https://maxliebscher.github.io/CrowdedJS/?view=wave"><img src="https://raw.githubusercontent.com/maxliebscher/CrowdedJS/main/docs/media/view-wave.webp" width="49%" alt="A startle wave crosses the butterflies"></a>
  <a href="https://maxliebscher.github.io/CrowdedJS/?view=swarm"><img src="https://raw.githubusercontent.com/maxliebscher/CrowdedJS/main/docs/media/view-swarm.webp" width="49%" alt="Thousands of butterflies, seen from inside the swarm"></a>
  <a href="https://maxliebscher.github.io/CrowdedJS/?view=sun"><img src="https://raw.githubusercontent.com/maxliebscher/CrowdedJS/main/docs/media/view-sun.webp" width="100%" alt="The whole swarm against the low sun"></a>
</p>

The [demo](https://maxliebscher.github.io/CrowdedJS/) plays through these views. Your first input takes over: use the arrow buttons or keys, swipe along the bar, or select the title to jump to a view. **Space** pauses and a drag looks around. The four size buttons change the population from 96 to 12,000. Tap the meadow to gather the butterflies or Shift-click to scatter them. Reduced motion shows still views.

## Quick start

Use Node.js 22 or later. Three.js is the only peer dependency (`>=0.185.1 <0.189`).

```sh
npm install crowdedjs three
```

### Try it without a model file

Save this as `first.mjs` and run `node first.mjs`. It bakes a spinning marker, samples ten copies a quarter of a second into the animation and prints `10`. No browser or renderer is needed.

```js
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
```

In a checkout, run the same [example](https://github.com/maxliebscher/CrowdedJS/blob/main/example/consumer.mjs) with `node example/consumer.mjs` after `npm ci`.

### Use your own animation

Any animated glTF with skeletal or rigid transform clips can be a starting point. For example, load a bird, a grazing animal or a pedestrian with Three.js `GLTFLoader`. Use the loaded `gltf` with an existing scene, camera and WebGL renderer.

```js
import { bakeModel, createCrowd, scatter, vary } from 'crowdedjs';

const model = bakeModel(gltf.scene, gltf.animations);
const { spots } = scatter({ count: 80, radius: 25, seed: 7 });
const figures = vary(spots, { models: 'animal', seed: 7 });
const crowd = createCrowd({ models: { animal: model }, figures });
scene.add(crowd.object);

let last = -Infinity;
renderer.setAnimationLoop(ms => {
  if (ms - last < 1000 / 60 - 0.5) return;
  last = ms;
  crowd.setTime(ms / 1000, camera);
  renderer.render(scene, camera);
});
```

The first clip loops at different speeds and phases. Use `clip` on a figure to choose another clip, or `follow` to move it along a path. Pass shadow-casting lights as the third argument to `setTime` for shadow culling. When the scene closes, stop the loop, remove `crowd.object` and dispose of the crowd and model.

For WebGPU, use [node materials](https://github.com/maxliebscher/CrowdedJS/blob/main/docs/API.md#webgpu). The [API reference](https://github.com/maxliebscher/CrowdedJS/blob/main/docs/API.md) covers paths, formations, timed reactions and integration with an existing render loop. TypeScript declarations are included.

## API

| Import | What it gives you |
| --- | --- |
| `bakeModel(root, animations)` | Samples the clips of a Three.js model for GPU skinning. |
| `createCrowd({ models, figures })` | The crowd: add `crowd.object` to the scene, call `crowd.setTime(seconds, camera, lights)` before rendering. |
| `vary`, `scatter`, `camp`, `column`, `block`, `market`, `stream` | Spots and per-figure variation for placing a population. |
| `follow`, `shuffle`, `sequence`, `hold`, `pace`, `daily` | What each figure does over time. |
| `createPath`, `createLane` | Paths to walk or fly along. |
| `createBehaviour` | Who does what and when, without drawing. Also `crowdedjs/behaviour`. |
| `nodeMaterials` from `crowdedjs/nodes` | The same crowd with `WebGPURenderer`. |

The [API reference](https://github.com/maxliebscher/CrowdedJS/blob/main/docs/API.md) covers the options, formations, timed reactions and integration with an existing render loop.

## Run the demo locally

```sh
npm ci
npm run example
```

Then open [Monarch Valley](http://127.0.0.1:5320/CrowdedJS/). `npm run build` writes the standalone site to `out/CrowdedJS/`. Serve it over HTTPS or localhost. The demo tries WebGPU first and falls back to WebGL 2. The foreground is 3D and the distant mountains are a fixed panorama. The scripts in [tools/bake](https://github.com/maxliebscher/CrowdedJS/tree/main/tools/bake) generated `demo/horizon.webp` and `demo/soil.webp`.

## Limits

- Models use +Y up and +Z forward. Baked clips must fit 2,048 texture rows. Reduce the sampling rate or select fewer clips for long animations.
- Mesh parts and detail levels add draw calls. Detail levels switch immediately. Blending very different poses can narrow limbs.
- There is no morph target animation, cloth simulation or general obstacle avoidance. The demo supplies its own flight paths, separation and landing logic.
- The demo can show up to 12,000 butterflies. Each has its own flight path and wing timing. Distant wings use simpler geometry and may overlap. Capacity depends on the device and model.
- The optional `crowdedjs/people` generator is experimental and may change.

## Planned

- **Swarm behaviour in the library.** Flocking, avoiding each other and obstacles, landing and taking off again, and fleeing from a disturbance, for birds, fish, insects and people. Today this logic is part of the demo.

## Licence

[MIT license](https://github.com/maxliebscher/CrowdedJS/blob/main/LICENSE) · [Third-party notices](https://github.com/maxliebscher/CrowdedJS/blob/main/NOTICE)
