import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene, Vector3 } from 'three';
import { StormAndParticleSystem } from '../src/world/stormsAndParticles.js';

test('blue jets keep their filaments but never inherit a sprite halo', () => {
  const storms = new StormAndParticleSystem(new Scene());
  const camera = new Vector3(0, 100, 0);
  const forward = new Vector3(0, 0, -1);

  // Spawn one of each, then force the next jet to reuse the red sprite.
  storms.triggerAtmosphericEvent(camera, forward, { spriteStorm: 1 });
  const sprite = storms._tles.find(slot => slot.kind === 0);
  const jet = storms._tles.find(slot => slot.kind === 1);
  assert.equal(sprite.haloMesh.visible, true);
  assert.equal(jet.haloMesh.visible, false);
  sprite.age = sprite.lifetime * 0.9;
  storms.triggerAtmosphericEvent(camera, forward, { auroraStrength: 1 });
  assert.equal(sprite.kind, 1);
  assert.equal(sprite.haloMesh.visible, false);
  assert.equal(sprite.mesh.visible, true);
  assert.ok(sprite.mesh.geometry.drawRange.count > 0);
});
