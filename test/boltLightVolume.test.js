import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { bakeBoltLight, BOLT_VOLUME_SPAN, createBoltLightVolume } from '../src/world/boltLightVolume.js';

function segment(x, tier = 0) {
  const posArr = new Float32Array([x, -2, 0, x, -2, 0, x, 2, 0, x, 2, 0]);
  const ribbonArr = new Float32Array(16);
  ribbonArr[3] = tier;
  return { posArr, ribbonArr };
}

test('light follows the channel in bolt-local space and fades before the grid boundary', () => {
  const volume = createBoltLightVolume();
  const { data, width } = volume.image;
  const center = new Vector3(4096, 0, 0);
  const offset = 8 * BOLT_VOLUME_SPAN / width;
  const sample = x => data[4 * ((width / 2 * width + width / 2) * width + x)];
  const tip = width / 2 + 8;
  bakeBoltLight(volume, 0, center, segment(center.x + offset), 1);
  assert.ok(sample(tip) > sample(tip + 2) && sample(tip + 2) > 0);
  assert.equal(sample(width / 2), 0);
  const trunk = sample(tip);
  bakeBoltLight(volume, 0, center, segment(center.x + offset, 0.5), 1);
  assert.ok(sample(tip) > 0 && sample(tip) < trunk);
  bakeBoltLight(volume, 0, center, segment(center.x + BOLT_VOLUME_SPAN / 2), 1);
  assert.equal(sample(width - 1), 0);
});

test('reusing a lightning slot clears its old path without erasing another strike', () => {
  const volume = createBoltLightVolume();
  const { data } = volume.image;
  const center = new Vector3();
  bakeBoltLight(volume, 1, center, segment(-100), 1);
  bakeBoltLight(volume, 3, center, segment(100), 1);
  const previous = data.slice();
  bakeBoltLight(volume, 1, center, segment(0), 0);
  assert.ok(previous.some((value, i) => i % 4 === 1 && value > 0));
  assert.ok(previous.some((value, i) => i % 4 === 3 && value > 0));
  assert.ok(data.every((value, i) => value === (i % 4 === 1 ? 0 : previous[i])));
});
