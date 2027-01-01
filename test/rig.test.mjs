import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { createStandIn } from './figures.js';
import { createAnswer } from '../src/behaviour/index.js';
import { createRig, createTurns } from '../src/body/index.js';

const figure = () => {
  const { scene } = createStandIn();
  scene.updateMatrixWorld(true);
  let mesh;
  scene.traverse((o) => { if (o.isSkinnedMesh) mesh ??= o; });
  const matrixOf = (bone, m) => m.multiplyMatrices(mesh.skeleton.bones[bone].matrixWorld, mesh.skeleton.boneInverses[bone]);
  return { scene, mesh, matrixOf };
};

test('a rig for a foreign shader follows the pose', () => {
  const { scene, mesh, matrixOf } = figure();
  const rig = createRig(mesh, { root: scene });
  const bone = (name) => scene.getObjectByName(name);
  assert.ok(rig.read(matrixOf).front.distanceTo(new Vector3(0, 0, 1)) < 1e-6);
  bone('chest').rotation.set(0.3, 0.5, 0);
  bone('head').rotation.set(0.1, 0.4, 0);
  bone('armR').rotation.set(-1, 0, 0.2);
  scene.updateMatrixWorld(true);
  const places = rig.read(matrixOf);
  for (const [part, name] of [['spine', 'spine'], ['neck', 'neck'], ['shoulder', 'armR'], ['elbow', 'foreR'], ['hand', 'handR']]) {
    assert.ok(places[part].distanceTo(bone(name).getWorldPosition(new Vector3())) < 1e-6, part);
  }
  assert.ok(places.front.distanceTo(new Vector3(0, 0, 1).applyQuaternion(bone('head').getWorldQuaternion(new Quaternion()))) < 1e-6);
  assert.equal(rig.attribute.count, mesh.geometry.attributes.position.count);
  // The row turns the head to where the answer wants it, whatever the pose.
  const turns = createTurns(1);
  const answer = Object.assign(createAnswer(), { look: 1, yaw: 0.6, pitch: 0.2 });
  turns.begin();
  assert.equal(turns.write(answer, places), 1);
  const q = (o) => new Quaternion().fromArray(turns.texture.image.data, o * 4);
  const seen = places.front.clone().applyQuaternion(q(3)).applyQuaternion(q(1));
  const wish = new Vector3(Math.sin(0.6) * Math.cos(0.2), Math.sin(0.2), Math.cos(0.6) * Math.cos(0.2));
  assert.ok(seen.distanceTo(wish) < 1e-5);
});

test('weights stored as whole numbers give the same shares', () => {
  const { scene, mesh } = figure();
  const plain = createRig(mesh, { root: scene }).attribute.array;
  const w = mesh.geometry.attributes.skinWeight;
  const bytes = w.clone();
  bytes.array = Uint16Array.from(w.array, (x) => Math.round(x * 65535));
  bytes.normalized = true;
  mesh.geometry.setAttribute('skinWeight', bytes);
  createRig(mesh, { root: scene }).attribute.array.forEach((x, i) => assert.ok(Math.abs(x - plain[i]) < 1e-4));
});
