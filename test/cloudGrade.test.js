import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { blendGrades, blendHaze, CLOUD_GRADES, CLOUD_HAZE, GRADE_LEVELS } from '../src/rendering/cloudGrade.js';
import { PAINTED_SKIES } from '../src/rendering/paintedSky.js';

test('every painting has a curve that never turns light into shadow', () => {
  assert.equal(CLOUD_GRADES.length, PAINTED_SKIES.length);
  assert.equal(CLOUD_HAZE.length, PAINTED_SKIES.length);
  for (const [n, curve] of CLOUD_GRADES.entries()) {
    assert.equal(curve.length, GRADE_LEVELS.length);
    const light = curve.map(([r, g, b], i) =>
      GRADE_LEVELS[i] + Math.log2(0.2126 * 2 ** r + 0.7152 * 2 ** g + 0.0722 * 2 ** b));
    for (let i = 1; i < light.length; i++) assert.ok(light[i] > light[i - 1], `${PAINTED_SKIES[n].file} at ${GRADE_LEVELS[i]}`);
  }
});

test('curves and haze blend with the biome weights', () => {
  const out = GRADE_LEVELS.map(() => new Vector3());
  const weights = new Float32Array(CLOUD_GRADES.length);
  weights[1] = 1.5; weights[4] = 0.5; // not normalised on purpose
  blendGrades(weights, out);
  out.forEach((v, k) => {
    assert.ok(Math.abs(v.x - (0.75 * CLOUD_GRADES[1][k][0] + 0.25 * CLOUD_GRADES[4][k][0])) < 1e-6);
    assert.ok(Math.abs(v.z - (0.75 * CLOUD_GRADES[1][k][2] + 0.25 * CLOUD_GRADES[4][k][2])) < 1e-6);
  });
  assert.ok(Math.abs(blendHaze(weights) - (0.75 * CLOUD_HAZE[1] + 0.25 * CLOUD_HAZE[4])) < 1e-6);
  assert.equal(blendHaze(null), 0);
});
