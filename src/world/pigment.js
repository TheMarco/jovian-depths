// Shared Gray-Scott mask, grown once on a periodic grid at startup.

const SEED = 0x9e3779b9;
const FEED = 0.037;
const KILL = 0.06;
const DIFF_U = 0.16;
const DIFF_V = 0.08;
const TARGET_UPDATES = 3200000;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function paintDisc(u, v, size, cx, cy, radius, uVal, vVal) {
  const r2 = radius * radius;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > r2) continue;
      const x = (((cx + dx) % size) + size) % size;
      const y = (((cy + dy) % size) + size) % size;
      const i = y * size + x;
      u[i] = uVal;
      v[i] = vVal;
    }
  }
}

export function createPigmentTile(size = 128) {
  if (!Number.isInteger(size) || size < 16) {
    throw new RangeError(`createPigmentTile: size must be an integer >= 16, got ${size}`);
  }
  const n = size * size;
  const iters = Math.min(800, Math.max(80, Math.round(TARGET_UPDATES / n)));

  let u = new Float32Array(n).fill(1);
  let v = new Float32Array(n);
  let nextU = new Float32Array(n);
  let nextV = new Float32Array(n);

  const rand = mulberry32(SEED ^ (size * 0x85ebca6b));
  const blobR = Math.max(2, Math.round(size / 32));
  const blobs = Math.max(5, Math.round(n / 2400));

  // Scattered spot seeds at deterministic pseudo-random positions (no grid).
  for (let b = 0; b < blobs; b++) {
    const cx = Math.floor(rand() * size);
    const cy = Math.floor(rand() * size);
    paintDisc(u, v, size, cx, cy, blobR, 0.25, 0.5);
  }

  // A few short deterministic random-walk streaks to encourage branching bands.
  const streaks = Math.max(6, Math.round(size / 7));
  const stride = Math.max(10, Math.round(size / 5));
  for (let s = 0; s < streaks; s++) {
    let x = Math.floor(rand() * size);
    let y = Math.floor(rand() * size);
    let dir = Math.floor(rand() * 4);
    for (let step = 0; step < stride; step++) {
      paintDisc(u, v, size, x, y, Math.max(1, blobR - 1), 0.25, 0.5);
      dir = (dir + (rand() < 0.21 ? (rand() < 0.5 ? 1 : 3) : 0)) & 3;
      x = (x + (dir === 0 ? 1 : dir === 2 ? -1 : 0) + size) % size;
      y = (y + (dir === 1 ? 1 : dir === 3 ? -1 : 0) + size) % size;
    }
  }

  // Gray-Scott integration with a 9-point periodic Laplacian (tileable).
  for (let iter = 0; iter < iters; iter++) {
    for (let y = 0; y < size; y++) {
      const yUp = ((y - 1 + size) % size) * size;
      const yMid = y * size;
      const yDn = ((y + 1) % size) * size;
      for (let x = 0; x < size; x++) {
        const xL = ((x - 1 + size) % size);
        const xR = ((x + 1) % size);
        const i = yMid + x;
        const uc = u[i];
        const vc = v[i];
        const lapU =
          0.2 * (u[yMid + xR] + u[yMid + xL] + u[yDn + x] + u[yUp + x]) +
          0.05 * (u[yDn + xR] + u[yDn + xL] + u[yUp + xR] + u[yUp + xL]) -
          uc;
        const lapV =
          0.2 * (v[yMid + xR] + v[yMid + xL] + v[yDn + x] + v[yUp + x]) +
          0.05 * (v[yDn + xR] + v[yDn + xL] + v[yUp + xR] + v[yUp + xL]) -
          vc;
        const uvv = uc * vc * vc;
        nextU[i] = uc + DIFF_U * lapU - uvv + FEED * (1 - uc);
        nextV[i] = vc + DIFF_V * lapV + uvv - (FEED + KILL) * vc;
      }
    }
    const tmpU = u;
    u = nextU;
    nextU = tmpU;
    const tmpV = v;
    v = nextV;
    nextV = tmpV;
  }

  // Robust percentile stretch of the V field to a full 0..255 byte mask.
  // Min/max would let a few extreme spikes crush the bulk pattern, so map
  // the 1st/99th percentiles to 0/255 and clip: background stays dark while
  // islands and bands spread across the mid and bright range.
  const sorted = Float32Array.from(v);
  sorted.sort();
  const q = (p) => sorted[Math.min(n - 1, Math.floor(p * n))];
  const lo = q(0.01);
  const hi = q(0.99);
  const out = new Uint8Array(n);
  if (!(hi - lo > 1e-9)) return out; // Degenerate fallback (should not happen).
  const inv = 255 / (hi - lo);
  for (let i = 0; i < n; i++) {
    const t = (v[i] - lo) * inv;
    out[i] = t <= 0 ? 0 : t >= 255 ? 255 : Math.round(t);
  }
  return out;
}
