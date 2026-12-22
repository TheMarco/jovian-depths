import test from 'node:test';
import assert from 'node:assert/strict';
import { FarLightning, MAX_FAR_STRIKES, STORM_CELLS } from '../src/world/farLightning.js';
import { PAINTED_SKIES } from '../src/rendering/paintedSky.js';

const DEG = Math.PI / 180;
const bearingOf = u => (u - 0.5) * Math.PI * 2;
const seeded = (s = 7) => () => (s = (s * 16807) % 2147483647) / 2147483647;

test('every painting but the aurora has storm cells, with bolts that fall from cloud to below it', () => {
  assert.equal(STORM_CELLS.length, PAINTED_SKIES.length);
  for (const [biome, cells] of STORM_CELLS.entries()) {
    assert.equal(cells.length > 0, biome !== 4, 'only the aurora sky has no storm');
    for (const c of cells) {
      assert.ok(c.u[0] < c.u[1] && c.glow[0] < c.glow[1]);
      if (c.bolts > 0) assert.ok(c.base[0] > c.foot, 'a bolt needs a base above its foot');
    }
  }
});

test('auroras and curtains of ice crystals never flash', () => {
  const far = new FarLightning(seeded());
  assert.equal(far.strike(4, bearingOf, 0), null);
  for (let t = 0; t < 300; t += 1 / 30) assert.equal(far.update(1 / 30, 1, 1, 4, bearingOf, 0), null);
  assert.equal(far.count, 0);
  // The crystals fall across the right side of the Diamond Rain picture.
  assert.ok(STORM_CELLS[9].every(c => c.u[1] < 0.6));
});

test('far strikes stay inside their painted storm', () => {
  const far = new FarLightning(seeded());
  STORM_CELLS.forEach((cells, biome) => {
    if (!cells.length) return;
    for (let n = 0; n < 60; n++) {
      far.strike(biome, bearingOf, 0);
      const i = far.strikes.findIndex(s => s.age === 0);
      const u = far.path[i].x / (Math.PI * 2) + 0.5, height = far.path[i].y / DEG;
      assert.ok(cells.some(c => {
        const across = c.at ? [Math.min(c.at[0], c.u[0]), Math.max(c.at[1], c.u[1])] : c.u;
        const band = [Math.min(c.glow[0], c.base?.[0] ?? 90), Math.max(c.glow[1], c.base?.[1] ?? 0)];
        return u >= across[0] - 1e-6 && u <= across[1] + 1e-6 && height >= band[0] - 1e-6 && height <= band[1] + 1e-6;
      }), `biome ${biome}: ${u.toFixed(3)} ${height.toFixed(1)}`);
      far.update(0.2, 0, 1, biome, bearingOf, 0);
    }
  });
});

test('strikes flicker and go dark within a second, and none start without a painting', () => {
  const far = new FarLightning(seeded(3));
  far.strike(6, bearingOf, 0);
  far.update(0.01, 0, 1, 6, bearingOf, 0);
  assert.ok(far.count >= 1 && far.glow.some(g => g.w > 0.3));
  for (let t = 0; t < 1; t += 1 / 60) far.update(1 / 60, 0, 1, 6, bearingOf, 0);
  assert.equal(far.count, 0);
  assert.ok(far.glow.every(g => g.w === 0));
  for (let t = 0; t < 60; t += 1 / 30) assert.equal(far.update(1 / 30, 1, 0, 6, bearingOf, 0), null);
  assert.equal(far.count, 0);
});

test('a stormy realm strikes far more often, and thunder leaves room to breathe', () => {
  const tally = storm => {
    const far = new FarLightning(seeded(11));
    let flashes = 0, thunder = 0;
    const strike = far.strike.bind(far);
    far.strike = (...a) => { flashes++; return strike(...a); };
    for (let t = 0; t < 300; t += 1 / 30) if (far.update(1 / 30, storm, 1, 6, bearingOf, 0)) thunder++;
    assert.ok(far.count <= MAX_FAR_STRIKES);
    return { flashes, thunder };
  };
  const calm = tally(0.25), wild = tally(0.85);
  assert.ok(wild.flashes > calm.flashes * 3);
  assert.ok(calm.flashes > 10 && wild.thunder < 300 / 4 && wild.thunder > 20);
});
