# CrowdedJS reference

## Use

```js
import { bakeModel, camp, column, createCrowd, createPath, follow, shuffle, vary } from 'crowdedjs';

const person = bakeModel(gltf.scene, gltf.animations, {
  clips: { idle: 'Idle_Loop', talk: 'Talk_Loop', walk: 'Walk_Loop' },
});

const height = (x, z) => terrain.heightAt(x, z);
const path = createPath([[-30, 0], [0, 8], [30, -4]], { height });
const circles = camp({ center: [0, 30], radius: 18, groups: 12, height, seed: 1 });
const march = column({ path, ranks: 20, files: 4, seed: 1 });

const crowd = createCrowd({
  models: { person },
  figures: [
    ...vary(circles.spots, { models: 'person', seed: 1, motion: () => shuffle({ idle: 2, talk: 1 }) }),
    ...vary(march.spots, { models: 'person', seed: 2, motion: (s) => follow(s.lane, { start: s.start, idle: 'idle' }) }),
  ],
});
scene.add(crowd.object);

// For every picture, before rendering:
crowd.setTime(seconds, camera, [sun]);
renderer.render(scene, camera);
```

Units are metres. Models stand on y = 0 and look along +z; `bakeModel(…, { turn: Math.PI })` turns one that looks the other way.

## WebGPU

`crowdedjs/nodes` draws the same crowd with `WebGPURenderer`, on WebGPU and on its WebGL 2 fallback. Shadows, tints and reactions included.

```js
import { nodeMaterials } from 'crowdedjs/nodes';

const crowd = createCrowd({ models, figures, materials: nodeMaterials() });
```

`three` must point to the WebGPU build, as in `demo/index.html`. `nodeMaterials({ position: (p) => … })` moves the finished vertex in TSL, `nodeMaterials({ material: (source) => … })` takes a node material of your own. Built-in mesh materials are converted.

## Models

`bakeModel(root, animations, options)` reads the model in its present pose and leaves it unchanged. Rigid meshes that hang on bones (a hat, a tool) are baked as well.

| Option | Meaning |
| --- | --- |
| `clips` | `{ name: 'Clip' }` or `{ name: { clip, loop, rootMotion, speed } }`. Bake only what you use. |
| `fps` | Positive poses per second, default 30. The baked clips must fit 2,048 bone texture rows. The shader blends between them. |
| `lods` | Distance levels `[{ below, cell }]`, `below` being the figure's share of the picture height. `false` for none. |
| `simplifier` | `MeshoptSimplifier` from `three/addons/libs/meshopt_simplifier.module.js`: much better far meshes than the built-in clustering. Await its `ready` first. |
| `lodRoots` | Your own simpler versions with the same bone names. |
| `joints` | Bone names for reactions, if yours are unusual: `{ head, neck, spine, arm, forearm, hand }`. |

**Ground speed.** `model.clip('walk').speed` is measured from the resting foot. Check it once for your clip. It is reliable for forward walking and running; give `speed` yourself for sideways steps and crawling. For clips with root motion use `rootMotion: 'strip'`.

Each stored pose uses 48 bytes per bone before texture padding.

## Experimental procedural people

`crowdedjs/people` is experimental and may change. It generates dressed figures, skeletons, clips and distance levels in code. The library and Monarch Valley work without it.

```js
import { bakePerson, clothTint, dyesFor } from 'crowdedjs/people';

const models = {
  maid: bakePerson({ costume: 'maid', seed: 1, undyed: true }),
  carrier: bakePerson({ costume: 'carrier', seed: 2, undyed: true, options: { load: 'sack' } }),
};
const crowd = createCrowd({
  models, tint: clothTint, // the tint colours the cloth, not skin, hair or linen
  figures: vary(spots, { models: ['maid', 'carrier'], tints: dyesFor(models), motion: () => shuffle({ idle: 2, talk: 1 }) }),
});
```

`createPerson(options)` gives `{ scene, animations, lodRoots, lods, height, … }` for your own `bakeModel` call; bake before you put `scene` below another object.

| Option | Meaning |
| --- | --- |
| `costume` | `gentleman`, `labourer`, `sailor`, `soldier`, `carrier`, `townswoman`, `maid`, `boy`, `girl`: northern Europe, late 18th century. `medieval-` … about 1400, `baroque-` … about 1640 and `modern-` … today; `ERAS` lists the names by time. Or your own. |
| `seed` | face, build and choice of colours |
| `options` | `soldier: { musket }`, `carrier: { load: 'basket' \| 'sack' }`, `townswoman: { shawl }`, `maid: { basket }`; `medieval-guard: { weapon: 'halberd' \| 'spear' \| 'crossbow' }`, `medieval-cleric: { order: 'friar' \| 'priest' }`, `baroque-pikeman: { weapon: 'pike' \| 'musket' }`, `baroque-cavalier: { cloak }`, `modern-man: { pack, jacket }` |
| `undyed` | leaves the main garment white, so that a `tint` is its colour. `DYES` and `dyesFor(models)` have muted shades. |
| `colors`, `skin`, `hair` | `{ coat: '#54463a' }` and so on; a soldier in blue: `{ coat: '#34435e', facings: '#8a3b30' }` |
| `height`, `build` | metres; 1 is average |
| `clips` | of `idle`, `talk`, `walk`, `carry`, `stand-look` and, only when asked for, `sit`: on a seat `SEAT` = 0.46 m high with the hips over the origin; `haul`: a walk with both hands on the shafts of a cart, which are held where `SHAFTS` says; `sow`: walking and casting seed from an apron; `ride`: astride with the seat at `SADDLE` = 1.5 m; `wash`: kneeling and rubbing cloth on a low stone 0.5 m ahead; `work`: both hands busy on a counter; `row`: seated with a pair of oars, whose place is in `ROWING` and whose angles at any second come from `oarAt`; `pole`: standing and pushing a punt with a pole over the right side, see `POLING` and `poleAt` |
| `levels` | 0 to 3 simpler versions, default 3 |

A costume is data: `{ body: 'man' \| 'woman' \| 'child', colors, pieces: [['breeches'], ['coat', { hem: 0.6 }], …], tint: ['coat'] }`, with `extends` for small changes. `COSTUMES` are the examples and `GARMENTS` the names of the pieces; heights are written for a figure of 1.72 m and move with the body.



## Motions

| | |
| --- | --- |
| `hold(clip)` | one clip |
| `shuffle(clips, { every, fade })` | endless change, each figure in its own rhythm |
| `sequence([{ at, clip, fade }], { delay })` | planned changes; a `delay` per figure lets a reaction run through a crowd |
| `daily()` | talking in groups, strolling, looking at things, waiting; see [Daily life](#daily-life) |
| `follow(lane, { start, speed, travel, idle, sway, end })` | walking; `travel` takes a distance function such as `pace([{ at, speed, ease }])` for setting off and halting |

A motion is an object with `sample(time, out, figure, model)`. Write your own for anything else; it must depend on its arguments only.

## Reactions

```js
const crowd = createCrowd({ models, figures, reactions: { walk: 'walk', idle: 'idle', height } });

// Schedule an event in advance.
crowd.events.add({ kind: 'sky', at: 4, duration: 6, position: (t) => [-60 + 20 * t, 40, -30] });

// Arriving while the scene runs, as from a visitor; without `at` it happens now:
const visitor = crowd.events.add({ kind: 'greet', duration: Infinity, position: [2, 1.7, 5] });
visitor.moveTo([3, 1.7, 4], seconds);
visitor.end(seconds);
```

| Kind | For | People |
| --- | --- | --- |
| `sky` | something high up | look for a while, some point, walkers halt |
| `pass` | a close fly-by | look, flinch, dodge out of its way or back off |
| `noise` | a bang | turn to it wherever they look; near it they flinch and back off |
| `greet` | somebody says hello | look, greet back |

**Who reacts.** Distance, strength, field of view and character decide whether somebody notices, and each figure has its own delay. Whoever sees a neighbour look is more likely to look as well. Figures with the same `group` react together, a little apart, and halt as one or not at all. Repetition dulls. Afterwards everyone goes on with what they did: those who stepped aside walk back, walkers catch up.

**Repeatable.** The same events, seed and time give the same picture, also after a jump. An event that arrives late, a `moveTo` and an `end` change nothing before their own time.

**Priority.** By hand, then getting out of the way, then reactions, then the figure's own motion. During `sequence` people do not react, unless a step or the whole plan has `react: true`. `react: 0` sets a figure aside for good, `crowd.behaviour.reserve(figure, from, to)` for a time.

**Cost.** Without `reactions` nothing changes. An event is worked out along with the time, spread over the pictures in which people notice it, so even a large one causes no hitch. A jump into its middle works out everything before it at once; the result is the same. Only figures that react cost anything. A visitor who moves is best reported about ten times a second. Each figure reacts once per event: for a visitor who stays, add another event from time to time. `events.clear(before)` drops what is over.



### Rules and profiles

Rules say **what** happens, profiles say **how it looks**. Both are data, so the same rules serve any age, animals and creatures.

```js
reactions: {
  // Manners: ways to make a gesture. The first draw goes to those that fit the figure.
  profile: {
    motions: { walk: ['Walk_Slow', 'Walk'], 'lift hat': 'Hat_Greet' }, // names of your clips, best first
    gestures: { greet: [
      { name: 'lift hat', motion: 'lift hat', hands: true, when: (c) => c.role === 'guest' },
      { name: 'bow', bow: 0.5, duration: 1.4 },
    ] },
    limits: { bow: 12 }, // at most so many at once; below 1 a share of all
  },
  profiles: { horse: { gestures: { greet: [], point: [] }, body: { view: [2.4, 3.2], room: 1.4 } } },
  kinds: { parade: { sense: 'both', reach: 60, danger: 0, look: 0.9, greet: 0.4 } },
  rules: [{ name: 'cheer', channel: 'gesture', on: 'notice', gesture: 'cheer', when: (c) => c.age < 12, weight: 0.5, duration: [1, 3], priority: 1.5 }],
}
```

People differ in how far the upper body follows the gaze, how they put their weight, and when they glance away for a moment: `body: { vary, glance }`, 0 for none.

If a clip is missing or the hands are full, the next gesture is tried. If none is left, people only look. Pointing, waving, nodding and bowing work without clips. `KINDS`, `RULES` and `NEUTRAL` are the built-in tables.

### Daily life

```js
const figures = people.map((p) => ({ model: 'person', position: p.at, group: p.family, age: p.age, motion: daily() }));
const crowd = createCrowd({ models, figures, reactions: {
  daily: { sights: [{ position: [0, 5, 0], reach: 20 }], roam: 6 },
  profile: { motions: { talk: 'Talk_Loop', listen: 'Idle_Loop', run: 'Jog_Loop' }, daily: { chat: 4, stroll: 1 } },
} });
```

Those with the same `group` belong together. They stand and talk, one after the other, and listeners look at the one who speaks. Now and then they stroll to another place, look at one of the `sights` or wait. Children under twelve run round the adults of their group. `doing(figure, time)` tells what somebody is about and who speaks, for voices.

**Rules.** They are data like the others, with `on: 'daily'`: `{ name: 'pray', on: 'daily', when: (c) => c.role === 'monk', weight: 2, duration: [20, 60] }`. Effects are `move`, `talk`, `view` and `play`. How often people do what is in the profile. Nothing in the module belongs to an age or a place.

**Reactions interrupt.** While one reacts, the whole group waits; then it goes on where it was, later by that time. Somebody who only glances while walking does not stop.

**Nobody collides.** Each group and each person alone keeps to the ground that is nearer to it than to any other, so give them room: in a dense crowd people stand and talk but hardly stroll. `accept(x, z)` keeps them off obstacles. Figures with a `follow` lane are not avoided.

Without our drawing, set `daily` in `createBehaviour`, and ask `behaviour.life(figure, time, out)` for place and clips and `query` for the rest. With `settled`, reactions wait until daily life does not blend, so two slots are enough.

### Without our drawing

`crowdedjs/behaviour` decides who does what and when. It needs neither three.js nor a page and runs in Node and in workers, for one figure as for thousands.

```js
import { createAnswer, createBehaviour } from 'crowdedjs/behaviour';

const behaviour = createBehaviour({
  seed: 1,
  figures: people.map((p) => ({
    place: (time, out) => p.placeAt(time, out), // x, y, z, heading by itself; or a fixed position and heading
    posture: 'walk', hands: !p.umbrella, group: p.family, age: p.age, role: p.role,
    motions: ['Walk', 'Stand', 'Wave'], arm: false, // no arm without a clip
  })),
  accept: (x, z) => isFree(x, z),
});
behaviour.events.add({ id: 'balloon', kind: 'sky', at: 12, duration: 20, position: (t) => [t * 3, 60, 0] });

const answer = createAnswer(); // one is enough for everybody
if (!behaviour.quiet) for (const p of people) {
  if (!behaviour.query(p.index, seconds, answer)) continue;
  p.placeAt(seconds - answer.delay, p); // the same delay for shadows computed elsewhere
  p.x += answer.dx; p.z += answer.dz; p.heading += answer.turn;
  p.blend(answer.motion, answer.motionTime, answer.share);
}
```

**Two blend slots.** If your shader blends two clips only, a reaction that begins in the middle of a blend would jump. Pass `settled: (figure, time) => …`, the earliest time from `time` on at which the figure's own motion is not blending. Clips of a reaction then wait for it, and the figure's own plan stands still meanwhile: choose its clips at `seconds - answer.pause`. So there are never more than two.

**Live.** With `live: true` events and changes that are dated back happen now. `behaviour.record()` returns everything that came in as plain data; `replay(data)` on the same figures gives the same answers at any time, for later playback.

### Head, upper body and arm

They are turned in the shader after skinning, on top of whatever clip runs and also towards a moving target. No clips per direction are needed. In the crowd this happens by itself; bones are found by their usual names.

For ordinary skeletons `jointAngles(answer)` gives yaw and pitch for upper body, head and arm. For a shader of your own there is `crowdedjs/body`:

```js
import { createRig, createTurns, TURNS_GLSL } from 'crowdedjs/body';
const turns = createTurns(count);
const rig = createRig(skinnedMesh, { root: gltf.scene }); // finds the joints by the usual bone names
geometry.setAttribute('joints', rig.attribute);
// Per picture: turns.begin(); then per figure
rig.read((bone, matrix) => matrix.fromArray(palette, bone * 16), places); // the matrices your shader skins with, blended alike
row = turns.write(answer, places); // to an instance attribute
// after the last: turns.finish();
```

```glsl
// TURNS_GLSL before main(), turns.texture as uniform crowdTurns
crowdTurnJoints( boneMatrix, int( row ) - 1, joints ); // joints: shares of upper body, head, arm, forearm in this vertex
```

Do the same in the depth material, or shadows look elsewhere.

## Formations

Use whole counts. A block or column holds at most 100,000 places. A path has at most 1,000,000 segments and all lanes of a column or stream together have at most 2,000,000. Use a positive stall length and path step.

`block`, `camp`, `market`, `scatter` return `{ spots, places }`. `places` are the centres of circles or the stalls, for your own props; `market` adds `aisles`, point lists for `createPath`. All take `height(x, z)`, `accept(x, z)`, `maxSlope`, `minDistance`, `seed` and a shared `occupancy`, so neighbouring formations do not overlap. `column` and `stream` return spots with a `lane` and `start` for `follow`.

`vary(spots, { models, scale, girth, tempo, tints, motion, seed })` turns spots into figures.

## Swarms

`crowdedjs/swarm` works out how birds, fish, insects and people move together. It runs on the processor and needs neither three.js nor a page. Save this as `swarm.mjs` and run `node swarm.mjs`: 200 birds fly round a tower, take fright and come down on a wire. It prints how many of them sit there.

```js
import { createSwarm, perchLine } from 'crowdedjs/swarm';

const swarm = createSwarm({
  species: 'bird', count: 200, seed: 1, ground: () => 0,
  center: [0, 20, -40], home: { position: [0, 20, 0], radius: 40, height: [10, 32] },
  obstacles: [{ box: [0, 15, 0], size: [8, 30, 8], turn: 0.4 }],
});
swarm.startle({ position: [0, 20, 0], at: 5 });
swarm.land({ perches: perchLine([-15, 9, 20], [15, 9, 20], { spacing: 0.3 }), at: 10 });
swarm.setTime(50);
console.log(swarm.stats.perched);
```

To draw it, pass `figures: swarm.figures({ model: 'bird', clips: { fly: 'Fly', glide: 'Glide', perch: 'Idle' } })` to `createCrowd` and call `swarm.setTime(seconds)` before `crowd.setTime(seconds, camera)`. People take `{ walk, idle }`. For drawing of your own, `swarm.sample(member, out)` gives place, `heading`, `pitch`, `bank`, `beat`, `glide`, `walked` and `mode`.

| Option | Meaning |
| --- | --- |
| `count`, `seed` | default 500 and 0 |
| `species` | `'bird'`, `'fish'`, `'insect'`, `'person'`, or your own: `{ like: 'bird', cruise: 14 }`. `SPECIES` has all numbers, explained in the type declarations. |
| `center`, `spread`, `heading` | where they start, how far apart, and which way they look |
| `home` | `{ position, radius, height: [lowest, highest] }`, the area they return to; `roam` from 0 to 1 is how far the flock drifts about in it |
| `attractors` | `[{ position, radius, strength }]`. A `position` may be a function of the time, a `strength` below 0 drives away. People walk from one to the next. |
| `flyways` | `[{ points, radius, closed, strength }]`, ways to follow |
| `obstacles` | `{ sphere, radius }` or `{ box, size, turn }` |
| `ground`, `ceiling`, `distance` | height as `(x, z) => y`, the upper limit such as the surface of the water, and a distance function `(x, y, z) => metres` for any other shape |
| `step` | seconds of a fixed step, default 1/60 |

| Call | What it does |
| --- | --- |
| `setTime(seconds)`, `update(seconds)` | go to a time, or on by the length of a frame (at most 0.1 s) |
| `startle({ position, radius, strength, at })` | a fright, handed on from neighbour to neighbour as a wave |
| `land({ perches, share, at })` | come down on perches from `perchLine`, `perchArea` or a list of `{ position, heading }` |
| `takeOff({ from, speed, over, at })` | leave them again, from one place outwards or all within `over` seconds |
| `record()`, `replay(entries)` | everything that was asked for, as plain data |

Without `at` a call takes effect now. `mode` is `FLYING`, `LANDING`, `PERCHED` or `LEAVING`; people only ever have the first and cannot land.

**Neighbours.** Each member heeds its nearest six or seven, however far apart they are within `sight`. People take on a little of the pace of those who go the same way and plan their steps round everybody else.

**Repeatable.** The same seed, calls and time give the same state at any frame rate. Every step on the way is worked out: a jump ahead takes as long as the steps it skips, and going back starts over. Functions you pass must depend on their arguments only. The last digits may differ between JavaScript engines.

**Limits that hold.** At every step members keep `gap` between their centres and `body` from everything solid, and stay within `speed` and `turn`. On perches, and on the way to and from them, they sit closer: `perchGap`. Whoever finds no free place stays where it was for that step. Keep obstacles and `ground` still while the swarm runs. If the members do not fit at the start, `createSwarm` says so.

The behaviour follows published work: [Reynolds 1987](https://doi.org/10.1145/37401.37406) and [1999](https://www.red3d.com/cwr/steer/) on steering, [Ballerini et al. 2008](https://doi.org/10.1073/pnas.0711437105) on counting neighbours instead of metres, [Hildenbrandt, Carere and Hemelrijk 2010](https://doi.org/10.1093/beheco/arq149) on flying starlings, [Attanasi et al. 2014](https://doi.org/10.1038/nphys3035) on how a turn travels through a flock, [van den Berg et al. 2011](https://doi.org/10.1007/978-3-642-19457-3_1) on people who make way for each other and [Hoetzlein 2014](https://ramakarl.com/pdfs/2014_Hoetzlein_FastFixedRadius_Neighbors.pdf) on sorting into a grid.

## Crowd

- `setTime(seconds, camera, lights)`: without a camera all figures are drawn in full detail, which suits mirrors and cube maps. Without `lights` no shadow caster is dropped.
- `relief`: how far the ground may fall away below a figure, in metres (default 10). Raise it where shadows fall into a valley.
- `detail` controls how long finer meshes stay in use. Increase it to delay the switch.
- `tint(material, mesh, model)`: 0 to 1, or a mask texture, so that skin and hair keep their colour.
- `materials`: the patched copies. Change these and not the source material after the crowd exists. A hook in `onBeforeCompile` that the source already has is kept.
- `stats`: figures in the picture, shadow-only figures, triangles, figures per level, figures that react.

Skinned copies come with matching depth and distance materials. Shadow passes of your own work if they draw each mesh with its `customDepthMaterial`. A `scene.overrideMaterial` does not skin and shows the bind pose.

For multiple exposures, call `setTime` before each exposure with its own time and camera.

## Host integration

Mount a baked crowd once the assets are ready. The host supplies the scene, camera, lights and absolute time for each shutter sample. Shadows use the same poses. During a time stop the camera can still change which people are visible.

```js
import { createCrowdModule } from 'crowdedjs';
await crowd.ready;
const people = createCrowdModule({ crowd, scene, lights: [sun] });
host.use(people);
// For a standard module host, call after positioning the camera.
host.prepareView({ sceneTime: seconds, camera });

```

The default id is `crowdedjs`. For a reflection, supply `camera: null` for full coverage. When the scene time is omitted the module reads `signals.time`. An unmounted module removes only the object it attached. Use `disposeCrowd: true` to transfer crowd ownership. The caller retains the baked model.

## Limits

- Clips are blended matrix by matrix. Short fades look right; a long half-and-half blend of very different poses thins the limbs.
- Figures stay upright, unless their motion gives `pitch` or `bank`, and stand at one height; on steep ground one foot hovers or sinks.
- Reactions: figures step aside only from standing, by up to about 1.9 m, and keep clear of the places where others stand. Walkers never leave their lane; they halt only if nobody walks close behind. Faces and eyes do not move. Computed gestures use the right arm.
- Daily life: strolling goes in straight lines; groups keep their arrangement while they walk.
- Walkers with `follow` do not avoid each other or obstacles; people of a [swarm](#swarms) do. Columns and streams keep their distance because they share one pace.
- Standing figures turn on the spot only in reactions, with the walk clip.
- Distance levels switch without a cross-fade.
- No morph targets, no motion vectors, no cloth.

## Tests

`npm test` compares the baked skinning with `SkinnedMesh`, checks foot sliding, direct jumps, lockstep, distances and culling, and for reactions the gaze, spreading, late events, return and priority; for daily life direct jumps, turns of speech, distances, steady movement and interruption. For swarms it checks distances, obstacles, speed and turns at every step of a minute, that the frame rate changes nothing, and that frames allocate nothing. `npm run bench` measures the time of a step on your machine.
