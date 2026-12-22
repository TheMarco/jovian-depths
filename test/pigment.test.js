import assert from 'node:assert/strict';
import test from 'node:test';
import { createPigmentTile } from '../src/world/pigment.js';

test('pigment tile has the requested size and byte range', () => {
  const size = 128;
  const tile = createPigmentTile(size);
  assert.ok(tile instanceof Uint8Array);
  assert.equal(tile.length, size * size);
  for (const byte of tile) {
    assert.ok(byte >= 0 && byte <= 255, `byte out of range: ${byte}`);
  }
});

test('pigment tile is deterministic for the same size', () => {
  const a = createPigmentTile(64);
  const b = createPigmentTile(64);
  assert.deepEqual(a, b);
});

test('pigment tile coverage is nondegenerate (islands and bands)', () => {
  const tile = createPigmentTile(128);
  let dark = 0;
  let mid = 0;
  let light = 0;
  let sum = 0;
  const seen = new Set();
  for (const byte of tile) {
    sum += byte;
    seen.add(byte);
    if (byte < 64) dark++;
    else if (byte > 192) light++;
    else mid++;
  }
  const n = tile.length;
  const mean = sum / n;
  // Both background and pattern present, with a real transition band.
  assert.ok(dark / n > 0.05, `too little background: dark=${dark / n}`);
  assert.ok(light / n > 0.05, `too little pattern: light=${light / n}`);
  assert.ok(mid / n > 0.05, `no transition band: mid=${mid / n}`);
  // Varied organic output, not flat or binary.
  assert.ok(seen.size > 16, `too few distinct levels: ${seen.size}`);
  assert.ok(mean > 40 && mean < 215, `mean out of range: ${mean}`);
});
