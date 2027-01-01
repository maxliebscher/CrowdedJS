import { Color, DoubleSide, MeshStandardMaterial, Skeleton, SkinnedMesh } from 'three';
import { bakeModel } from '../bake.js';
import { hash } from '../random.js';
import { clothMask, clothPicture } from './cloth.js';
import { CLIPS, makeClips, oarAt, poleAt, POLING, ROWING, SADDLE, SEAT, SHAFTS } from './clips.js';
import { PIECES } from './clothes.js';
import { COSTUMES, DYES, ERAS } from './costumes.js';
import { Figure } from './figure.js';
import { dye } from './skin.js';

export { CLIPS, oarAt, poleAt, POLING, ROWING, SADDLE, SEAT, SHAFTS, COSTUMES, DYES, ERAS };
export const GARMENTS = Object.keys(PIECES);

/** Share of the picture height below which the simpler versions are used. */
const LEVELS = [{ below: 0.3 }, { below: 0.12 }, { below: 0.045 }];
const SKIN = ['#d8b199', '#d0a48a', '#dcb9a3', '#cb9c82', '#d5aa90', '#c19177'];
const EYES = ['#4f6b7c', '#5d5a3c', '#3f2c1e', '#66727a', '#54432b'];

const pick = (list, seed, key) => (Array.isArray(list) ? list[Math.floor(hash(seed, 300, key) * list.length)] : list);
const between = (a, b, seed, key) => a + (b - a) * hash(seed, 400, key);

/** A costume with everything it extends. */
function resolveCostume(costume, all = COSTUMES) {
  const own = typeof costume === 'string' ? all[costume] : costume;
  if (!own) throw new Error(`people: no costume "${costume}"; there are ${Object.keys(all).join(', ')}`);
  if (!own.extends) return own;
  const base = resolveCostume(own.extends, all);
  return { ...base, ...own, colors: { ...base.colors, ...own.colors }, options: { ...base.options, ...own.options } };
}

const applies = (rule, options) => (rule === undefined ? true
  : typeof rule === 'string' ? Boolean(options[rule])
    : Object.entries(rule).every(([key, value]) => options[key] === value));

/**
 * Makes one dressed person with a skeleton and clips, ready for `bakeModel`.
 * The same options always give the same person.
 */
export function createPerson({
  costume = 'labourer', seed = 0, height, build, skin, hair, colors = {}, undyed = false, options = {}, clips = CLIPS, levels = 3, pieces = null,
} = {}) {
  if (!Number.isInteger(levels) || levels < 0 || levels > LEVELS.length) throw new RangeError('people: levels must be an integer from 0 to 3');
  for (const [name, value] of Object.entries({ height, build })) {
    if (value !== undefined && !(Number.isFinite(value) && value > 0 && value <= 1000)) throw new RangeError(`people: ${name} must be above 0 and at most 1000`);
  }
  const plan = resolveCostume(costume);
  const settings = { ...plan.options, ...options };
  const key = Math.floor(seed) | 0;
  const child = plan.body === 'child';
  const woman = plan.body === 'woman';
  const palette = {};
  Object.entries({ ...plan.colors, ...colors }).forEach(([name, value], i) => {
    const chosen = pick(value, key, i);
    const { color, region } = typeof chosen === 'object' && !chosen.isColor ? chosen : { color: chosen };
    const tint = (plan.tint ?? []).includes(name);
    palette[name] = { color: tint && undyed ? dye(0xffffff) : dye(color), tint, region };
  });
  if (hair) palette.hair = { color: dye(hair), tint: false };
  const old = child ? 0 : hash(key, 500);
  const chosen = (pieces ?? plan.pieces).filter(([, entry]) => applies(entry?.if, settings));
  const wig = chosen.some(([name, entry]) => name === 'hair' && entry?.style === 'wig');
  const natural = wig || !palette.hair ? dye(pick(['#3a2a1d', '#4b3625', '#6b4e33', '#2a211b'], key, 90)) : palette.hair.color;
  const vary = (ofWoman, ofMan, ofChild, n) => between(...(child ? ofChild : woman ? ofWoman : ofMan), key, n);
  const look = {
    skin: dye(skin ?? pick(SKIN, key, 91)), hair: natural, iris: dye(pick(EYES, key, 92)), age: old * old * (woman ? 0.7 : 1),
    soft: child ? 0.7 : woman ? 1 : 0, ears: !chosen.some(([name, entry]) => ['mobcap', 'veil'].includes(name) || (name === 'hood' && entry?.up !== false)),
    // Width, height and depth of the head.
    shape: [vary([0.93, 1.0], [0.95, 1.05], [0.97, 1.05], 10), vary([0.97, 1.03], [0.97, 1.045], [0.96, 1.0], 11), 1],
    brow: vary([0.42, 0.8], [0.9, 1.5], [0.45, 0.7], 1), blush: vary([0.55, 1.15], [0.3, 0.85], [0.7, 1.1], 2), stubble: child || woman ? 0 : between(0.05, 0.8, key, 3),
    nose: vary([0.5, 0.78], [0.82, 1.25], [0.46, 0.62], 4), noseWide: vary([0.8, 1.02], [0.9, 1.22], [0.9, 1.05], 12), noseTip: vary([-0.0005, 0.003], [-0.0025, 0.002], [0.001, 0.003], 13), bridge: vary([-0.7, 0.35], [-0.5, 1.2], [-0.8, -0.4], 14),
    jaw: vary([0.85, 0.96], [0.94, 1.09], [0.92, 0.98], 5), chin: vary([0.8, 0.94], [0.9, 1.1], [0.88, 0.98], 15),
    cheek: vary([0.7, 1.5], [0.5, 1.5], [0.3, 0.6], 6), browBone: vary([0, 0.2], [0.7, 1.35], [0, 0.1], 7), round: vary([-0.01, 0.075], [-0.03, 0.06], [0.07, 0.11], 8),
    eyes: {
      x: vary([0.0303, 0.0325], [0.0303, 0.0327], [0.031, 0.0325], 16), y: child ? 0.106 : woman ? 0.112 : 0.113, half: vary([0.0148, 0.0162], [0.0136, 0.0150], [0.0154, 0.0164], 17), open: vary([0.0053, 0.0066], [0.0039, 0.0052], [0.0058, 0.0066], 18),
      tilt: vary([0.0002, 0.0017], [-0.0006, 0.0014], [0.0002, 0.0012], 19), brow: vary([0.1300, 0.1340], [0.1265, 0.1305], [0.123, 0.126], 20), arch: vary([0.0045, 0.0075], [0.002, 0.0055], [0.004, 0.006], 21), mouth: vary([0.0440, 0.0475], [0.0435, 0.0475], [0.043, 0.0455], 22),
    },
    lips: { width: vary([0.0200, 0.0240], [0.0225, 0.0265], [0.0175, 0.02], 23), full: vary([1.15, 1.6], [0.7, 1.1], [1.0, 1.2], 24), colour: vary([0.8, 1.05], [0.45, 0.65], [0.7, 0.85], 25), smile: vary([0.0005, 0.0028], [-0.0002, 0.0022], [0.001, 0.003], 26) },
  };
  const figure = new Figure({ body: plan.body, build: build ?? between(0.94, child ? 1.04 : 1.12, key, 9), height, seed: key, colors: palette, look });

  const list = chosen;
  figure.veiled = list.some(([name]) => name === 'veil'); // lies close to the head, no room for a knot of hair
  figure.covered = list.some(([name]) => ['hat', 'cap', 'veil', 'hood'].includes(name));
  const geometries = [];
  for (let level = 0; level <= levels; level++) {
    figure.begin(level, levels);
    figure.head();
    for (const [name, entry = {}] of list) {
      if (!PIECES[name]) throw new Error(`people: no garment "${name}"; there are ${GARMENTS.join(', ')}`);
      PIECES[name](figure, entry);
    }
    figure.hands(); // last: some pieces are held
    figure.skin.shade();
    geometries.push(figure.skin.geometry());
    geometries[level].userData.parts = figure.skin.parts;
  }

  const bones = figure.skeletonBones();
  const animations = clips.length ? makeClips(figure, bones, clips) : [];
  const map = clothPicture(look, key);
  const material = new MeshStandardMaterial({ name: 'person', map, vertexColors: true, roughness: 0.88, metalness: 0, side: DoubleSide });
  material.userData.tintMask = clothMask();
  const [body, ...simple] = geometries.map((geometry, level) => {
    const mesh = new SkinnedMesh(geometry, material);
    mesh.name = level ? `person-${level}` : 'person';
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  });
  body.add(bones[0]);
  body.updateMatrixWorld(true);
  const skeleton = new Skeleton(bones);
  // The simpler versions share the skeleton, so the baked texture holds every pose once.
  for (const mesh of [body, ...simple]) mesh.bind(skeleton, body.matrixWorld);
  return {
    scene: body, animations, lodRoots: simple, lods: LEVELS.slice(0, levels), material, skeleton, height: figure.headAt[1] + 0.226 * figure.headScale * look.shape[1],
    triangles: geometries.map((g) => g.index.count / 3), dyes: DYES[plan.dyes] ?? null,
    dispose() { for (const g of geometries) g.dispose(); map.dispose(); material.dispose(); },
  };
}

/** `createPerson` and `bakeModel` in one step, with the simpler versions for the distance. */
export function bakePerson(options = {}, bake = {}) {
  const person = createPerson(options);
  const model = bakeModel(person.scene, person.animations, { lodRoots: person.lodRoots, lods: person.lods, height: person.height, ...bake });
  model.person = person;
  return model;
}

/** For the `tint` option of `createCrowd`: only the cloth meant for it takes the colour. Other models are tinted as a whole. */
export const clothTint = (material) => material.userData.tintMask ?? 1;

/** Lists for the `tints` option of `vary`, per model name, for people made with `undyed: true`. */
export function dyesFor(models) {
  return Object.fromEntries(Object.entries(models).filter(([, m]) => m.person?.dyes).map(([name, m]) => [name, m.person.dyes.map((c) => new Color(c))]));
}
