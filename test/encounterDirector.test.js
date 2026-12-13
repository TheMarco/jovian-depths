import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, PerspectiveCamera } from 'three';
import { EncounterDirector } from '../src/entities/encounterDirector.js';

function actor(x, z, scale) {
  const group = new Group();
  group.position.set(x, 0, z);
  group.scale.setScalar(scale);
  return { group, uniforms: { uScEdgeFade: { value: 1 } } };
}

function flight({ crowns = [], seeds = [], chasers = [], shoals = [] }) {
  const camera = new PerspectiveCamera(65, 16 / 9);
  const eco = {
    hunters: seeds, floaters: [], medusas: [], siphonophores: [], cycloneKites: [],
    radiolarians: [], crownAnemones: [],
    hunterTrails: { sporesPerHunter: 1, meta: new Float32Array(seeds.length * 4) },
  };
  const director = new EncounterDirector(eco,
    { crowns, lattices: [], spireFormation: { members: [] } },
    { combDragons: chasers, stormShrikes: [], shoals });
  function step(dt = 1 / 30, sonar = false) {
    // Each simulator restores its own visibility and mist before selection.
    for (const c of director.catalog) {
      for (const o of c.objects) o.visible = true;
      c.actor.uniforms.uScEdgeFade.value = 1;
    }
    eco.hunterTrails.meta.fill(1);
    director.update(camera, dt, 0.2, 0, sonar);
    return director.kept.map(c => c.actor);
  }
  return { director, camera, step, eco };
}

test('a flyby clears the sightline before a new encounter, and sonar can interrupt the pause', () => {
  const near = actor(0, -100, 52);
  const far = actor(140, -200, 32);
  const { director, step } = flight({ crowns: [near, far] });
  assert.deepEqual(step(), [near]);
  assert.equal(director.showcaseTarget, near.group.position);
  near.group.position.z = 100;
  assert.deepEqual(step(), []);
  assert.equal(director.showcaseTarget, null);
  assert.deepEqual(step(2), []);
  assert.deepEqual(step(1 / 30, true), [far]);
  assert.ok(far.uniforms.uScEdgeFade.value < 0.1);
  assert.equal(director.showcaseTarget, null);
  step(2);
  assert.equal(director.showcaseTarget, far.group.position);
});

test('a jump clears the pause and a requested hunt keeps both sides of the chase', () => {
  const giant = actor(0, -120, 36);
  const chaser = actor(0, -150, 8);
  const shoal = actor(0, -160, 1);
  const { director, camera, step } = flight({ crowns: [giant], chasers: [chaser], shoals: [shoal] });
  assert.deepEqual(step(), [giant]);
  camera.position.z = -96;
  giant.group.position.x = 160;
  assert.deepEqual(step(), []);
  camera.position.z = 120;
  assert.ok(step().includes(giant));
  director.huntTime = 9;
  assert.deepEqual(new Set(step()), new Set([shoal, chaser]));
});

test('an offscreen animal leaves neither a detached trail mesh nor glowing spores', () => {
  const seed = actor(0, -100, 5);
  seed.trail = { mesh: new Group() };
  const { eco, step } = flight({ seeds: [seed] });
  assert.deepEqual(step(), [seed]);
  seed.group.position.x = 500;
  assert.deepEqual(step(), []);
  assert.equal(seed.group.visible, false);
  assert.equal(seed.trail.mesh.visible, false);
  assert.equal(eco.hunterTrails.meta[3], 0);
});
