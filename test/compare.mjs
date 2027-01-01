import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';

// Keep strict comparisons without formatting entire scenes or buffers on failure.
export function sameData(actual, expected, message = 'Snapshots differ') {
  assert.ok(isDeepStrictEqual(actual, expected), message);
}
