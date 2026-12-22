import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { PAINTED_SKIES, PaintedSky, pickSkies } from '../src/rendering/paintedSky.js';
import { BIOMES } from '../src/world/biomes.js';

const all = new Float32Array(11).fill(1);
const share = (p, i) => p.cover * (p.a === i ? 1 - p.mix : p.b === i ? p.mix : 0);

test('every biome has its own painting', () => {
  assert.equal(PAINTED_SKIES.length, BIOMES.length);
  assert.equal(new Set(PAINTED_SKIES.map(s => s.file)).size, BIOMES.length);
  for (const { file, sunU } of PAINTED_SKIES) {
    assert.ok(existsSync(new URL(`../public/assets/sky/${file}.webp`, import.meta.url)), file);
    assert.ok(sunU > 0.4 && sunU < 0.6, file);
  }
});

test('a biome change dissolves from one painting to the other without a jump', () => {
  const w = new Float32Array(11);
  let last = null;
  for (let t = 0; t <= 1.0001; t += 0.01) {
    w.fill(0); w[2] = 1 - t; w[8] = t;
    const p = { ...pickSkies(w, all) };
    assert.ok(Math.abs(p.cover - 1) < 1e-6);
    if (last) for (const i of [2, 8]) assert.ok(Math.abs(share(p, i) - share(last, i)) < 0.03, `t=${t}`);
    last = p;
  }
  assert.ok(share(last, 8) > 0.999);
});

test('a third biome can take over second place without a jump', () => {
  let last = null;
  for (let t = 0; t <= 1; t += 0.01) {
    const w = new Float32Array(11);
    w[0] = 0.5; w[4] = 0.3 - 0.1 * t; w[7] = 0.2 + 0.1 * t;
    const p = { ...pickSkies(w, all) };
    if (last) for (const i of [0, 4, 7]) assert.ok(Math.abs(share(p, i) - share(last, i)) < 0.03, `t=${t}`);
    last = p;
  }
});

test('the live sky stays until a painting has arrived', () => {
  const ready = new Float32Array(11);
  const w = new Float32Array(11); w[3] = 0.4; w[5] = 0.6;
  assert.equal(pickSkies(w, ready).cover, 0);
  ready[3] = 1;
  const p = pickSkies(w, ready);
  assert.ok(Math.abs(p.cover - 0.4) < 1e-6);
  assert.ok(Math.abs(share(p, 3) - 0.4) < 1e-6 && share(p, 5) === 0);
});

test('only a few paintings are held in video memory', t => {
  globalThis.createImageBitmap = () => {}; globalThis.location = { search: '' };
  t.after(() => { delete globalThis.createImageBitmap; delete globalThis.location; });
  let freed = 0;
  const sky = new PaintedSky({});
  sky._load = i => { sky.slots[i] = { texture: { image: {}, dispose() { freed++; } }, seen: 0, failed: false }; };
  for (let i = 0; i < 11; i++) {
    const w = new Float32Array(11); w[i] = 1;
    for (let f = 0; f < 90; f++) sky.update(w, 1 / 30);
    assert.equal(sky.pick.a, i); assert.equal(sky.pick.cover, 1);
    assert.ok(sky.slots.filter(Boolean).length <= 3);
  }
  assert.equal(freed, 8);
});
