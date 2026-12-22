import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Mesh, PerspectiveCamera } from 'three';
import { EncounterDirector } from '../src/entities/encounterDirector.js';
import { AIR_END, AIR_START, airFade } from '../src/entities/visibility.js';

function actor(x, z, scale, more = {}) {
  const group = new Group();
  group.position.set(x, 0, z);
  group.scale.setScalar(scale);
  return { group, presence: 1, ...more };
}

function flight({ crowns = [], seeds = [], chasers = [], shoals = [], cloudAt = null }) {
  const camera = new PerspectiveCamera(65, 16 / 9);
  const eco = {
    hunters: seeds, floaters: [], medusas: [], siphonophores: [], cycloneKites: [],
    radiolarians: [], crownAnemones: [],
    hunterTrails: { sporesPerHunter: 1, meta: new Float32Array(seeds.length * 4) },
  };
  const hunt = { combDragons: chasers, stormShrikes: [], shoals, staged: 0 };
  const director = new EncounterDirector(eco, { crowns, lattices: [], spireFormation: { members: [] } }, hunt);
  director.cloudAt = cloudAt;
  function step(dt = 1 / 30, times = 1) {
    for (let i = 0; i < times; i++) {
      // Each simulator shows everything that may live here before selection.
      for (const c of director.catalog) {
        const lives = c.actor.here || c.actor.presence > 0.008;
        for (const o of c.objects) o.visible = lives;
        for (const u of c.soft) u.value = 1;
      }
      eco.hunterTrails.meta.fill(1);
      director.update(camera, dt, 0.2, 0);
    }
    return director.kept.map(c => c.actor);
  }
  return { director, camera, step, eco, hunt };
}

test('an animal in plain view neither appears nor vanishes, whatever changes', () => {
  const near = actor(0, -120, 40);
  const { director, step } = flight({ crowns: [near] });
  assert.deepEqual(step(), [near]);
  // The realm changes, a hunt starts, a storm of time passes: it stays.
  near.presence = 0;
  director.huntTime = 9;
  step(1 / 30, 900);
  assert.equal(near.group.visible, true);
  assert.equal(near.group.scale.x, 40);
  // A second one that comes to live here has to wait until nobody looks.
  const { director: d2, step: s2, camera } = flight({ crowns: [near, actor(150, -260, 20, { presence: 0 })] });
  near.presence = 1;
  s2();
  d2.catalog[1].actor.presence = 1;
  s2(1 / 30, 300);
  assert.equal(d2.catalog[1].actor.group.visible, false);
  camera.rotation.y = 1.7; // look away to the left
  camera.updateMatrixWorld();
  s2(1 / 30, 300);
  camera.rotation.y = 0;
  s2();
  assert.equal(near.group.visible, true, 'the first one is still where it was');
});

test('one that has left its realm is gone once it is out of sight', () => {
  const near = actor(0, -120, 30);
  const { camera, step } = flight({ crowns: [near] });
  step();
  near.presence = 0;
  camera.rotation.y = Math.PI;
  step();
  assert.equal(near.group.visible, false);
});

test('looking away for a moment does not make an animal disappear', () => {
  const near = actor(0, -150, 30);
  const { camera, step } = flight({ crowns: [near] });
  step();
  camera.rotation.y = Math.PI;
  step(1 / 30, 30 * 8);
  camera.rotation.y = 0;
  step();
  assert.equal(near.group.visible, true);
});

test('newcomers enter from the haze, and are complete before the air lets them show', () => {
  const near = actor(-60, -200, 30), far = actor(40, -(AIR_END + 60), 30);
  const { step } = flight({ crowns: [near, far] });
  assert.deepEqual(step(), [near]);
  step();
  assert.equal(far.here, true);
  assert.equal(far.group.visible, false, 'nothing to draw yet');
  far.group.position.z = -(AIR_END - 10);
  step();
  assert.equal(far.group.visible, true);
  assert.equal(far.group.scale.x, 30);
});

test('solid cloud hides an arrival, open air does not', () => {
  for (const [density, arrives] of [[1, true], [0, false]]) {
    const newcomer = actor(0, -300, 20, { presence: 0 });
    const { step } = flight({ crowns: [newcomer], cloudAt: p => (p.z < -100 && p.z > -220 ? density : 0) });
    step();
    newcomer.presence = 1;
    step(1 / 30, 20);
    assert.equal(newcomer.group.visible, arrives);
  }
});

test('glows dim behind the clouds that hide their bodies', () => {
  const seed = actor(0, -200, 5);
  const glow = new Mesh();
  glow.material = { transparent: true, uniforms: { uScaleFade: { value: 1 } } };
  seed.group.add(glow);
  let density = 0;
  const { step, eco } = flight({ seeds: [seed], cloudAt: () => density });
  step();
  assert.equal(glow.material.uniforms.uScaleFade.value, 1);
  density = 1;
  step(1 / 30, 120);
  assert.ok(glow.material.uniforms.uScaleFade.value < 0.05);
  assert.ok(eco.hunterTrails.meta[3] < 0.05);
});

test('a large passage leaves a quiet stretch, a jump clears it', () => {
  const near = actor(0, -100, 52), far = actor(40, -(AIR_END + 80), 32);
  const { director, camera, step } = flight({ crowns: [near, far] });
  far.presence = 0;
  step();
  assert.equal(director.showcaseTarget, near.group.position);
  near.group.position.z = 100;
  step();
  assert.equal(director.showcaseTarget, null);
  assert.ok(director.quietTime > 2);
  far.presence = 1;
  step();
  assert.ok(!far.here);
  step(1 / 30, 30 * 6);
  assert.equal(far.here, true);
  camera.position.z = -600;
  step();
  assert.equal(director.quietTime, 0);
  assert.equal(far.group.visible, true, 'a cut may recast the scene');
});

test('a staged chase flies in from beside the view', () => {
  const chaser = actor(-900, -100, 8), shoal = actor(-600, -100, 1);
  const { director, step } = flight({ chasers: [chaser], shoals: [shoal], crowns: [actor(0, -150, 30)] });
  step();
  director.huntTime = 9;
  chaser.group.position.set(-330, 0, -100);
  shoal.group.position.set(-260, 0, -100);
  const here = new Set(step());
  assert.ok(here.has(chaser) && here.has(shoal));
});

test('the autopilot is told to pass an animal that lies ahead', () => {
  const ahead = actor(6, -120, 40);
  const { director, step } = flight({ crowns: [ahead] });
  step(1 / 30, 2);
  assert.ok(director.clearance.x < -0.5, 'it is a little to the right, so pass on the left');
  ahead.group.position.x = 90;
  step();
  assert.equal(director.clearance.length(), 0);
});

test('the air takes over smoothly between its two distances', () => {
  assert.equal(airFade(AIR_START), 1);
  assert.equal(airFade(AIR_END), 0);
  for (let d = AIR_START; d < AIR_END; d += 10) assert.ok(airFade(d + 10) < airFade(d));
});
