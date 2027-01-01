import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createCrowd } from '../src/index.js';
import { nodeMaterials } from '../src/nodes.js';
import { bakePerson, clothTint } from '../src/people/index.js';

const model = bakePerson({ costume: 'labourer', seed: 2, clips: ['idle', 'walk'] });
const figures = [0, 1, 2].map((i) => ({ model: 'man', clip: 'walk', position: [i * 2, 0.5, -i], heading: 0.4 + i, scale: 1.1, girth: 0.9, tint: '#336699' }));
const make = (options) => createCrowd({ models: { man: model }, figures, tint: clothTint, ...options });

test('one shared buffer holds the same values as the separate ones', () => {
  const plain = make({});
  const packed = make({ materials: nodeMaterials() });
  plain.setTime(1.3);
  packed.setTime(1.3);
  const a = plain.object.children.find((m) => m.count);
  const b = packed.object.children.find((m) => m.count);
  assert.equal(b.count, a.count);
  const matrix = new THREE.Matrix4();
  const get = (mesh, name) => mesh.geometry.attributes[name];
  for (let i = 0; i < a.count; i++) {
    for (const [name, size] of [['crowdA', 4], ['crowdB', 3], ['crowdTint', 3]]) {
      for (let k = 0; k < size; k++) assert.equal(get(b, name).getComponent(i, k), get(a, name).getComponent(i, k), `${name} ${i} ${k}`);
    }
    a.getMatrixAt(i, matrix);
    const [sin, cos, high, wide] = [0, 1, 2, 3].map((k) => get(b, 'crowdTurn').getComponent(i, k));
    const place = [0, 1, 2].map((k) => get(b, 'crowdPlace').getComponent(i, k));
    const own = new THREE.Matrix4().set(cos * wide, 0, sin * wide, place[0], 0, high, 0, place[1], -sin * wide, 0, cos * wide, place[2], 0, 0, 0, 1);
    own.elements.forEach((v, k) => assert.ok(Math.abs(v - matrix.elements[k]) < 1e-6));
  }
  plain.dispose();
  packed.dispose();
});

test('no more than eight vertex buffers, also with reactions', () => {
  const crowd = make({ materials: nodeMaterials(), reactions: { walk: 'walk', idle: 'idle' } });
  for (const mesh of crowd.object.children) {
    const buffers = new Set(Object.values(mesh.geometry.attributes).map((a) => a.data ?? a));
    assert.ok(buffers.size <= 8, `${mesh.name}: ${buffers.size}`);
    assert.ok(mesh.material.isNodeMaterial);
  }
  crowd.dispose();
  assert.ok(model.levels[0].parts[0].geometry.attributes.position, 'the baked model stays whole');
});

test('built-in mesh materials are converted, others are named', () => {
  const { create } = nodeMaterials();
  for (const Kind of [THREE.MeshStandardMaterial, THREE.MeshPhysicalMaterial, THREE.MeshLambertMaterial, THREE.MeshPhongMaterial, THREE.MeshToonMaterial, THREE.MeshBasicMaterial]) {
    const source = new Kind({ color: 0x336699, alphaTest: 0.4, side: THREE.DoubleSide });
    const { color } = create(source, model, 1);
    assert.ok(color.isNodeMaterial);
    assert.equal(color.color.getHex(), 0x336699);
    assert.notEqual(color.color, source.color);
    assert.equal(color.alphaTest, 0.4);
    assert.equal(color.side, THREE.DoubleSide);
  }
  assert.throws(() => create(new THREE.PointsMaterial(), model, 1), /PointsMaterial/);
});
