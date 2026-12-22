import assert from 'node:assert/strict';
import test from 'node:test';
import { Group, Vector3, Vector4 } from 'three';
import { fluxSpire, gasCells, helixCrown, ionLattice, windSpiral } from '../src/entities/alienForms.js';
import { ColonyResponse } from '../src/entities/colonyResponse.js';
import { WeatherField } from '../src/world/weatherField.js';

test('rounded colonies and small swimmers have finite unit normals even at closed poles', () => {
  for (const shape of [helixCrown, ionLattice, fluxSpire,
    () => windSpiral('aPreyData', 3, 3, 0.64, 1.75, 0.52, 12),
    () => gasCells('aSpineData', 3, 11, 7, 0.068, 1.0, 44)]) {
    const geometry = shape();
    const { position, normal } = geometry.attributes;
    assert.ok(position.array.every(Number.isFinite));
    assert.equal(normal.count, position.count);
    const n = new Vector3();
    for (let i = 0; i < normal.count; i++) {
      if (Math.abs(n.fromBufferAttribute(normal, i).lengthSq() - 1) < 1e-4) continue;
      assert.fail(`${shape.name} has an invalid normal at vertex ${i}`);
    }
    geometry.dispose();
  }
});

function member(x) {
  return {
    group: new Group(), worldPos: new Vector3(x, 0, 0), baseScale: 60,
    uniforms: { uScSignal: { value: 0 }, uScRhythm: { value: 0 }, uScImpulse: { value: new Vector4(0, 0, 0, 0) } },
  };
}

test('nearby colonies synchronize gradually while distant ones keep their own rhythm', () => {
  const colony = new ColonyResponse(), isolated = new ColonyResponse();
  const a = member(0), b = member(80), far = member(510), solo = member(510);
  far.uniforms.uScPhase = { value: 1.02 };
  solo.uniforms.uScPhase = { value: 1.02 };
  for (const actor of [a, b, far]) colony.add(actor);
  isolated.add(solo);
  let early = 0, late = 0;
  for (let i = 0; i < 840; ++i) {
    colony.update(1 / 60, i / 60, null, []);
    isolated.update(1 / 60, i / 60, null, []);
    const delta = Math.abs(a.uniforms.uScRhythm.value - b.uniforms.uScRhythm.value);
    if (i < 240) early += delta;
    if (i >= 600) late += delta;
    assert.equal(far.uniforms.uScRhythm.value, solo.uniforms.uScRhythm.value);
  }
  assert.ok(early > 10 && late < early * 0.35);
});

test('an ambient signal propagates once to nearby members and does not loop', () => {
  const colony = new ColonyResponse();
  const a = member(0), b = member(95), c = member(320);
  for (const actor of [a, b, c]) colony.add(actor);
  colony.signal(a, 0);
  colony.update(1 / 60, 0, null, []);
  colony.update(1 / 60, 0.38, null, []);
  assert.equal(a.uniforms.uScSignal.value, 1);
  assert.equal(b.uniforms.uScSignal.value, 0);
  colony.update(1 / 60, 0.83, null, []);
  colony.update(1 / 60, 1.25, null, []);
  assert.ok(b.uniforms.uScSignal.value > 0.9);
  assert.equal(c.uniforms.uScSignal.value, 0);
  colony.update(1 / 60, 4, null, []);
  assert.equal(a.uniforms.uScSignal.value + b.uniforms.uScSignal.value, 0);
});

test('a close discharge overrides probe attraction, then the response subsides', () => {
  const colony = new ColonyResponse(), a = member(0);
  colony.add(a);
  const probe = new Vector3(100, 0, 0);
  colony.update(0.1, 0, probe, []);
  assert.ok(a.group.position.x > 0);
  const strike = { pos: new Vector3(35, 0, 0), intensity: 1 };
  colony.update(0.1, 0.1, probe, [strike]);
  assert.ok(a.group.position.x < 0);
  assert.ok(a.uniforms.uScImpulse.value.w > 0);
  for (let i = 1; i <= 90; i++) {
    a.worldPos.setScalar(0);
    colony.update(0.1, 0.1 + i / 10, null, []);
  }
  assert.ok(a.uniforms.uScImpulse.value.length() < 0.001);
});

test('wake follows the visible animal and resets on a wrap instead of crossing the sky', () => {
  const weather = new WeatherField();
  const lead = { actor: member(0), point: new Vector3(), r: 40, weight: 1, size: 0.22 };
  for (let i = 0; i < 60; i++) {
    lead.point.z -= 0.6;
    weather.trackWake(1 / 60, lead);
  }
  assert.ok(weather.wakeFlow.z > 0.9 && weather.wakeFlow.w > 0.8);
  assert.ok(weather.wakeLight.z > 0);
  lead.point.z += 1600;
  weather.trackWake(1 / 60, lead);
  assert.ok(weather.wakeFlow.w < 0.06);
  for (let i = 0; i < 120; i++) weather.trackWake(1 / 60, null);
  assert.equal(weather.wakeFlow.w, 0);
});
