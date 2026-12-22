import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { sampleApproxCloudDensity } from '../src/rendering/HDRPipeline.js';
import { CLOUD_SHAPE_FREQUENCY } from '../src/shaders/volumetricClouds.js';
import { BIOMES, BiomeDirector } from '../src/world/biomes.js';
import { WeatherField } from '../src/world/weatherField.js';
import { buildCloudCeilings } from '../src/world/noiseTextures.js';

test('empty-space bounds cover bilinear taps across weather tiles and the world seam', () => {
  const weather = new Uint8Array(32 * 32 * 4);
  // A tall column at the corner affects four blocks, including the three
  // reached by filtering across the repeating edges.
  weather[0] = 252;
  weather[3] = 235;
  const limit = Math.ceil((145 * 252 + 195 * 235) / 510);
  weather[4 * (16 * 32 + 16) + 3] = 255;
  const peak = Math.ceil(195 / 2);
  assert.deepEqual([...buildCloudCeilings(weather, 32)], [
    limit, 0, 0, limit,
    0, peak, peak, 0,
    0, peak, peak, 0,
    limit, 0, 0, limit,
  ]);
});

// A single bank crossing the repeat seam in an otherwise uniform weather cell.
// Only the shape texture can distinguish its interior from the clear gap.
const size = 4;
const data = new Uint8Array(size ** 3 * 4);
for (let i = 0; i < size ** 3; i++) {
  const x = i % size;
  data.fill(x === 0 || x === 3 ? 160 : 0, i * 4, i * 4 + 4);
}
const textures = {
  weatherData: new Uint8Array([255, 255, 128, 128]),
  weatherSize: 1,
  shapeTex: { image: { data, width: size } },
};
const biome = { vortexStrength: 0, castleTowerStrength: 1.3 };
const sample = (x, phase = 0, densityMultiplier = 1, y = 0) =>
  sampleApproxCloudDensity({ x, y, z: 0 }, biome, { weather: { phase }, densityMultiplier }, textures);

test('a cloud core spans the texture seam and drifts past a stationary camera', () => {
  const halfTile = 0.5 / CLOUD_SHAPE_FREQUENCY[0];
  const windPhase = halfTile / 1.8;
  const core = sample(0);
  assert.ok(core > 0.25);
  assert.equal(sample(-100), core);
  assert.equal(sample(100), core);
  // The wind has crossed half a tile, but the bank has barely moved.
  assert.equal(sample(0, windPhase), core);
  assert.equal(sample(halfTile, windPhase), 0);
  assert.equal(sample(0, windPhase * 20), 0);
  assert.equal(sample(halfTile, windPhase * 20), core);
});

test('density scales inside the bank, and the air above the ceiling stays clear', () => {
  const core = sample(0);
  assert.ok(core > 0 && core < 1);
  assert.equal(sample(0, 0, 0.5), core * 0.5);
  assert.equal(sample(0, 0, 0), 0);
  assert.equal(sample(0, 0, 2, 1000), 0);
});

test('regional weather holds at rest while travel and selected vistas still change the sky', () => {
  const director = new BiomeDirector();
  const pos = new Vector3(0, 150, 0);
  for (let i = 0; i <= 1200; i++) {
    const sky = director.update(pos, i / 10, 0.1);
    assert.equal(sky.dominant, BIOMES[0]);
  }
  for (let i = 1; i <= 600; i++) {
    pos.z -= 10;
    director.update(pos, 120 + i / 10, 0.1);
  }
  assert.notEqual(director.current.dominant, BIOMES[0]);
  director.setOverride(0);
  for (let i = 1; i <= 70; i++) director.update(pos, 180 + i / 10, 0.1);
  assert.equal(director.current.weights[0], 1);
});

const air = { ...BIOMES[0], weights: BIOMES.map((_, i) => Number(i === 0)) };
const settings = { windMultiplier: 1, turbulenceMultiplier: 1 };
const origin = { x: 0, y: 0, z: 0 };

test('a wet front joins the lower banks without filling the space above them', () => {
  const weather = new WeatherField();
  const stillAir = { ...settings, windMultiplier: 0 };
  const map = { weatherData: new Uint8Array([138, 118, 148, 155]), weatherSize: 1 };
  const at = y => sampleApproxCloudDensity({ ...origin, y }, air, { weather }, map);
  weather.mode = 'dry';
  weather.update(0, origin, air, 0, stillAir);
  const base = at(-160);
  const upper = at(554);
  weather.mode = 'rain';
  weather.update(1 / 60, origin, air, 0, stillAir);
  const onset = at(-160);
  assert.ok(onset > base && onset < base + 0.05);
  for (let i = 0; i < 120; i++) weather.update(1 / 30, origin, air, 0, stillAir);
  assert.ok(at(-160) > base + 0.5);
  assert.equal(at(554), upper);
  assert.ok(upper > 0);
});

test('storm lift extends anvils and changing the observer does not move the layers', () => {
  const weather = new WeatherField();
  const map = { weatherData: new Uint8Array([184, 103, 85, 174]), weatherSize: 1 };
  const atTop = () => sampleApproxCloudDensity({ ...origin, y: 621 }, air, { weather }, map);
  weather.mode = 'dry';
  weather.update(0, origin, air, 0, settings);
  const calm = atTop();
  const storm = new WeatherField();
  storm.mode = 'dry';
  storm.update(0, origin, air, 1, settings);
  const density = () => sampleApproxCloudDensity({ ...origin, y: 621 }, air, { weather: storm }, map);
  const top = density();
  assert.ok(top > calm + 0.3);
  storm.update(0, { x: -823, y: -510, z: 1440 }, air, 1, settings);
  assert.equal(density(), top);
});
