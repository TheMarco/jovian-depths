import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector4 } from 'three';
import { sampleApproxCloudDensity } from '../src/rendering/HDRPipeline.js';
import { biomeCover, cloudCoverUniform, coverKeep, frontAt } from '../src/world/cloudCover.js';
import { createCloudVolumeTextures } from '../src/world/noiseTextures.js';
import { BIOMES } from '../src/world/biomes.js';

const flat = { r: 0.5, g: 0.5, b: 0.5, a: 0.5 };
const at = (cover, height, phase = 0) => cloudCoverUniform(cover, height, phase, new Vector4());

test('full cover at full height is the original cloud field', () => {
  const p = at(1, 1);
  for (let i = 0; i < 500; i++) assert.equal(coverKeep(i * 613, -900 + i * 3.6, i * -401, flat, p), 1);
  const textures = createCloudVolumeTextures();
  for (let i = 0; i < 200; i++) {
    const pos = { x: i * 97, y: -300 + i * 4, z: i * -53 };
    assert.equal(sampleApproxCloudDensity(pos, BIOMES[0], { cloudCover: 1, cloudHeight: 1 }, textures),
      sampleApproxCloudDensity(pos, BIOMES[0], {}, textures));
  }
});

test('the cover setting is the share of the map under a front', () => {
  for (const cover of [0, 0.1, 0.3, 0.5, 0.7, 0.9, 1]) {
    const p = at(cover, 0.3);
    let sum = 0, n = 0;
    for (let x = 0; x < 150000; x += 611) for (let z = 0; z < 150000; z += 617) { sum += frontAt(x, z, p); n++; }
    assert.ok(Math.abs(sum / n - cover) < 0.06, `${cover}: ${sum / n}`);
  }
});

test('open air has a sea below, clear sky above, and towers where the air rises', () => {
  const p = at(0, 0.3);
  assert.equal(coverKeep(0, -300, 0, flat, p), 1);
  assert.equal(coverKeep(0, 120, 0, flat, p), 0);
  assert.ok(coverKeep(0, 60, 0, { ...flat, r: 0.95 }, p) > 1);
  assert.equal(coverKeep(0, 600, 0, { ...flat, r: 0.95 }, p), 0);
});

test('fronts move with the weather and never jump', () => {
  const still = at(0.3, 0.3), later = at(0.3, 0.3, 60);
  assert.ok(Math.abs(frontAt(1200, 400, still) - frontAt(1200 + 300, 400 + 120, later)) < 1e-9);
  let last = frontAt(0, 0, still);
  for (let x = 1; x < 20000; x++) {
    const f = frontAt(x, x * 0.3, still);
    assert.ok(Math.abs(f - last) < 0.03);
    last = f;
  }
});

test('storms close the sky, but the ends of the range stay put', () => {
  for (const biome of BIOMES) {
    assert.equal(biomeCover(0, biome, 0.7), 0);
    assert.equal(biomeCover(1, biome, 0.7), 1);
    assert.ok(biomeCover(0.3, biome, 0.9) > biomeCover(0.3, biome, 0.2));
  }
});
