import * as THREE from 'three';

// A sparse column is empty above the highest possible cloud in its footprint.
// Pad by one texel on every side for bilinear filtering across block and world
// seams. Round UP to whole 2 m slices. Build from the quantized GPU bytes.
export function buildCloudCeilings(weather, size) {
  const side = size / 8;
  const caps = new Uint8Array(side * side);
  for (let y = 0; y < side; ++y) {
    for (let x = 0; x < side; ++x) {
      let max = 0;
      for (let j = -1; j <= 8; ++j) {
        const row = ((y * 8 + j + size) % size) * size;
        for (let i = -1; i <= 8; ++i) {
          const p = (row + (x * 8 + i + size) % size) * 4;
          max = Math.max(max, 195 * weather[p + 3] + 145 * weather[p]);
        }
      }
      caps[y * side + x] = Math.ceil(max / 510);
    }
  }
  return caps;
}

/**
 * High-speed seamless 3D volumetric cloud & smoke texture synthesizer (WebGL2 Data3DTexture):
 * - shapeTex (64^3 RGBA): Nubis Perlin-Worley macro mass (R), multi-octave turbulent ridged/billowed
 *   smoke FBM (G), anisotropic fibrous cirrus/stratus sheet noise (B), macro canyon/vortex flow (A).
 * - billowTex (64^3 RGBA): outward density gradient (RGB) and rounded turrets (A).
 * - detailTex (64^3 RGBA): Crisp Worley cauliflower florets (R), multi-octave turbulent smoke FBM (G),
 *   ultra-fine fibrous wispy smoke filaments (B), ridged turbulent smoke creases/veins (A).
 * - curlTex (48^3 RGBA): Analytical finite-difference divergence-free 3D Curl vector field (RGB, 0.5 = 0)
 *   computed from 3 independent seamless 3D vector potentials + vorticity magnitude (A).
 *
 * Pre-baked power-of-2 gradient lattices & hoisted loop invariants keep startup well under 450ms.
 */

// 16 canonical Ken Perlin 3D edge gradients (branchless typed-array lookup)
const GRAD_X = new Int8Array([1, -1, 1, -1, 1, -1, 1, -1, 0, 0, 0, 0, 1, -1, 0, 0]);
const GRAD_Y = new Int8Array([1, 1, -1, -1, 0, 0, 0, 0, 1, -1, 1, -1, 1, 1, -1, -1]);
const GRAD_Z = new Int8Array([0, 0, 0, 0, 1, 1, -1, -1, 1, 1, -1, -1, 0, 0, 1, -1]);

function hashInt3(x, y, z, seed) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + seed * 1597334677) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function hashFloat3(x, y, z, seed) {
  return hashInt3(x, y, z, seed) * 2.3283064365386963e-10; // / 2^32
}

function buildGradLattice(px, py, pz, seed) {
  const lat = new Uint8Array(px * py * pz);
  let i = 0;
  for (let z = 0; z < pz; z++) {
    for (let y = 0; y < py; y++) {
      for (let x = 0; x < px; x++) {
        lat[i++] = hashInt3(x, y, z, seed) & 15;
      }
    }
  }
  return lat;
}

// Precompute reusable 1D interpolation tables for fast 3D Perlin sampling on fixed grids
function buildAxisLUT(size, period) {
  const mask = period - 1;
  const i0 = new Int32Array(size);
  const i1 = new Int32Array(size);
  const d0 = new Float32Array(size);
  const d1 = new Float32Array(size);
  const u = new Float32Array(size);
  const invSize = 1.0 / size;
  for (let i = 0; i < size; i++) {
    const g = i * invSize * period;
    const gi = g | 0;
    const f = g - gi;
    i0[i] = gi & mask;
    i1[i] = (gi + 1) & mask;
    d0[i] = f;
    d1[i] = f - 1.0;
    u[i] = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  }
  return { i0, i1, d0, d1, u, period };
}

function makeOctaveSet(size, periods, seedBase) {
  return periods.map((p, idx) => {
    const px = Array.isArray(p) ? p[0] : p;
    const py = Array.isArray(p) ? p[1] : p;
    const pz = Array.isArray(p) ? p[2] : p;
    return {
      px,
      py,
      pz,
      lutX: buildAxisLUT(size, px),
      lutY: buildAxisLUT(size, py),
      lutZ: buildAxisLUT(size, pz),
      lat: buildGradLattice(px, py, pz, seedBase + idx * 37),
    };
  });
}

function sampleOctaveAt(oct, x, y, z) {
  const x0 = oct.lutX.i0[x];
  const x1 = oct.lutX.i1[x];
  const dx0 = oct.lutX.d0[x];
  const dx1 = oct.lutX.d1[x];
  const ux = oct.lutX.u[x];

  const y0 = oct.lutY.i0[y];
  const y1 = oct.lutY.i1[y];
  const dy0 = oct.lutY.d0[y];
  const dy1 = oct.lutY.d1[y];
  const uy = oct.lutY.u[y];

  const z0 = oct.lutZ.i0[z];
  const z1 = oct.lutZ.i1[z];
  const dz0 = oct.lutZ.d0[z];
  const dz1 = oct.lutZ.d1[z];
  const uz = oct.lutZ.u[z];

  const px = oct.px;
  const py = oct.py;
  const lat = oct.lat;

  const z0Off = z0 * py;
  const z1Off = z1 * py;
  const r00 = (z0Off + y0) * px;
  const r10 = (z0Off + y1) * px;
  const r01 = (z1Off + y0) * px;
  const r11 = (z1Off + y1) * px;

  let g = lat[r00 + x0];
  const n000 = GRAD_X[g] * dx0 + GRAD_Y[g] * dy0 + GRAD_Z[g] * dz0;
  g = lat[r00 + x1];
  const n100 = GRAD_X[g] * dx1 + GRAD_Y[g] * dy0 + GRAD_Z[g] * dz0;
  g = lat[r10 + x0];
  const n010 = GRAD_X[g] * dx0 + GRAD_Y[g] * dy1 + GRAD_Z[g] * dz0;
  g = lat[r10 + x1];
  const n110 = GRAD_X[g] * dx1 + GRAD_Y[g] * dy1 + GRAD_Z[g] * dz0;

  g = lat[r01 + x0];
  const n001 = GRAD_X[g] * dx0 + GRAD_Y[g] * dy0 + GRAD_Z[g] * dz1;
  g = lat[r01 + x1];
  const n101 = GRAD_X[g] * dx1 + GRAD_Y[g] * dy0 + GRAD_Z[g] * dz1;
  g = lat[r11 + x0];
  const n011 = GRAD_X[g] * dx0 + GRAD_Y[g] * dy1 + GRAD_Z[g] * dz1;
  g = lat[r11 + x1];
  const n111 = GRAD_X[g] * dx1 + GRAD_Y[g] * dy1 + GRAD_Z[g] * dz1;

  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;

  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;

  return nxy0 + (nxy1 - nxy0) * uz;
}

// Precomputed 3D Worley cell jitter points for sculpted cumulus billows
function buildWorleyGrid(cells, seed) {
  const pts = new Float32Array(cells * cells * cells * 3);
  let idx = 0;
  for (let z = 0; z < cells; z++) {
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        pts[idx++] = x + hashFloat3(x, y, z, seed + 1) * 0.84 + 0.08;
        pts[idx++] = y + hashFloat3(x, y, z, seed + 2) * 0.84 + 0.08;
        pts[idx++] = z + hashFloat3(x, y, z, seed + 3) * 0.84 + 0.08;
      }
    }
  }
  return pts;
}

function sampleWorley3DFast(gx, gy, gz, cells, pts) {
  const mask = cells - 1;
  const ix = gx | 0;
  const iy = gy | 0;
  const iz = gz | 0;

  let minD2 = 10.0;
  for (let dz = -1; dz <= 1; dz++) {
    const izz = iz + dz;
    const cz = izz & mask;
    const oz = izz - cz - gz;
    const zBase = cz * cells;
    for (let dy = -1; dy <= 1; dy++) {
      const iyy = iy + dy;
      const cy = iyy & mask;
      const oy = iyy - cy - gy;
      const yBase = (zBase + cy) * cells;
      for (let dx = -1; dx <= 1; dx++) {
        const ixx = ix + dx;
        const cx = ixx & mask;
        const ox = ixx - cx - gx;
        const pIdx = (yBase + cx) * 3;
        const px = pts[pIdx] + ox;
        const py = pts[pIdx + 1] + oy;
        const pz = pts[pIdx + 2] + oz;
        const d2 = px * px + py * py + pz * pz;
        if (d2 < minD2) minD2 = d2;
      }
    }
  }
  const d = Math.min(1.0, Math.sqrt(minD2) * 1.03);
  const inv = 1.0 - d;
  // Fast hardware-sqrt equivalent of pow(inv, 0.75) — crisp cauliflower lobe profile
  return Math.sqrt(inv * Math.sqrt(inv));
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function remap01(v, lo, hi) {
  return clamp01((v - lo) / (hi - lo));
}

function toByte(v) {
  const c = v < 0 ? 0 : v > 1 ? 1 : v;
  return (c * 255 + 0.5) | 0;
}

// Precompute the local slope of the same lobes used to carve the cloud.
// Wrap the stencil too, so the shading stays continuous across tile seams.
// Leave the gradient unnormalised so that flat regions catch little relief.
function buildBillows(detail, size) {
  const data = new Uint8Array(detail.length);
  for (let i = 0; i < data.length; i += 4) {
    const cell = (0.84 * detail[i] + 0.16 * detail[i + 1]) / 255;
    data[i + 3] = toByte(remap01(cell, 0.20, 0.90));
  }
  for (let axis = 0, stride = 4; axis < 3; axis++, stride *= size) {
    for (let i = 0; i < data.length; i += 4) {
      const coord = Math.floor(i / stride) % size;
      const lo = i + (coord === 0 ? size - 1 : -1) * stride;
      const hi = i + (coord === size - 1 ? 1 - size : 1) * stride;
      data[i + axis] = toByte(0.5 + (data[lo + 3] - data[hi + 3]) * (1.6 / 255));
    }
  }
  const tex = new THREE.Data3DTexture(data, size, size, size);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function createCloudVolumeTextures() {
  // =========================================================================
  // 1. Primary 64^3 RGBA Shape Volume Texture (power-of-2 optimized <350ms total!)
  //    R: High-contrast Nubis Perlin-Worley macro cloud mass (billowing domes + creases)
  //    G: Multi-octave Turbulent Ridged/Billowed Smoke FBM (pyroclastic smoke body!)
  //    B: Stretched fibrous wispy cirrus/stratus sheet noise
  //    A: Macro canyon / vortex flow field
  // =========================================================================
  const sSize = 64;
  const invS = 1.0 / sSize;
  const sData = new Uint8Array(sSize * sSize * sSize * 4);

  const sPerlinOcts = makeOctaveSet(sSize, [4, 8, 16, 32], 101);
  const sSmokeOcts = makeOctaveSet(sSize, [4, 8, 16, 32], 211);
  const sCirrusOcts = makeOctaveSet(sSize, [[4, 16, 4], [8, 32, 8], [16, 32, 16]], 331);
  const sFlowOcts = makeOctaveSet(sSize, [4, 8], 443);

  const sw4 = buildWorleyGrid(4, 11);
  const sw8 = buildWorleyGrid(8, 29);
  const sw16 = buildWorleyGrid(16, 53);

  let ptr = 0;
  for (let z = 0; z < sSize; z++) {
    const fz = z * invS;
    const gz4 = fz * 4.0;
    const gz8 = fz * 8.0;
    const gz16 = fz * 16.0;
    for (let y = 0; y < sSize; y++) {
      const fy = y * invS;
      const gy4 = fy * 4.0;
      const gy8 = fy * 8.0;
      const gy16 = fy * 16.0;
      for (let x = 0; x < sSize; x++) {
        const fx = x * invS;

        // Perlin 4-octave gradient FBM (richer organic lobes than value noise)
        const p0 = sampleOctaveAt(sPerlinOcts[0], x, y, z);
        const p1 = sampleOctaveAt(sPerlinOcts[1], x, y, z);
        const p2 = sampleOctaveAt(sPerlinOcts[2], x, y, z);
        const p3 = sampleOctaveAt(sPerlinOcts[3], x, y, z);
        const perlinFbm = remap01((p0 * 0.50 + p1 * 0.27 + p2 * 0.15 + p3 * 0.08) * 1.15 + 0.5, 0.12, 0.88);

        // Multi-octave Worley billows
        const wLow = sampleWorley3DFast(fx * 4.0, gy4, gz4, 4, sw4);
        const wMid = sampleWorley3DFast(fx * 8.0, gy8, gz8, 8, sw8);
        const wHi = sampleWorley3DFast(fx * 16.0, gy16, gz16, 16, sw16);
        const worleyFbm = wLow * 0.56 + wMid * 0.29 + wHi * 0.15;

        // Nubis Perlin-Worley blend with crisp contrast between billowing domes & valleys
        const pwMix = remap01(perlinFbm * 0.54 + worleyFbm * 0.46, 0.14, 0.88);

        // Multi-octave Turbulent Ridged + Billowed Smoke FBM (unmistakable turbulent smoke mass!)
        const sm0 = sampleOctaveAt(sSmokeOcts[0], x, y, z);
        const sm1 = sampleOctaveAt(sSmokeOcts[1], x, y, z);
        const sm2 = sampleOctaveAt(sSmokeOcts[2], x, y, z);
        const sm3 = sampleOctaveAt(sSmokeOcts[3], x, y, z);
        const r0 = clamp01(1.0 - Math.abs(sm0) * 1.55);
        const r1 = clamp01(1.0 - Math.abs(sm1) * 1.55);
        const r2 = clamp01(1.0 - Math.abs(sm2) * 1.55);
        const r3 = clamp01(1.0 - Math.abs(sm3) * 1.55);
        // Cascade weighting (ridged multifractal) intensifies fine turbulent creases along smoke crests!
        const ridged = (r0 * r0) * 0.44
                     + (r1 * r1 * (0.45 + 0.55 * r0)) * 0.28
                     + (r2 * r2 * (0.45 + 0.55 * r1)) * 0.18
                     + (r3 * r3) * 0.10;
        const billowSmoke = remap01(ridged * 0.74 + wMid * 0.26, 0.10, 0.86);

        // Anisotropic fibrous cirrus/stratus sheet noise (sheared wind ribbons!)
        const c0 = sampleOctaveAt(sCirrusOcts[0], x, y, z);
        const c1 = sampleOctaveAt(sCirrusOcts[1], x, y, z);
        const c2 = sampleOctaveAt(sCirrusOcts[2], x, y, z);
        const cRidge0 = clamp01(1.0 - Math.abs(c0) * 1.6);
        const cRidge1 = clamp01(1.0 - Math.abs(c1) * 1.6);
        const cirrusFibers = remap01(
          cRidge0 * 0.42 + cRidge1 * 0.32 + (c2 * 0.75 + 0.5) * 0.26,
          0.26,
          0.86
        );

        // Smooth macro canyon/vortex flow field
        const fl0 = sampleOctaveAt(sFlowOcts[0], x, y, z);
        const fl1 = sampleOctaveAt(sFlowOcts[1], x, y, z);
        const flow = remap01((fl0 * 0.68 + fl1 * 0.32) * 1.15 + 0.5, 0.12, 0.88);

        sData[ptr++] = toByte(pwMix);
        sData[ptr++] = toByte(billowSmoke);
        sData[ptr++] = toByte(cirrusFibers);
        sData[ptr++] = toByte(flow);
      }
    }
  }

  const shapeTex = new THREE.Data3DTexture(sData, sSize, sSize, sSize);
  shapeTex.format = THREE.RGBAFormat;
  shapeTex.type = THREE.UnsignedByteType;
  shapeTex.minFilter = THREE.LinearFilter;
  shapeTex.magFilter = THREE.LinearFilter;
  shapeTex.wrapS = THREE.RepeatWrapping;
  shapeTex.wrapT = THREE.RepeatWrapping;
  shapeTex.wrapR = THREE.RepeatWrapping;
  shapeTex.unpackAlignment = 1;
  shapeTex.needsUpdate = true;

  // =========================================================================
  // 2. High-Resolution 64^3 RGBA Detail Volume — TRUE SMOKE & WISP ENGINE
  //    R: Crisp Worley billow florets (4 + 8 + 16 octaves) for dense cumulus cauliflower cores
  //    G: Multi-octave Turbulent Smoke FBM (feathery gossamer wispy erosion — ZERO circular bubbles!)
  //    B: Ultra-fine fibrous smoke-filament noise (high-frequency shredded smoke threads!)
  //    A: Ridged turbulent crease / smoke-vein noise (pyroclastic eddies & micro-crevices!)
  // =========================================================================
  const dSize = 64;
  const invD = 1.0 / dSize;
  const dData = new Uint8Array(dSize * dSize * dSize * 4);

  const dw4 = buildWorleyGrid(4, 71);
  const dw8 = buildWorleyGrid(8, 97);
  const dw16 = buildWorleyGrid(16, 131);

  const dSmokeOcts = makeOctaveSet(dSize, [4, 8, 16, 32], 557);
  const dFiberOcts = makeOctaveSet(dSize, [[8, 16, 8], [16, 32, 16], [32, 32, 32]], 677);
  const dCreaseOcts = makeOctaveSet(dSize, [4, 8, 16, 32], 787);

  let dPtr = 0;
  for (let z = 0; z < dSize; z++) {
    const fz = z * invD;
    const gz4 = fz * 4.0;
    const gz8 = fz * 8.0;
    const gz16 = fz * 16.0;
    for (let y = 0; y < dSize; y++) {
      const fy = y * invD;
      const gy4 = fy * 4.0;
      const gy8 = fy * 8.0;
      const gy16 = fy * 16.0;
      for (let x = 0; x < dSize; x++) {
        const fx = x * invD;

        // R: Crisp multi-octave Worley billow florets
        const wa = sampleWorley3DFast(fx * 4.0, gy4, gz4, 4, dw4);
        const wb = sampleWorley3DFast(fx * 8.0, gy8, gz8, 8, dw8);
        const wc = sampleWorley3DFast(fx * 16.0, gy16, gz16, 16, dw16);
        const worleyFloret = remap01(wa * 0.48 + wb * 0.34 + wc * 0.18, 0.10, 0.92);

        // G: High-persistence multi-octave Turbulent Smoke FBM (feathery organic wisps!)
        const s0 = sampleOctaveAt(dSmokeOcts[0], x, y, z);
        const s1 = sampleOctaveAt(dSmokeOcts[1], x, y, z);
        const s2 = sampleOctaveAt(dSmokeOcts[2], x, y, z);
        const s3 = sampleOctaveAt(dSmokeOcts[3], x, y, z);
        // Domain-perturbed feel via billow+smooth hybrid -> airy wispy erosion!
        const smokeFbm = remap01(
          (s0 * 0.42 + s1 * 0.28 + s2 * 0.19 + s3 * 0.11) * 1.28 + 0.5,
          0.08,
          0.92
        );

        // B: Ultra-fine fibrous smoke filaments (high spectral energy at 8..32 cycles!)
        const fb0 = sampleOctaveAt(dFiberOcts[0], x, y, z);
        const fb1 = sampleOctaveAt(dFiberOcts[1], x, y, z);
        const fb2 = sampleOctaveAt(dFiberOcts[2], x, y, z);
        const rf0 = clamp01(1.0 - Math.abs(fb0) * 1.65);
        const rf1 = clamp01(1.0 - Math.abs(fb1) * 1.65);
        const rf2 = clamp01(1.0 - Math.abs(fb2) * 1.65);
        const smokeFilament = remap01(
          (rf0 * 0.42 + rf1 * 0.34 + rf2 * 0.24) * 0.72 + ((fb1 * 0.6 + fb2 * 0.4) * 0.95 + 0.5) * 0.28,
          0.24,
          0.84
        );

        // A: Ridged turbulent smoke creases & eddies (high contrast dark pockets + crisp bright ridges!)
        const cr0 = clamp01(1.0 - Math.abs(sampleOctaveAt(dCreaseOcts[0], x, y, z)) * 1.62);
        const cr1 = clamp01(1.0 - Math.abs(sampleOctaveAt(dCreaseOcts[1], x, y, z)) * 1.62);
        const cr2 = clamp01(1.0 - Math.abs(sampleOctaveAt(dCreaseOcts[2], x, y, z)) * 1.62);
        const cr3 = clamp01(1.0 - Math.abs(sampleOctaveAt(dCreaseOcts[3], x, y, z)) * 1.62);
        const creaseRaw = (cr0 * cr0) * 0.38
                        + (cr1 * cr1 * (0.4 + 0.6 * cr0)) * 0.30
                        + (cr2 * cr2 * (0.4 + 0.6 * cr1)) * 0.21
                        + (cr3 * cr3) * 0.11;
        const smokeCrease = remap01(creaseRaw, 0.08, 0.84);

        dData[dPtr++] = toByte(worleyFloret);
        dData[dPtr++] = toByte(smokeFbm);
        dData[dPtr++] = toByte(smokeFilament);
        dData[dPtr++] = toByte(smokeCrease);
      }
    }
  }

  const detailTex = new THREE.Data3DTexture(dData, dSize, dSize, dSize);
  detailTex.format = THREE.RGBAFormat;
  detailTex.type = THREE.UnsignedByteType;
  detailTex.minFilter = THREE.LinearFilter;
  detailTex.magFilter = THREE.LinearFilter;
  detailTex.wrapS = THREE.RepeatWrapping;
  detailTex.wrapT = THREE.RepeatWrapping;
  detailTex.wrapR = THREE.RepeatWrapping;
  detailTex.unpackAlignment = 1;
  detailTex.needsUpdate = true;

  // =========================================================================
  // 3. 48^3 RGBA True 3D Divergence-Free Curl Vector Field (curlTex)
  //    Computed analytically via wrapped central finite differences on 3 independent
  //    seamless tileable 3D vector potential FBM fields: curl(psiX, psiY, psiZ).
  //    RGB = normalized curl vector packed into [0..255] (0.5 = zero),
  //    A   = vorticity magnitude [0..255] for turbulence-intensified wispy shredding!
  // =========================================================================
  const cSize = 48;
  const cTotal = cSize * cSize * cSize;
  const psiX = new Float32Array(cTotal);
  const psiY = new Float32Array(cTotal);
  const psiZ = new Float32Array(cTotal);

  const cOctX = makeOctaveSet(cSize, [4, 8, 16], 907);
  const cOctY = makeOctaveSet(cSize, [4, 8, 16], 1031);
  const cOctZ = makeOctaveSet(cSize, [4, 8, 16], 1163);

  let cIdx = 0;
  for (let z = 0; z < cSize; z++) {
    for (let y = 0; y < cSize; y++) {
      for (let x = 0; x < cSize; x++) {
        // Weight lower octaves higher for coherent rolling Kelvin-Helmholtz swirls + mid-scale eddies
        psiX[cIdx] = sampleOctaveAt(cOctX[0], x, y, z) * 0.56
                   + sampleOctaveAt(cOctX[1], x, y, z) * 0.30
                   + sampleOctaveAt(cOctX[2], x, y, z) * 0.14;
        psiY[cIdx] = sampleOctaveAt(cOctY[0], x, y, z) * 0.56
                   + sampleOctaveAt(cOctY[1], x, y, z) * 0.30
                   + sampleOctaveAt(cOctY[2], x, y, z) * 0.14;
        psiZ[cIdx] = sampleOctaveAt(cOctZ[0], x, y, z) * 0.56
                   + sampleOctaveAt(cOctZ[1], x, y, z) * 0.30
                   + sampleOctaveAt(cOctZ[2], x, y, z) * 0.14;
        cIdx++;
      }
    }
  }

  const curlRaw = new Float32Array(cTotal * 3);
  let sumSq = 0;
  let rPtr = 0;
  const slice = cSize * cSize;

  for (let z = 0; z < cSize; z++) {
    const zm = (z === 0 ? cSize - 1 : z - 1) * slice;
    const z0 = z * slice;
    const zp = (z === cSize - 1 ? 0 : z + 1) * slice;
    for (let y = 0; y < cSize; y++) {
      const ym = (y === 0 ? cSize - 1 : y - 1) * cSize;
      const y0 = y * cSize;
      const yp = (y === cSize - 1 ? 0 : y + 1) * cSize;
      for (let x = 0; x < cSize; x++) {
        const xm = x === 0 ? cSize - 1 : x - 1;
        const xp = x === cSize - 1 ? 0 : x + 1;

        const dPsiZ_dy = psiZ[z0 + yp + x] - psiZ[z0 + ym + x];
        const dPsiY_dz = psiY[zp + y0 + x] - psiY[zm + y0 + x];

        const dPsiX_dz = psiX[zp + y0 + x] - psiX[zm + y0 + x];
        const dPsiZ_dx = psiZ[z0 + y0 + xp] - psiZ[z0 + y0 + xm];

        const dPsiY_dx = psiY[z0 + y0 + xp] - psiY[z0 + y0 + xm];
        const dPsiX_dy = psiX[z0 + yp + x] - psiX[z0 + ym + x];

        const cx = dPsiZ_dy - dPsiY_dz;
        const cy = dPsiX_dz - dPsiZ_dx;
        const cz = dPsiY_dx - dPsiX_dy;

        curlRaw[rPtr++] = cx;
        curlRaw[rPtr++] = cy;
        curlRaw[rPtr++] = cz;
        sumSq += cx * cx + cy * cy + cz * cz;
      }
    }
  }

  // Normalize curl vectors smoothly against RMS so 99% of eddies use full 8-bit dynamic range
  const rmsComp = Math.sqrt(sumSq / (cTotal * 3)) || 0.001;
  const invCompScale = 0.5 / (rmsComp * 2.55);
  const invMagScale = 1.0 / (rmsComp * 3.4);

  const cData = new Uint8Array(cTotal * 4);
  let outPtr = 0;
  for (let i = 0; i < cTotal; i++) {
    const cx = curlRaw[i * 3];
    const cy = curlRaw[i * 3 + 1];
    const cz = curlRaw[i * 3 + 2];
    const mag = Math.sqrt(cx * cx + cy * cy + cz * cz);
    cData[outPtr++] = toByte(0.5 + cx * invCompScale);
    cData[outPtr++] = toByte(0.5 + cy * invCompScale);
    cData[outPtr++] = toByte(0.5 + cz * invCompScale);
    cData[outPtr++] = toByte(mag * invMagScale);
  }

  const curlTex = new THREE.Data3DTexture(cData, cSize, cSize, cSize);
  curlTex.format = THREE.RGBAFormat;
  curlTex.type = THREE.UnsignedByteType;
  curlTex.minFilter = THREE.LinearFilter;
  curlTex.magFilter = THREE.LinearFilter;
  curlTex.wrapS = THREE.RepeatWrapping;
  curlTex.wrapT = THREE.RepeatWrapping;
  curlTex.wrapR = THREE.RepeatWrapping;
  curlTex.unpackAlignment = 1;
  curlTex.needsUpdate = true;

  // =========================================================================
  // 4. Seamless 2D Macro Weather Atlas (weatherTex — 7.2km x 7.2km tile!)
  //    Eliminates periodic cos(x)*cos(z) cloud grids & replaces 7 redundant 3D lookups
  //    with a single blazing-fast 2D texture read:
  //      R: Non-repeating convective supercell / thunderhead tower & cliff massifs
  //      G: NASA Juno sinuous zonal cloud-band rivers & swirling anticyclonic eddies
  //      B: Kilometers-wide sunlit canyon basins & rolling cumulus cloud-sea coverage
  //      A: Local convective top-height & sheared anvil flare modulation
  // =========================================================================
  const wSize = 512;
  const invW = 1.0 / wSize;
  const wData = new Uint8Array(wSize * wSize * 4);

  const buildGrad2D = (px, py, seed) => {
    const lat = new Uint8Array(px * py);
    for (let y = 0; y < py; y++) {
      for (let x = 0; x < px; x++) {
        lat[y * px + x] = hashInt3(x, y, 17, seed) & 7;
      }
    }
    return lat;
  };
  const G2X = new Float32Array([1, -1, 1, -1, 1.4142, -1.4142, 0, 0]);
  const G2Y = new Float32Array([1, 1, -1, -1, 0, 0, 1.4142, -1.4142]);

  const samplePerlin2D = (u, v, px, py, lat) => {
    const gx = ((u % 1) + 1) % 1 * px;
    const gy = ((v % 1) + 1) % 1 * py;
    const ix = gx | 0;
    const iy = gy | 0;
    const fx = gx - ix;
    const fy = gy - iy;
    const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const x0 = ix % px;
    const x1 = (x0 + 1) % px;
    const y0 = iy % py;
    const y1 = (y0 + 1) % py;

    const g00 = lat[y0 * px + x0];
    const g10 = lat[y0 * px + x1];
    const g01 = lat[y1 * px + x0];
    const g11 = lat[y1 * px + x1];

    const n00 = G2X[g00] * fx + G2Y[g00] * fy;
    const n10 = G2X[g10] * (fx - 1) + G2Y[g10] * fy;
    const n01 = G2X[g01] * fx + G2Y[g01] * (fy - 1);
    const n11 = G2X[g11] * (fx - 1) + G2Y[g11] * (fy - 1);

    const nx0 = n00 + (n10 - n00) * ux;
    const nx1 = n01 + (n11 - n01) * ux;
    return nx0 + (nx1 - nx0) * uy;
  };

  const buildWorley2D = (cells, seed) => {
    const pts = new Float32Array(cells * cells * 2);
    let idx = 0;
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        pts[idx++] = x + hashFloat3(x, y, 5, seed + 1) * 0.82 + 0.09;
        pts[idx++] = y + hashFloat3(x, y, 9, seed + 2) * 0.82 + 0.09;
      }
    }
    return pts;
  };

  const sampleWorley2D = (u, v, cells, pts) => {
    const gx = ((u % 1) + 1) % 1 * cells;
    const gy = ((v % 1) + 1) % 1 * cells;
    const ix = gx | 0;
    const iy = gy | 0;
    let minD2 = 10.0;
    for (let dy = -1; dy <= 1; dy++) {
      const iyy = iy + dy;
      const cy = ((iyy % cells) + cells) % cells;
      const oy = iyy - cy - gy;
      const row = cy * cells;
      for (let dx = -1; dx <= 1; dx++) {
        const ixx = ix + dx;
        const cx = ((ixx % cells) + cells) % cells;
        const ox = ixx - cx - gx;
        const pIdx = (row + cx) * 2;
        const px = pts[pIdx] + ox;
        const py = pts[pIdx + 1] + oy;
        const d2 = px * px + py * py;
        if (d2 < minD2) minD2 = d2;
      }
    }
    return clamp01(1.0 - Math.sqrt(minD2) * 0.96);
  };

  // Prebuild seamless 2D noise lattices (power-of-2 periodic)
  const wWarpX1 = buildGrad2D(4, 4, 2101);
  const wWarpY1 = buildGrad2D(4, 4, 2137);
  const wWarpX2 = buildGrad2D(8, 8, 2203);
  const wWarpY2 = buildGrad2D(8, 8, 2243);

  const wStormW4 = buildWorley2D(4, 2311);
  const wStormW8 = buildWorley2D(8, 2357);
  const wStormP4 = buildGrad2D(4, 4, 2411);
  const wStormP8 = buildGrad2D(8, 8, 2459);

  const wBasinP2 = buildGrad2D(2, 2, 2503);
  const wBasinP4 = buildGrad2D(4, 4, 2549);
  const wBasinP8 = buildGrad2D(8, 8, 2591);

  const wBandP2 = buildGrad2D(2, 8, 2633);
  const wBandP4 = buildGrad2D(4, 16, 2677);
  const wBandEddy = buildWorley2D(6, 2713);
  const wVein = buildGrad2D(9, 58, 2741);
  // Trace the belts back through overlapping, oppositely rotating ovals.
  // Each oval has compact support on a torus, including those across a seam.
  // All four channels follow the same flow, so the colour, tops, shadows
  // and gameplay density stay registered as the weather moves.
  const ovals = [
    [0.07, 0.918, 0.132, 0.095, -3.9], [0.22, 0.125, 0.088, 0.063, 4.6],
    [0.96, 0.164, 0.095, 0.053, -3.3], [0.59, 0.56, 0.194, 0.107, 4.2],
    [0.392, 0.624, 0.078, 0.047, -4.4], [0.736, 0.465, 0.072, 0.044, 3.7],
    [0.304, 0.37, 0.109, 0.096, -3.5], [0.865, 0.803, 0.14, 0.074, 3.8],
  ];

  const wTopP4 = buildGrad2D(4, 4, 2767);
  const wTopP8 = buildGrad2D(8, 8, 2801);
  const wTopP16 = buildGrad2D(16, 16, 2843);

  let wPtr = 0;
  for (let y = 0; y < wSize; y++) {
    const v = y * invW;
    for (let x = 0; x < wSize; x++) {
      const u = x * invW;

      // Smooth periodic domain warp so storm walls & Juno bands curve organically!
      const dx =
        samplePerlin2D(u, v, 4, 4, wWarpX1) * 0.085 +
        samplePerlin2D(u, v, 8, 8, wWarpX2) * 0.032;
      const dy =
        samplePerlin2D(u, v, 4, 4, wWarpY1) * 0.085 +
        samplePerlin2D(u, v, 8, 8, wWarpY2) * 0.032;
      let xJet = u + dx * 0.35;
      let yJet = v + dy * 0.35;
      for (const oval of ovals) {
        const px = xJet - oval[0], py = yJet - oval[1];
        const sx = (px - Math.round(px)) / oval[2];
        const sy = (py - Math.round(py)) / oval[3];
        const rim = 1 - sx * sx - sy * sy;
        if (rim <= 0) continue;
        const theta = oval[4] * rim * rim;
        const c = Math.cos(theta), s = Math.sin(theta);
        xJet += ((c - 1) * sx - s * sy) * oval[2];
        yJet += ((c - 1) * sy + s * sx) * oval[3];
      }
      const wu = xJet + dx * 0.65;
      const wv = yJet + dy * 0.65;

      // R: Massive non-repeating supercell thunderheads & curved storm massifs
      const stW = sampleWorley2D(wu, wv, 4, wStormW4) * 0.64 + sampleWorley2D(wu, wv, 8, wStormW8) * 0.36;
      const stP = (samplePerlin2D(wu, wv, 4, 4, wStormP4) * 0.62 + samplePerlin2D(wu, wv, 8, 8, wStormP8) * 0.38) * 0.72 + 0.5;
      const stormMassif = remap01(stW * 0.56 + stP * 0.44, 0.22, 0.86);

      // G: NASA Juno sinuous zonal cloud-band rivers + anticyclonic vortex ovals!
      const latitude = yJet + 0.70 * dy + 0.39 * dx;
      const zonalWave = 0.5 + 0.5 * Math.sin(latitude * 8 * Math.PI);
      const filament = samplePerlin2D(xJet, latitude, 9, 58, wVein);
      const bandFbm =
        (samplePerlin2D(wu, wv, 2, 8, wBandP2) * 0.60 + samplePerlin2D(wu, wv, 4, 16, wBandP4) * 0.40) * 0.78 + 0.5;
      const eddyCell = sampleWorley2D(wu * 1.0 + 0.17, wv * 1.0 - 0.11, 6, wBandEddy);
      const junoBand = remap01(zonalWave * 0.43 + bandFbm * 0.39 + eddyCell * 0.18 + filament * 0.22, 0.12, 0.88);

      // B: Open sunlit canyon basins & broad cumulus sea coverage (zero checkerboard!)
      const b0 = samplePerlin2D(u + dx * 0.6, v + dy * 0.6, 2, 2, wBasinP2);
      const b1 = samplePerlin2D(wu, wv, 4, 4, wBasinP4);
      const b2 = samplePerlin2D(wu, wv, 8, 8, wBasinP8);
      const basinCov = remap01((b0 * 0.46 + b1 * 0.34 + b2 * 0.20) * 1.18 + 0.5, 0.12, 0.88);

      // A: Local convective cloud-top height & anvil flare modulation
      const h0 = samplePerlin2D(wu, wv, 4, 4, wTopP4);
      const h1 = samplePerlin2D(wu, wv, 8, 8, wTopP8);
      const h2 = samplePerlin2D(wu, wv, 16, 16, wTopP16);
      const anvilHeight = remap01((h0 * 0.52 + h1 * 0.32 + h2 * 0.16) * 1.15 + 0.5, 0.10, 0.90);

      wData[wPtr++] = toByte(stormMassif);
      wData[wPtr++] = toByte(junoBand);
      wData[wPtr++] = toByte(basinCov);
      wData[wPtr++] = toByte(anvilHeight + filament * 0.105);
    }
  }

  const weatherTex = new THREE.DataTexture(wData, wSize, wSize, THREE.RGBAFormat);
  weatherTex.type = THREE.UnsignedByteType;
  weatherTex.minFilter = THREE.LinearFilter;
  weatherTex.magFilter = THREE.LinearFilter;
  weatherTex.wrapS = THREE.RepeatWrapping;
  weatherTex.wrapT = THREE.RepeatWrapping;
  weatherTex.needsUpdate = true;

  const ceilingTex = new THREE.DataTexture(buildCloudCeilings(wData, wSize), wSize / 8, wSize / 8, THREE.RedFormat);
  ceilingTex.minFilter = ceilingTex.magFilter = THREE.NearestFilter;
  ceilingTex.wrapS = ceilingTex.wrapT = THREE.RepeatWrapping;
  ceilingTex.needsUpdate = true;
  const billowTex = buildBillows(dData, dSize);
  return { shapeTex, billowTex, detailTex, curlTex, weatherTex, ceilingTex, weatherData: wData, weatherSize: wSize };
}
