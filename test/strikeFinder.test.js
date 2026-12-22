import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene, Vector3 } from 'three';
import { sampleApproxCloudDensity } from '../src/rendering/HDRPipeline.js';
import { BIOMES } from '../src/world/biomes.js';
import { createCloudVolumeTextures } from '../src/world/noiseTextures.js';
import { StormAndParticleSystem } from '../src/world/stormsAndParticles.js';
import { StrikeFinder } from '../src/world/strikeFinder.js';

const textures = createCloudVolumeTextures();
const field = (biome, storm, cloudCover) => p => sampleApproxCloudDensity(p, biome, { effectiveStorm: storm, cloudCover, cloudHeight: 0.3 }, textures);
const camera = new Vector3(), forward = new Vector3();
const place = i => {
  camera.set(i * 733, [-40, 60, 180, 420, 860][i % 5], i * -911);
  forward.set(Math.sin(i * 1.7), Math.sin(i) * 0.3, -Math.cos(i * 1.7)).normalize();
};

test('every strike leaves dense cloud and lands in dense cloud', () => {
  let found = 0, open = 0;
  for (const [biome, storm] of [[BIOMES[0], 0.27], [BIOMES[1], 0.46], [BIOMES[6], 0.74]]) {
    const cloudAt = field(biome, storm, 0.3), finder = new StrikeFinder();
    finder.cloudAt = cloudAt;
    for (let i = 0; i < 60; i++) {
      place(i);
      if (!finder.findStrike(camera, forward, { superbolt: i % 2 === 0, crawler: i % 3 === 0, tries: 48 })) continue;
      found++;
      assert.ok(cloudAt(finder.start) >= 0.2, `start ${biome.name} ${i}`);
      assert.ok(cloudAt(finder.end) >= 0.2, `end ${biome.name} ${i}`);
      if (!finder.inside) open++;
      if (finder.fork) for (const p of [finder.start, finder.end]) for (const s of [-0.5, 0.5]) {
        assert.ok(cloudAt(p.clone().addScaledVector(finder.right, s * finder.fork)) >= 0.12);
      }
    }
  }
  assert.ok(found >= 165, `found ${found} of 180`);
  assert.ok(open > found * 0.7, `${open} of ${found} cross open air`);
});

test('there is no lightning in a clear sky', () => {
  const storms = new StormAndParticleSystem(new Scene());
  storms.strikes.cloudAt = () => 0;
  place(1);
  assert.equal(storms.triggerSuperbolt(camera, forward, BIOMES[0]), null);
  storms.triggerAtmosphericEvent(camera, forward, { spriteStorm: 1 });
  assert.ok(storms._bolts.every(slot => !slot.active));
  assert.ok(storms._tles.every(slot => !slot.active));
});

test('under an aurora, lightning stays down in the sea of cloud', () => {
  const storms = new StormAndParticleSystem(new Scene());
  storms.strikes.cloudAt = field(BIOMES[4], 0.4, 0.3);
  let drawn = 0;
  for (let i = 0; i < 80; i++) {
    camera.set(i * 733, 230 + (i % 5) * 30, i * -911);
    forward.set(Math.sin(i * 1.7), 0.2, -Math.cos(i * 1.7)).normalize();
    assert.ok(!storms._spawnTleInternal(camera, forward, i % 2, true, BIOMES[4]));
    if (!storms.triggerSuperbolt(camera, forward, BIOMES[4])) continue;
    drawn++;
    const slot = storms._bolts.reduce((a, b) => (b.active && b.age <= a.age ? b : a));
    assert.ok(slot.entryPos.y < camera.y && slot.exitPos.y < camera.y);
  }
  assert.ok(drawn > 20, `${drawn} bolts`);
  assert.equal(storms.triggerAtmosphericEvent(camera.setY(200), forward, BIOMES[4]).type, 'aurora');
  assert.ok(storms._tles.every(slot => !slot.active));
});

test('the drawn trunk really starts and ends in those clouds', () => {
  const storms = new StormAndParticleSystem(new Scene());
  const cloudAt = field(BIOMES[0], 0.27, 0.3);
  storms.strikes.cloudAt = cloudAt;
  let drawn = 0;
  for (let i = 0; i < 40; i++) {
    place(i);
    if (!storms.triggerSuperbolt(camera, forward, BIOMES[0])) continue;
    const slot = storms._bolts.reduce((a, b) => (b.active && b.age <= a.age ? b : a));
    drawn++;
    // Glows and trunk share the two anchors. The first vertex of the ribbon is the root.
    assert.ok(cloudAt(slot.entryPos) >= 0.2 && cloudAt(slot.exitPos) >= 0.2);
    const p = slot.buffers.posAttr.array;
    const root = new Vector3(p[0], p[1], p[2]);
    assert.ok(root.distanceTo(slot.entryPos) < 80, `${root.distanceTo(slot.entryPos)}`);
    for (const b of storms._bolts) b.age += 1;
  }
  assert.ok(drawn > 30);
});
