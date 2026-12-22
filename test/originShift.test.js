import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BoxGeometry, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, Texture, Vector3,
} from 'three';
import { FlightController } from '../src/controls/flightController.js';
import { JovianEcosystem } from '../src/entities/creatures.js';
import { EncounterDirector } from '../src/entities/encounterDirector.js';
import { HuntersAndPreySystem } from '../src/entities/huntersAndPrey.js';
import { ScenarioMenagerieSystem } from '../src/entities/scenarioCreatures.js';
import { BiomeDirector } from '../src/world/biomes.js';
import { VortexStormSystem } from '../src/world/vortexStorms.js';
import { StormAndParticleSystem } from '../src/world/stormsAndParticles.js';
import { WeatherField } from '../src/world/weatherField.js';

const loader = { load: () => new Texture() };

function createFlight(t) {
  const original = { window: globalThis.window, document: globalThis.document };
  const target = { addEventListener() {}, removeEventListener() {} };
  globalThis.window = target;
  globalThis.document = target;
  t.after(() => Object.assign(globalThis, original));
  const canvas = { ...target, classList: { add() {}, remove() {}, toggle() {} } };
  return new FlightController(new PerspectiveCamera(62, 16 / 9, 0.5, 2600), canvas);
}

test('no animal moves relative to the probe when the flight origin wraps', () => {
  const scene = new Scene();
  const eco = new JovianEcosystem(scene, loader);
  const featured = new ScenarioMenagerieSystem(scene);
  const block = new Mesh(new BoxGeometry(), new MeshStandardMaterial());
  featured._spawnCrowns(block);
  featured._spawnLattices(block);
  featured._spawnSpires(block);
  const hunt = new HuntersAndPreySystem(scene, loader);
  const director = new EncounterDirector(eco, featured, hunt);
  const weather = new WeatherField();
  const camera = new PerspectiveCamera(62, 16 / 9, 0.5, 2600);
  camera.position.set(0, 0, -7990);
  const biomes = new BiomeDirector();
  const settings = { windMultiplier: 1, turbulenceMultiplier: 1 };
  const place = new Vector3(0, 0, -7990);
  let time = 0;
  const step = dt => {
    time += dt;
    const biome = biomes.update(place, time, dt);
    weather.update(dt, place, biome, 0.3, settings);
    eco.update(dt, time, camera.position, biome, 0.3, 1, [], weather);
    featured.update(dt, time, camera.position, biome, 0.3, 1, [], 0, weather);
    hunt.update(dt, time, camera.position, biome, 0.3, 1, [], new Vector3(0, 0, -1), weather);
    director.update(camera, dt, 0.3);
    weather.trackWake(dt, director.lead);
  };
  for (let i = 0; i < 180; i++) step(1 / 60);

  const visible = director.catalog.filter(c => c.root.visible);
  assert.ok(visible.length > 0);
  const before = director.catalog.map(c => ({
    weight: c.weight, offset: c.point.clone().sub(camera.position),
  }));
  const wake = weather.wakeFlow.w;
  const shift = new Vector3(0, 0, 4096);
  camera.position.add(shift);
  for (const system of [eco, featured, director, weather]) system.shiftOrigin(shift);
  step(1 / 60);

  director.catalog.forEach((c, i) => {
    if (!visible.includes(c)) return;
    const moved = c.point.clone().sub(camera.position).distanceTo(before[i].offset);
    assert.ok(moved < 4, `${c.role} ${i} jumped ${moved.toFixed(1)} m`);
    assert.ok(Math.abs(c.weight - before[i].weight) < 0.1, `${c.role} ${i} blinked`);
  });
  assert.ok(weather.wakeFlow.w >= wake * 0.9);
});

test('funnels, lightning and fireballs keep their place across a wrap', () => {
  const scene = new Scene();
  const vortices = new VortexStormSystem(scene, {}, loader);
  const storms = new StormAndParticleSystem(scene, loader, {});
  const camera = new Vector3(0, 0, -8000), forward = new Vector3(0, 0, -1);
  const biome = new BiomeDirector().update(new Vector3(), 0, 0.016);
  storms.triggerSuperbolt(camera, forward, biome);
  storms.triggerBolide(camera, forward, biome);
  const bolt = storms._bolts.find(slot => slot.active);
  const points = [bolt.pos, storms._bolide.startPos, storms._bolide.endPos, ...vortices.vortices.map(v => v.pos)];
  const before = points.map(p => p.clone().sub(camera));
  const vertex = new Vector3().fromBufferAttribute(bolt.buffers.posAttr, 0).sub(camera);

  const shift = new Vector3(0, 0, 4096);
  camera.add(shift);
  storms.shiftOrigin(shift);
  vortices.shiftOrigin(shift);
  points.forEach((p, i) => assert.ok(p.clone().sub(camera).distanceTo(before[i]) < 0.01));
  const after = new Vector3().fromBufferAttribute(bolt.buffers.posAttr, 0).sub(camera);
  assert.ok(after.distanceTo(vertex) < 0.01);
});

test('a wrap is reported once, even when a vista glide starts on the next frame', t => {
  const flight = createFlight(t);
  flight.camera.position.z = -8001;
  flight.update(1 / 60, 10);
  assert.equal(flight.lastOriginShift.z, 4096);
  flight.glideToVista([0, 100, 0], [0, 100, -400]);
  flight.update(1 / 60, 10.02);
  assert.equal(flight.lastOriginShift.lengthSq(), 0);
});
