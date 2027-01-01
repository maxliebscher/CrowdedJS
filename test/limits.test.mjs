import test from 'node:test';
import assert from 'node:assert/strict';
import { sameData } from './compare.mjs';
import { block, camp, createPath, createTurns, market, scatter } from '../src/index.js';
import { createPerson } from '../src/people/index.js';

test('bad counts and distances fail before building people, paths or layouts', () => {
  for (const n of [-1, NaN, Infinity, 1e12, '3', 1.5]) {
    assert.throws(() => createPerson({ levels: n }), /levels/);
    assert.throws(() => createTurns(n), /count/);
    assert.throws(() => block({ files: n }), /files/);
    assert.throws(() => camp({ groups: n }), /groups/);
    assert.throws(() => scatter({ count: n }), /count/);
  }
  assert.throws(() => createPerson({ levels: 4 }), RangeError);
  assert.throws(() => createPerson({ height: 0 }), /height/);
  assert.throws(() => market({ stall: 0 }), /stall/);
  assert.throws(() => createPath([[0, 0], [1, 0]], { step: 1e-12 }), /step/);
  sameData(block(), block({}));
});
