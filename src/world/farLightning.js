import { MathUtils, Vector4 } from 'three';

/**
 * Lightning inside the painted storms on the horizon.
 *
 * Each cell marks a storm cloud in one of the paintings: where it lies across
 * the picture (0 to 1), the band of elevations that lights up from inside, and
 * the cloud base that bolts fall from, down to `foot`. Angles are in degrees
 * above the horizon. `bolts` is the share of strikes that show a channel, the
 * rest only glow. Same order as BIOMES.
 */
export const STORM_CELLS = [
  [ // Ammonia Citadels
    { u: [0.09, 0.37], glow: [9, 20], base: [11, 16], foot: 1.5, bolts: 0.35, weight: 1.5 },
    { u: [0.62, 0.93], glow: [3, 8], base: [5.5, 7.5], foot: 0.5, bolts: 0.4, weight: 1 },
  ],
  [ // Great Red Cyclone
    { u: [0.15, 0.40], glow: [7, 28], base: [12, 18], at: [0.31, 0.44], foot: 2, bolts: 0.3, weight: 1.6 },
    { u: [0.58, 0.72], glow: [5, 16], base: [9, 13], foot: 1, bolts: 0.3, weight: 1 },
  ],
  [ // Rose-Gold Alpenglow
    { u: [0.10, 0.27], glow: [10, 20], base: [9, 11], foot: 4, bolts: 0.2, weight: 1 },
    { u: [0.62, 0.86], glow: [6, 22], bolts: 0, weight: 1 },
  ],
  [ // Turquoise Ice Stratosphere
    { u: [0.18, 0.27], glow: [5, 16], bolts: 0, weight: 1 },
  ],
  [ // Sulfur Aurora Belt
    { u: [0.68, 0.86], glow: [1, 3.5], bolts: 0, weight: 1, size: 0.55 },
    { u: [0.06, 0.30], glow: [1, 3.5], bolts: 0, weight: 1, size: 0.55 },
  ],
  [ // Amber Abyssal Soup
    { u: [0.06, 0.36], glow: [6, 28], base: [12, 15], at: [0.34, 0.41], foot: 3, bolts: 0.25, weight: 1.4 },
    { u: [0.68, 0.96], glow: [3, 15], bolts: 0, weight: 1 },
  ],
  [ // Obsidian Supercell
    { u: [0.09, 0.33], glow: [7, 22], base: [8, 14], foot: -0.3, bolts: 0.62, weight: 2 },
    { u: [0.55, 0.93], glow: [8, 24], base: [6, 8], foot: -0.3, bolts: 0.5, weight: 1.2 },
  ],
  [ // Emerald Phosphine Depths
    { u: [0.21, 0.34], glow: [17, 31], bolts: 0, weight: 1.2 },
    { u: [0.68, 0.76], glow: [10, 21], bolts: 0, weight: 0.8 },
    { u: [0.79, 0.90], glow: [14, 29], bolts: 0, weight: 1 },
    { u: [0.40, 0.66], glow: [14, 24], base: [11, 15], foot: 0.5, bolts: 0.7, weight: 0.7 },
  ],
  [ // Crimson Plasma Squall
    { u: [0.02, 0.38], glow: [10, 27], base: [13, 20], foot: 4, bolts: 0.5, weight: 1.6 },
    { u: [0.54, 0.80], glow: [10, 24], base: [9, 12], foot: 0, bolts: 0.6, weight: 1.4 },
  ],
  [ // Crystal Diamond Rain
    { u: [0.15, 0.27], glow: [5, 28], base: [10, 14], at: [0.25, 0.34], foot: 1.5, bolts: 0.3, weight: 1.4 },
    { u: [0.29, 0.46], glow: [2, 11], bolts: 0, weight: 0.8 },
    { u: [0.68, 0.94], glow: [16, 30], bolts: 0, weight: 0.7 },
  ],
  [ // Cosmos Twilight Canyon
    { u: [0.22, 0.38], glow: [6, 28], bolts: 0, weight: 1.5 },
    { u: [0.57, 0.64], glow: [4, 12], base: [8, 10], foot: 1, bolts: 0.35, weight: 0.8 },
    { u: [0.67, 0.73], glow: [4, 11], base: [7, 9], foot: 1, bolts: 0.35, weight: 0.7 },
    { u: [0.76, 0.83], glow: [3, 10], base: [6, 8], foot: 1, bolts: 0.35, weight: 0.7 },
  ],
];

export const MAX_FAR_STRIKES = 3;
const DEG = Math.PI / 180;

export class FarLightning {
  constructor(random = Math.random) {
    this.random = random;
    this.strikes = Array.from({ length: MAX_FAR_STRIKES }, () => ({ age: 9, life: 0, biome: -1, power: 0, bolt: 0, again: [], light: 0 }));
    // Uniform values. glow: bearing, elevation, radius, light. path: bearing and
    // elevation of both ends. look: seed, brightness of the channel, slant of the forks.
    this.glow = this.strikes.map(() => new Vector4());
    this.path = this.strikes.map(() => new Vector4());
    this.look = this.strikes.map(() => new Vector4());
    this.count = 0;
    this.timer = 1.5;
    this.hush = 0; // seconds until the next thunder of its own
    this.event = { distance: 0, pan: 0, intensity: 0 };
  }

  _range([a, b]) { return a + (b - a) * this.random(); }

  /** Start a strike in a painted storm of this biome. `bearingOf(u)` turns a place in the picture into a world bearing. */
  strike(biome, bearingOf, facing = null) {
    const cells = STORM_CELLS[biome];
    if (!cells?.length) return null;
    // Favour the storm that the viewer is looking at.
    let total = 0;
    const shares = cells.map(c => {
      const off = facing === null ? 0 : Math.cos(bearingOf((c.u[0] + c.u[1]) / 2) - facing);
      return total += c.weight * (facing === null ? 1 : 0.12 + Math.max(0, off) ** 2 * 3);
    });
    const pick = this.random() * total;
    const cell = cells[Math.max(0, shares.findIndex(s => pick <= s))];
    // Reuse the strike that is furthest gone.
    const spent = s => s.life ? s.age / s.life : Infinity;
    const index = this.strikes.reduce((best, s, i) => spent(s) > spent(this.strikes[best]) ? i : best, 0);
    const s = this.strikes[index];
    const bolt = this.random() < cell.bolts;
    const u = this._range(bolt && cell.at ? cell.at : cell.u);
    const bearing = bearingOf(u);
    const top = bolt ? this._range(cell.base) : this._range(cell.glow);
    const size = (cell.size ?? 1) * (0.6 + 0.8 * this.random());
    s.age = 0;
    s.life = 0.45 + 0.5 * this.random();
    s.biome = biome;
    s.power = 0.55 + 0.45 * this.random();
    s.bolt = bolt ? 0.7 + 0.3 * this.random() : 0;
    s.again = [0.09 + 0.07 * this.random(), 0.2 + 0.12 * this.random(), this.random() < 0.5 ? 0.38 + 0.1 * this.random() : 9];
    this.glow[index].set(bearing, (top + (bolt ? 1.5 : 0)) * DEG, 6.5 * size * DEG, 0);
    const drop = bolt ? top - cell.foot : 0;
    this.path[index].set(bearing, top * DEG, bearing + (this.random() - 0.5) * drop * 0.5 * DEG, bolt ? cell.foot * DEG : top * DEG);
    this.look[index].set(this.random() * 97, 0, this.random() < 0.5 ? -1 : 1, 0);
    const side = facing === null ? 0 : Math.sin(bearing - facing);
    Object.assign(this.event, { distance: 1050 + 900 * this.random(), pan: side, intensity: 0.16 + 0.2 * s.power * (bolt ? 1 : 0.6) });
    return this.event;
  }

  /**
   * Advance by `dt`. `storm` is 0 to 1 and `cover` says how much of the painting
   * is up. Returns a thunder event now and then: not every flash is heard.
   */
  update(dt, storm, cover, biome, bearingOf, facing) {
    let event = null;
    this.hush -= dt;
    if (cover > 0.5 && storm > 0.02 && biome >= 0) {
      this.timer -= dt;
      if (this.timer <= 0) {
        const struck = this.strike(biome, bearingOf, facing);
        if (struck && this.hush <= 0) {
          event = struck;
          this.hush = 4 + 5 * this.random();
        }
        const mean = MathUtils.clamp(1.25 / storm ** 1.4, 1.1, 18);
        this.timer = mean * (0.35 + 1.3 * this.random());
        // Storms like to answer a flash with another one.
        if (this.random() < 0.3) this.timer = Math.min(this.timer, 0.25 + 0.5 * this.random());
      }
    }
    this.count = 0;
    this.strikes.forEach((s, i) => {
      s.age += dt;
      let light = 0;
      if (s.age < s.life) {
        light = Math.exp(-s.age * 13);
        for (const [k, t] of s.again.entries()) if (s.age > t) light = Math.max(light, (0.85 - 0.2 * k) * Math.exp(-(s.age - t) * 11));
        light *= 1 - MathUtils.smoothstep(s.age, s.life * 0.7, s.life);
        this.count = i + 1;
      }
      s.light = light;
      this.glow[i].w = light * s.power;
      this.look[i].y = MathUtils.smoothstep(light, 0.06, 0.5) * s.bolt;
    });
    return event;
  }
}
