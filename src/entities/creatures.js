import * as THREE from 'three';
import {
  FLOATER_DOME_VERT,
  FLOATER_DOME_FRAG,
  FLOATER_TENDRIL_VERT,
  FLOATER_TENDRIL_FRAG,
  MEDUSA_DOME_VERT,
  MEDUSA_DOME_FRAG,
  MEDUSA_ARC_VERT,
  MEDUSA_ARC_FRAG,
  MANTA_VERT,
  MANTA_FRAG,
  SIPHONOPHORE_VERT,
  SIPHONOPHORE_FRAG,
  RADIOLARIAN_VERT,
  RADIOLARIAN_FRAG,
  CYCLONE_KITE_VERT,
  CYCLONE_KITE_FRAG,
  CROWN_ANEMONE_VERT,
  CROWN_ANEMONE_FRAG,
  MANTA_TRAIL_VERT,
  MANTA_TRAIL_FRAG,
  CREATURE_MIST_VERT,
  CREATURE_MIST_FRAG,
} from '../shaders/creatureShaders.js';

/**
 * Colossal Procedural Jovian Ecosystem (V3 Alien Biome-Endemic Edition)
 * Infinite 3D toroidal streaming volume (~1560m across in X, Y, Z — NO top and NO bottom)
 * with smooth biome-weight presence emergence, smoke-dissolve, and natural social structures:
 *
 *  HERDS / FORMATIONS / FLOCKS:
 *  - Colossal Jovian Floaters (3 silhouettes: Classic Sagan, Tall Cathedral Spire, Armored Ember-Bellows) in multi-scale pods
 *  - Cyclone Leviathan Kites (95m–155m swept triple-finned living ember-sail airfoils) in soaring V-trios & pairs
 *  - Bioluminescent Sky-Mantas & Void-Jellies in banking flocks with 540 laminar spore wake trails
 *
 *  SOLITARY ANCIENT GIANTS & MIXED COLONIES:
 *  - Obsidian Storm Medusas (Classic & Twin-Lobed Fulminators) as widely-spaced solitary storm monarchs
 *  - Abyssal Siphonophore Veil-Whales (230m–295m colonial ribbon leviathans) drifting solo through canyons
 *  - Solar Crown-Anemones (hollow undulating torus halo-cities with inward cilia & anchor curtains + tiny satellite polyps)
 *  - Aetheric Radiolarians (hollow geodesic crystal lattice cages + counter-rotating gyro-rings & prismatic nuclei) as elders & loose trios
 */

const WRAP_SIZE = 1560;
const HALF_WRAP = WRAP_SIZE * 0.5;
const TWO_PI = Math.PI * 2;

// 11-Biome Endemic Affinity Matrix (indices 0..10):
// 0: Ammonia Citadels      1: Great Red Cyclone       2: Rose-Gold Alpenglow
// 3: Turquoise Stratosphere 4: Sulfur Aurora Belt     5: Amber Abyssal Soup
// 6: Obsidian Supercell    7: Emerald Phosphine       8: Crimson Plasma Squall
// 9: Crystal Diamond Rain  10: Cosmos Twilight Canyon
const SPECIES_AFFINITY = {
  // Classic & Spire Sagan Floaters (Citadels, Cyclone, Rose-Gold, Amber Abyss, Cosmos Twilight Canyon!)
  floaterClassic: [1.0, 0.82, 0.95, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.90],
  floaterSpire:   [0.88, 0.0, 1.0, 0.0, 0.0, 0.55, 0.0, 0.0, 0.0, 0.0, 1.0],
  floaterBellows: [0.25, 1.0, 0.35, 0.0, 0.0, 0.95, 0.0, 0.0, 0.0, 0.0, 0.25],

  // Solitary Obsidian / Pyroclastic / Diamond Storm Medusas (Supercell, Crimson Squall, Diamond Rain)
  medusa:         [0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 1.0, 0.92, 0.0],

  // Sky-Mantas (Citadels, Rose-Gold, Turquoise Ice, Emerald Phosphine)
  manta:          [1.0, 0.0, 0.92, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0],

  // Void-Jellies (Rose-Gold, Sulfur Aurora, Amber Abyss, Obsidian Supercell, Emerald Phosphine)
  jelly:          [0.0, 0.0, 0.65, 0.0, 0.90, 0.78, 0.82, 0.85, 0.0, 0.0, 0.0],

  // Abyssal Siphonophore Veil-Whales (Aurora, Amber Abyss, Supercell, Phosphine, Diamond Rain, Cosmos Twilight!)
  siphonophore:   [0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0, 0.0, 0.95, 0.95],

  // Aetheric Radiolarians (Turquoise Ice Stratosphere & Crystal Diamond Rain)
  radiolarian:    [0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0],

  // Cyclone Leviathan Kites (Great Red Cyclone, Crimson Plasma Squall, Cosmos Twilight Canyon!)
  cycloneKite:    [0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 1.0],

  // Solar Crown-Anemones (Sulfur Aurora, Emerald Phosphine, Rose-Gold, sparse distant occasional in Citadels)
  crownAnemone:   [0.34, 0.0, 0.95, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0],
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wrapAxis(delta) {
  return (((delta + HALF_WRAP) % WRAP_SIZE) + WRAP_SIZE) % WRAP_SIZE - HALF_WRAP;
}

function computeEdgeFade(dx, dy, dz) {
  const maxAxis = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / HALF_WRAP;
  const radial = Math.sqrt(dx * dx + dy * dy + dz * dz) / (HALF_WRAP * 1.12);
  const axisFade = 1.0 - smoothstep(0.76, 0.985, maxAxis);
  const radFade = 1.0 - smoothstep(0.78, 0.99, radial);
  return axisFade * radFade;
}

function evalAffinity(weights, affinityArr) {
  let sum = 0;
  const n = Math.min(weights.length, affinityArr.length);
  for (let i = 0; i < n; i++) {
    sum += weights[i] * affinityArr[i];
  }
  return sum;
}

// ============================================================================
// PROCEDURAL GEOMETRY BUILDER UTILITIES
// ============================================================================

class MeshBuilder {
  constructor(extraAttrName, extraAttrSize) {
    this.positions = [];
    this.uvs = [];
    this.extra = [];
    this.indices = [];
    this.extraAttrName = extraAttrName;
    this.extraAttrSize = extraAttrSize;
    this.vertexCount = 0;
  }

  addVertex(x, y, z, u, v, e0 = 0, e1 = 0, e2 = 0) {
    this.positions.push(x, y, z);
    this.uvs.push(u, v);
    if (this.extraAttrSize === 2) {
      this.extra.push(e0, e1);
    } else if (this.extraAttrSize === 3) {
      this.extra.push(e0, e1, e2);
    }
    return this.vertexCount++;
  }

  addTri(a, b, c) {
    this.indices.push(a, b, c);
  }

  addQuad(a, b, c, d) {
    this.indices.push(a, b, c, b, d, c);
  }

  addTube(points, radii, radialSegs, extraFn) {
    const numPts = points.length;
    const baseVertex = this.vertexCount;
    const tangent = new THREE.Vector3();
    const uVec = new THREE.Vector3();
    const vVec = new THREE.Vector3();
    const fallbackUp = new THREE.Vector3(1, 0, 0);

    for (let j = 0; j < numPts; j++) {
      const p = points[j];
      if (j === 0) {
        tangent.subVectors(points[1], points[0]).normalize();
      } else if (j === numPts - 1) {
        tangent.subVectors(points[j], points[j - 1]).normalize();
      } else {
        tangent.subVectors(points[j + 1], points[j - 1]).normalize();
      }

      if (Math.abs(tangent.x) > 0.9) fallbackUp.set(0, 0, 1);
      else fallbackUp.set(1, 0, 0);

      uVec.crossVectors(fallbackUp, tangent).normalize();
      vVec.crossVectors(tangent, uVec).normalize();

      const r = radii[j];
      const vCoord = j / (numPts - 1);
      const ex = extraFn(vCoord, j);

      for (let i = 0; i <= radialSegs; i++) {
        const uCoord = i / radialSegs;
        const angle = uCoord * TWO_PI;
        const cs = Math.cos(angle);
        const sn = Math.sin(angle);
        const vx = p.x + (uVec.x * cs + vVec.x * sn) * r;
        const vy = p.y + (uVec.y * cs + vVec.y * sn) * r;
        const vz = p.z + (uVec.z * cs + vVec.z * sn) * r;
        this.addVertex(vx, vy, vz, uCoord, vCoord, ex[0], ex[1], ex[2] || 0);
      }
    }

    const stride = radialSegs + 1;
    for (let j = 0; j < numPts - 1; j++) {
      for (let i = 0; i < radialSegs; i++) {
        const a = baseVertex + j * stride + i;
        this.addQuad(a, a + 1, a + stride, a + stride + 1);
      }
    }
  }

  build(inflateRadius = 1.6) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    if (this.extraAttrName) {
      geo.setAttribute(
        this.extraAttrName,
        new THREE.Float32BufferAttribute(this.extra, this.extraAttrSize)
      );
    }
    geo.setIndex(this.indices);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    if (geo.boundingSphere) {
      geo.boundingSphere.radius *= inflateRadius;
    }
    return geo;
  }
}

// ============================================================================
// 1. FLOATER GEOMETRIES (Classic Sagan, Tall Fluted Spire, Armored Ember-Bellows)
// ============================================================================

function appendFloaterGillsAndRoots(b, yOffset, rScale, seedOffset) {
  const tiers = [
    { yTop: -0.415 + yOffset, rInner: 0.47 * rScale, rOuter: 0.645 * rScale, drop: 0.068, pleats: 64, phase: 0.0 },
    { yTop: -0.488 + yOffset, rInner: 0.43 * rScale, rOuter: 0.605 * rScale, drop: 0.065, pleats: 60, phase: 0.45 },
    { yTop: -0.560 + yOffset, rInner: 0.36 * rScale, rOuter: 0.535 * rScale, drop: 0.062, pleats: 54, phase: 0.92 },
  ];

  const gillRadialSegs = 88;
  for (let tIdx = 0; tIdx < tiers.length; tIdx++) {
    const tier = tiers[tIdx];
    const ringBase = b.vertexCount;
    const crossSec = [
      [0.0, 0.010, 0.25],
      [0.45, 0.004, 0.58],
      [0.85, -0.016, 0.88],
      [1.0, -0.040, 1.0],
      [0.94, -0.062, 1.0],
      [0.58, -0.060, 0.72],
      [0.08, -0.048, 0.35],
    ];

    for (let j = 0; j < crossSec.length; j++) {
      const [radialT, yOff, gillMask] = crossSec[j];
      const v = j / (crossSec.length - 1);
      for (let i = 0; i <= gillRadialSegs; i++) {
        const u = i / gillRadialSegs;
        const theta = u * TWO_PI;
        const pleat = Math.cos(theta * tier.pleats + tier.phase);
        const macroRuffle = Math.sin(theta * 12.0 + tier.phase * 1.4);
        const rimFactor = radialT * radialT;

        const rBase = tier.rInner + (tier.rOuter - tier.rInner) * radialT;
        const r = rBase + (pleat * 0.014 + macroRuffle * 0.013) * rimFactor * rScale;
        const y = tier.yTop + yOff - tier.drop * 0.28 * radialT + (pleat * 0.010 + macroRuffle * 0.012) * rimFactor;
        b.addVertex(r * Math.cos(theta), y, r * Math.sin(theta), u, v, gillMask, 0.0, 0.0);
      }
    }

    const gStride = gillRadialSegs + 1;
    for (let j = 0; j < crossSec.length - 1; j++) {
      for (let i = 0; i < gillRadialSegs; i++) {
        const a = ringBase + j * gStride + i;
        b.addQuad(a, a + 1, a + gStride, a + gStride + 1);
      }
    }
  }

  const rng = mulberry32(4109 + seedOffset);
  for (let k = 0; k < 7; k++) {
    const ang = (k / 7) * TWO_PI + (rng() - 0.5) * 0.35;
    const radialOff = (k === 0 ? 0.02 : 0.12 + rng() * 0.12) * rScale;
    const len = 0.34 + rng() * 0.22;
    const pts = [];
    const rads = [];
    const segs = 10;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const curl = Math.sin(t * 3.8 + k) * 0.038 * t;
      pts.push(
        new THREE.Vector3(
          Math.cos(ang) * radialOff + curl,
          -0.61 + yOffset - t * len,
          Math.sin(ang) * radialOff + Math.cos(t * 3.1 + k) * 0.035 * t
        )
      );
      rads.push((0.052 * (1.0 - t * 0.78) + 0.008 * Math.sin(t * 9.0)) * (k === 0 ? 1.2 : 0.8));
    }
    b.addTube(pts, rads, 6, (t) => [0.22 * (1.0 - t), 0.0, t]);
  }
}

function createFloaterDomeGeometry(variantType = 'classic') {
  const b = new MeshBuilder('aPartMask', 3);
  const radialSegs = 64;

  let profile;
  let rScale = 1.0;
  let yOffset = 0.0;

  if (variantType === 'spire') {
    // Tall Fluted Cathedral Spire-Gasbag (regal elongated gothic dome!)
    rScale = 0.86;
    profile = [
      [0.002, 1.28, 1.0, 0.0],
      [0.055, 1.26, 0.9, 0.0],
      [0.14, 1.18, 0.35, 0.0],
      [0.26, 1.06, 0.0, 0.0],
      [0.40, 0.92, 0.0, 0.0],
      [0.54, 0.75, 0.0, 0.0],
      [0.66, 0.56, 0.0, 0.0],
      [0.74, 0.36, 0.0, 0.0],
      [0.78, 0.16, 0.0, 0.05],
      [0.76, -0.04, 0.0, 0.18],
      [0.69, -0.20, 0.0, 0.45],
      [0.58, -0.32, 0.0, 0.78],
      [0.47, -0.41, 0.0, 1.0],
      [0.42, -0.50, 0.0, 0.65],
      [0.34, -0.62, 0.0, 0.25],
      [0.18, -0.69, 0.0, 0.0],
      [0.002, -0.71, 0.0, 0.0],
    ];
  } else if (variantType === 'bellows') {
    // Wide Flattened Armored Ember-Bellows Float (heavy terraced cyclonic gasbag!)
    rScale = 1.10;
    profile = [
      [0.002, 0.58, 1.0, 0.0],
      [0.11, 0.59, 0.95, 0.0],
      [0.24, 0.62, 0.40, 0.0],
      [0.45, 0.60, 0.0, 0.0],
      [0.70, 0.53, 0.0, 0.0],
      [0.92, 0.43, 0.0, 0.0],
      [1.08, 0.31, 0.0, 0.0],
      [1.18, 0.17, 0.0, 0.05],
      [1.16, 0.03, 0.0, 0.15],
      [1.09, -0.10, 0.0, 0.35],
      [0.95, -0.23, 0.0, 0.65],
      [0.78, -0.34, 0.0, 0.90],
      [0.60, -0.415, 0.0, 1.0],
      [0.52, -0.50, 0.0, 0.60],
      [0.39, -0.62, 0.0, 0.25],
      [0.20, -0.69, 0.0, 0.0],
      [0.002, -0.71, 0.0, 0.0],
    ];
  } else {
    // Classic Carl Sagan Cosmos bulbous balloon dome
    profile = [
      [0.002, 0.875, 1.0, 0.0],
      [0.068, 0.880, 1.0, 0.0],
      [0.135, 0.896, 0.90, 0.0],
      [0.195, 0.922, 0.42, 0.0],
      [0.31, 0.916, 0.06, 0.0],
      [0.46, 0.882, 0.0, 0.0],
      [0.62, 0.805, 0.0, 0.0],
      [0.76, 0.690, 0.0, 0.0],
      [0.87, 0.545, 0.0, 0.0],
      [0.94, 0.375, 0.0, 0.0],
      [0.968, 0.195, 0.0, 0.0],
      [0.955, 0.015, 0.0, 0.08],
      [0.898, -0.145, 0.0, 0.30],
      [0.798, -0.275, 0.0, 0.62],
      [0.665, -0.365, 0.0, 0.90],
      [0.545, -0.418, 0.0, 1.0],
      [0.495, -0.465, 0.0, 0.82],
      [0.455, -0.555, 0.0, 0.45],
      [0.365, -0.640, 0.0, 0.2],
      [0.200, -0.695, 0.0, 0.0],
      [0.002, -0.710, 0.0, 0.0],
    ];
  }

  const domeBase = b.vertexCount;
  for (let j = 0; j < profile.length; j++) {
    const [baseR, baseY, crownMask, waistMask] = profile[j];
    const v = j / (profile.length - 1);
    const domeLobeAmp = Math.sin(v * Math.PI) * (1.0 - crownMask * 0.88);

    for (let i = 0; i <= radialSegs; i++) {
      const u = i / radialSegs;
      const theta = u * TWO_PI;

      let lobe;
      if (variantType === 'spire') {
        // 16 pronounced gothic cathedral flutes
        lobe = 0.056 * Math.cos(theta * 16.0) * domeLobeAmp + 0.016 * Math.sin(theta * 8.0 + baseY * 2.0) * domeLobeAmp;
      } else if (variantType === 'bellows') {
        // Stacked horizontal terraced bellows ribs + 10 armored radial plates
        const bellowsRing = 0.055 * Math.sin(baseY * 26.0) * domeLobeAmp;
        lobe = bellowsRing + 0.036 * Math.cos(theta * 10.0) * domeLobeAmp;
      } else {
        lobe = 0.032 * Math.cos(theta * 12.0) * domeLobeAmp + 0.014 * Math.sin(theta * 5.0 + baseY * 2.2) * domeLobeAmp;
      }

      const waistFolds = 0.034 * Math.cos(theta * 24.0) * waistMask;
      const r = baseR * (1.0 + lobe + waistFolds);
      const y = baseY + 0.010 * Math.cos(theta * 12.0) * waistMask;

      b.addVertex(r * Math.cos(theta), y, r * Math.sin(theta), u, v, 0.0, crownMask, 0.0);
    }
  }

  const domeStride = radialSegs + 1;
  for (let j = 0; j < profile.length - 1; j++) {
    for (let i = 0; i < radialSegs; i++) {
      const a = domeBase + j * domeStride + i;
      b.addQuad(a, a + 1, a + domeStride, a + domeStride + 1);
    }
  }

  appendFloaterGillsAndRoots(b, yOffset, rScale, variantType === 'spire' ? 17 : variantType === 'bellows' ? 39 : 0);
  return b.build(1.55);
}

function createFloaterTendrilGeometry() {
  const b = new MeshBuilder('aTendrilData', 2);
  const rng = mulberry32(8831);
  const strandCount = 10;

  for (let s = 0; s < strandCount; s++) {
    const isPrimary = s < 2;
    const ang = (s / strandCount) * TWO_PI + (rng() - 0.5) * 0.42;
    const startR = isPrimary ? 0.04 + rng() * 0.08 : 0.12 + rng() * 0.19;
    const startY = -0.64 - rng() * 0.12;
    const length = isPrimary ? 2.85 + rng() * 0.95 : 1.35 + rng() * 1.45;
    const baseThick = isPrimary ? 0.014 + rng() * 0.005 : 0.0075 + rng() * 0.004;
    const seed = rng();

    const segs = 18;
    const pts = [];
    const rads = [];
    for (let j = 0; j <= segs; j++) {
      const t = j / segs;
      const spiral = t * (1.6 + seed * 1.8);
      const driftR = startR * (1.0 - t * 0.42) + Math.sin(spiral) * 0.07 * t;
      pts.push(
        new THREE.Vector3(
          Math.cos(ang + t * 0.55 * (seed - 0.5)) * driftR,
          startY - t * length,
          Math.sin(ang + t * 0.55 * (seed - 0.5)) * driftR
        )
      );
      rads.push(Math.max(0.0016, baseThick * Math.pow(1.0 - t * 0.88, 1.2)));
    }
    b.addTube(pts, rads, 4, (t) => [t, seed]);
  }

  return b.build(2.2);
}

// ============================================================================
// 2. OBSIDIAN STORM MEDUSA GEOMETRIES (Classic Mushroom & Twin-Lobed Bell!)
// ============================================================================

function createMedusaGeometry(twinLobed = false) {
  const b = new MeshBuilder('aMedusaData', 3);
  const radialSegs = 64;
  const profile = [
    [0.003, 0.78, 0.0, 0.0],
    [0.24, 0.765, 0.0, 0.0],
    [0.50, 0.720, 0.0, 0.0],
    [0.76, 0.635, 0.0, 0.0],
    [0.98, 0.515, 0.0, 0.0],
    [1.15, 0.365, 0.0, 0.0],
    [1.255, 0.205, 0.0, 0.0],
    [1.292, 0.040, 0.0, 0.0],
    [1.268, -0.115, 0.0, 0.0],
    [1.165, -0.245, 0.0, 0.0],
    [0.965, -0.352, 0.05, 0.02],
    [0.725, -0.448, 0.18, 0.06],
    [0.525, -0.565, 0.42, 0.12],
    [0.435, -0.740, 0.72, 0.22],
    [0.395, -1.020, 0.92, 0.38],
    [0.355, -1.380, 1.0, 0.56],
    [0.305, -1.780, 1.0, 0.74],
    [0.235, -2.180, 1.0, 0.90],
    [0.145, -2.520, 1.0, 1.0],
  ];

  const bellBase = b.vertexCount;
  for (let j = 0; j < profile.length; j++) {
    const [baseR, baseY, veilMask, hangT] = profile[j];
    const v = j / (profile.length - 1);

    for (let i = 0; i <= radialSegs; i++) {
      const u = i / radialSegs;
      const theta = u * TWO_PI;

      const domeEnv = (1.0 - veilMask) * Math.sin(Math.min(1, v * 1.45) * Math.PI);
      const domeRipple = (0.022 * Math.sin(theta * 7.0 + baseY * 2.4) + 0.012 * Math.cos(theta * 13.0 - baseY * 3.8)) * domeEnv;
      const twinExpand = twinLobed ? 0.18 * Math.cos(theta * 2.0) * domeEnv + 0.045 * Math.cos(theta * 6.0) * domeEnv : 0.0;
      const fibrousFlute = (0.085 * Math.cos(theta * 20.0 + baseY * 1.4) + 0.04 * Math.sin(theta * 32.0)) * veilMask;
      const r = baseR * (1.0 + domeRipple + twinExpand + fibrousFlute);

      const x = r * Math.cos(theta);
      const z = r * Math.sin(theta);
      // Deep central sagittal cleft across crown for bizarre alien twin-lobed silhouette!
      const cleft = twinLobed && baseY > -0.15 ? -0.22 * Math.exp(-x * x * 7.5) * smoothstep(-0.15, 0.55, baseY) : 0.0;
      b.addVertex(x, baseY + cleft, z, u, v, veilMask, hangT, u);
    }
  }

  const stride = radialSegs + 1;
  for (let j = 0; j < profile.length - 1; j++) {
    for (let i = 0; i < radialSegs; i++) {
      const a = bellBase + j * stride + i;
      b.addQuad(a, a + 1, a + stride, a + stride + 1);
    }
  }

  const rng = mulberry32(twinLobed ? 9923 : 9907);
  const veilStrands = 22;
  for (let s = 0; s < veilStrands; s++) {
    const isOuter = s < 14;
    const ang = ((s % (isOuter ? 14 : 8)) / (isOuter ? 14 : 8)) * TWO_PI + (rng() - 0.5) * 0.22;
    const rStart = isOuter ? 0.52 + rng() * 0.16 : 0.34 + rng() * 0.12;
    const yStart = isOuter ? -0.44 - rng() * 0.12 : -0.64 - rng() * 0.15;
    const len = isOuter ? 2.25 + rng() * 1.15 : 2.55 + rng() * 1.2;
    const thick = isOuter ? 0.036 + rng() * 0.016 : 0.028 + rng() * 0.014;
    const seed = rng();

    const segs = 16;
    const pts = [];
    const rads = [];
    for (let j = 0; j <= segs; j++) {
      const t = j / segs;
      const rCurve = rStart * (0.68 + 0.32 * Math.exp(-t * 2.4)) + Math.sin(t * 4.5 + seed * 6.28) * 0.055 * t;
      const twistAng = ang + Math.sin(t * 2.6 + seed * 6.28) * 0.16 * t;
      const lobeSplit = twinLobed ? Math.sign(Math.cos(ang)) * 0.18 * (1.0 - t * 0.4) : 0.0;
      pts.push(new THREE.Vector3(Math.cos(twistAng) * rCurve + lobeSplit, yStart - t * len, Math.sin(twistAng) * rCurve));
      rads.push(Math.max(0.004, thick * Math.pow(1.0 - t * 0.85, 1.1)));
    }
    b.addTube(pts, rads, 4, (t) => [1.0, t, seed]);
  }

  return b.build(2.15);
}

// Exact analytical surface radius lookup matching createMedusaGeometry() so dielectric arcs hug cleanly outside the dome & veil!
const MEDUSA_PROFILE_POINTS = [
  [0.003, 0.78, 0.0],
  [0.24, 0.765, 0.0],
  [0.50, 0.720, 0.0],
  [0.76, 0.635, 0.0],
  [0.98, 0.515, 0.0],
  [1.15, 0.365, 0.0],
  [1.255, 0.205, 0.0],
  [1.292, 0.040, 0.0],
  [1.268, -0.115, 0.0],
  [1.165, -0.245, 0.0],
  [0.965, -0.352, 0.05],
  [0.725, -0.448, 0.18],
  [0.525, -0.565, 0.42],
  [0.435, -0.740, 0.72],
  [0.395, -1.020, 0.92],
  [0.355, -1.380, 1.0],
  [0.305, -1.780, 1.0],
  [0.235, -2.180, 1.0],
  [0.145, -2.520, 1.0],
];

function sampleMedusaSurfaceRadius(y, theta, twinLobed) {
  let baseR = 0.15;
  let veilMask = 1.0;
  if (y >= MEDUSA_PROFILE_POINTS[0][1]) {
    baseR = MEDUSA_PROFILE_POINTS[0][0];
    veilMask = 0.0;
  } else {
    for (let i = 0; i < MEDUSA_PROFILE_POINTS.length - 1; i++) {
      const a = MEDUSA_PROFILE_POINTS[i];
      const b = MEDUSA_PROFILE_POINTS[i + 1];
      if (y <= a[1] && y >= b[1]) {
        const f = (a[1] - y) / Math.max(1e-5, a[1] - b[1]);
        baseR = a[0] + (b[0] - a[0]) * f;
        veilMask = a[2] + (b[2] - a[2]) * f;
        break;
      }
    }
  }
  const twinExpand = twinLobed ? 0.18 * Math.cos(theta * 2.0) * (1.0 - veilMask) + 0.045 * Math.cos(theta * 6.0) * (1.0 - veilMask) : 0.0;
  const ripple = 0.032 * (1.0 - veilMask) + 0.12 * veilMask;
  return baseR * (1.0 + twinExpand + ripple);
}

// High-resolution Stochastic Dielectric Random-Walk Medusa Bio-Lightning Builder
// Emits camera-facing per-segment capsule quads (position, aOther, aRibbon, aArcMeta) with 3 dendritic tiers!
function createMedusaArcGeometry(twinLobed = false) {
  const rng = mulberry32(twinLobed ? 5591 : 5521);

  const positions = [];
  const others = [];
  const ribbons = [];
  const metas = [];
  const indices = [];
  let vertCount = 0;

  const pushSegment = (p0, p1, halfWidth, branchTier, arcProg0, arcProg1, arcId, tipTaper0, tipTaper1, segSeed) => {
    const baseV = vertCount;
    // 4 verts for camera-facing capsule quad: (side=-1,end=0), (side=+1,end=0), (side=-1,end=1), (side=+1,end=1)
    const verts = [
      [p0, p1, -1, 0, arcProg0, tipTaper0],
      [p0, p1,  1, 0, arcProg0, tipTaper0],
      [p1, p0, -1, 1, arcProg1, tipTaper1],
      [p1, p0,  1, 1, arcProg1, tipTaper1],
    ];
    for (let k = 0; k < 4; k++) {
      const [pa, pb, side, end, prog, taper] = verts[k];
      positions.push(pa.x, pa.y, pa.z);
      others.push(pb.x, pb.y, pb.z);
      ribbons.push(side, end, halfWidth, branchTier);
      metas.push(prog, arcId, taper, segSeed);
    }
    indices.push(baseV, baseV + 1, baseV + 2, baseV + 1, baseV + 3, baseV + 2);
    vertCount += 4;
  };

  // Project any 3D point cleanly onto a surface-hugging shell just outside the Medusa bell/veil
  const projectSurface = (ang, y, lift) => {
    const cy = clamp(y, -2.15, 0.56);
    const rSurf = sampleMedusaSurfaceRadius(cy, ang, twinLobed);
    const r = rSurf + lift;
    const x = Math.cos(ang) * r;
    const z = Math.sin(ang) * r;
    const cleft = twinLobed && cy > -0.15 ? -0.20 * Math.exp(-x * x * 7.5) * smoothstep(-0.15, 0.55, cy) : 0.0;
    return new THREE.Vector3(x, cy + cleft, z);
  };

  // True stochastic dielectric random-walk in surface (theta, y) space:
  // chaotic 20-58 deg stepped-leader micro-crinkles + occasional sharp 3-step dogleg jogs!
  const walkSurfacePath = (startAng, startY, endAng, endY, steps, crinkleAmp, liftBase, liftMid) => {
    const pts = [];
    const angs = [];
    const ys = [];
    let curAng = startAng;
    let curY = startY;
    let doglegCountdown = 0;
    let doglegDirAng = 0;
    let doglegDirY = 0;

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (i === 0) {
        curAng = startAng;
        curY = startY;
      } else if (i === steps) {
        curAng = endAng;
        curY = endY;
      } else {
        const rem = steps - i + 1;
        const targetStepAng = (endAng - curAng) / rem;
        const targetStepY = (endY - curY) / rem;
        const stepMag = Math.sqrt(targetStepAng * targetStepAng + targetStepY * targetStepY);

        // Occasional sharp 3-4 step dielectric dogleg jog
        if (doglegCountdown <= 0 && rng() < 0.14 && t > 0.12 && t < 0.86) {
          doglegCountdown = 2 + Math.floor(rng() * 3);
          const perpSign = rng() > 0.5 ? 1 : -1;
          const norm = Math.max(1e-4, stepMag);
          doglegDirAng = (-targetStepY / norm) * perpSign * stepMag * (0.75 + rng() * 0.65);
          doglegDirY = (targetStepAng / norm) * perpSign * stepMag * (0.75 + rng() * 0.65);
        }

        // Chaotic stepped-leader micro-crinkle (asymmetric heavy-tailed deflection!)
        const perpSign = rng() > 0.5 ? 1 : -1;
        const norm = Math.max(1e-4, stepMag);
        const crinkleMag = stepMag * crinkleAmp * (0.45 + rng() * rng() * 1.65) * perpSign;
        const alongJitter = 0.62 + rng() * 0.78;

        let dAng = targetStepAng * alongJitter + (-targetStepY / norm) * crinkleMag;
        let dY = targetStepY * alongJitter + (targetStepAng / norm) * crinkleMag;
        if (doglegCountdown > 0) {
          dAng += doglegDirAng * 0.55;
          dY += doglegDirY * 0.55;
          doglegCountdown--;
        }

        curAng += dAng;
        curY = clamp(curY + dY, -2.05, 0.54);
      }

      const env = Math.sin(t * Math.PI);
      const lift = liftBase + liftMid * env + (rng() - 0.5) * 0.012 * env;
      angs.push(curAng);
      ys.push(curY);
      pts.push(projectSurface(curAng, curY, lift));
    }
    return { pts, angs, ys };
  };

  const emitWalkSegments = (pts, baseHalfW, branchTier, progStart, progSpan, arcId, isSubBranch) => {
    const n = pts.length - 1;
    for (let i = 0; i < n; i++) {
      const t0 = i / n;
      const t1 = (i + 1) / n;
      const wScale = isSubBranch ? (1.0 - t0 * 0.62) : (0.72 + 0.28 * Math.sin(t0 * Math.PI));
      const kinkW = 0.82 + rng() * 0.36;
      pushSegment(
        pts[i],
        pts[i + 1],
        baseHalfW * wScale * kinkW,
        branchTier,
        progStart + t0 * progSpan,
        progStart + t1 * progSpan,
        arcId,
        t0,
        t1,
        rng()
      );
    }
  };

  // A. 10 Razor-Fine Crinkly Equatorial / Shoulder Surface Arcs + 2 Tiers of Hairline Spider Forks!
  const totalArcs = 15;
  for (let k = 0; k < 10; k++) {
    const arcId = k / totalArcs;
    const startAng = (k / 10) * TWO_PI + (rng() - 0.5) * 0.38;
    const dirSign = rng() > 0.5 ? 1 : -1;
    const spanAng = (0.48 + rng() * 0.56) * dirSign;
    const startY = -0.18 + rng() * 0.42;
    const endY = clamp(startY + (rng() - 0.5) * 0.26, -0.24, 0.36);
    const mainSteps = 38 + Math.floor(rng() * 12);

    const mainWalk = walkSurfacePath(startAng, startY, startAng + spanAng, endY, mainSteps, 0.72, 0.026, 0.028);
    // Razor-thin primary bio-plasma arc (60% thinner than legacy ribbon!)
    const mainHalfW = 0.0052 + rng() * 0.0022;
    emitWalkSegments(mainWalk.pts, mainHalfW, 0.0, 0.0, 1.0, arcId, false);

    // 3–5 Primary Dendritic Spider-Forks splitting off at sharp 22°–55° tree-root angles!
    const forkCount = 3 + Math.floor(rng() * 3);
    for (let f = 0; f < forkCount; f++) {
      const rootFrac = 0.14 + (f + 0.2 + rng() * 0.6) * (0.72 / forkCount);
      const rootIdx = clamp(Math.floor(rootFrac * mainSteps), 2, mainSteps - 2);
      const rAng = mainWalk.angs[rootIdx];
      const rY = mainWalk.ys[rootIdx];

      const forkSignY = rng() > 0.42 ? -1 : 1; // Slight downward dendritic tendency
      const forkLenAng = spanAng * (0.28 + rng() * 0.32);
      const forkLenY = forkSignY * (0.14 + rng() * 0.22);
      const forkSteps = 14 + Math.floor(rng() * 8);

      const forkWalk = walkSurfacePath(rAng, rY, rAng + forkLenAng, rY + forkLenY, forkSteps, 0.88, 0.024, 0.018);
      emitWalkSegments(forkWalk.pts, mainHalfW * 0.44, 0.44, rootFrac, Math.min(0.45, 1.0 - rootFrac), arcId, true);

      // 1–2 Secondary Ultra-Fine Hairline Spider-Twigs off each primary fork!
      const twigCount = 1 + (rng() > 0.45 ? 1 : 0);
      for (let tw = 0; tw < twigCount; tw++) {
        const twFrac = 0.25 + rng() * 0.52;
        const twIdx = clamp(Math.floor(twFrac * forkSteps), 1, forkSteps - 2);
        const tAng = forkWalk.angs[twIdx];
        const tY = forkWalk.ys[twIdx];
        const twigAng = forkLenAng * (0.45 + rng() * 0.45) + (rng() - 0.5) * 0.18;
        const twigY = (rng() > 0.5 ? 1 : -1) * (0.07 + rng() * 0.12);
        const twigSteps = 8 + Math.floor(rng() * 5);
        const twigWalk = walkSurfacePath(tAng, tY, tAng + twigAng, tY + twigY, twigSteps, 0.96, 0.022, 0.012);
        const prog0 = clamp(rootFrac + twFrac * 0.25, 0.0, 0.92);
        emitWalkSegments(twigWalk.pts, mainHalfW * 0.24, 0.86, prog0, Math.min(0.25, 1.0 - prog0), arcId, true);
      }
    }
  }

  // B. 5 Delicate Crinkly Descending Veil Plasma Filaments + Spidery Downward Forks (zero thick neon pipes!)
  for (let k = 0; k < 5; k++) {
    const arcId = (10 + k) / totalArcs;
    const startAng = (k / 5) * TWO_PI + (rng() - 0.5) * 0.45;
    const endAng = startAng + (rng() - 0.5) * 0.42;
    const startY = -0.06 - rng() * 0.14;
    const endY = -1.35 - rng() * 0.55;
    const mainSteps = 44 + Math.floor(rng() * 10);

    const veilWalk = walkSurfacePath(startAng, startY, endAng, endY, mainSteps, 0.68, 0.032, 0.025);
    const veilHalfW = 0.0048 + rng() * 0.0018;
    emitWalkSegments(veilWalk.pts, veilHalfW, 0.0, 0.0, 1.0, arcId, false);

    // 3–4 Hairline downward spider branches crackling off the descending filament
    const vForks = 3 + Math.floor(rng() * 2);
    for (let f = 0; f < vForks; f++) {
      const rootFrac = 0.12 + (f + 0.2 + rng() * 0.55) * (0.72 / vForks);
      const rootIdx = clamp(Math.floor(rootFrac * mainSteps), 2, mainSteps - 2);
      const rAng = veilWalk.angs[rootIdx];
      const rY = veilWalk.ys[rootIdx];
      const fAng = rAng + (rng() > 0.5 ? 1 : -1) * (0.22 + rng() * 0.34);
      const fY = clamp(rY - (0.24 + rng() * 0.36), -2.05, -0.15);
      const fSteps = 14 + Math.floor(rng() * 8);
      const fWalk = walkSurfacePath(rAng, rY, fAng, fY, fSteps, 0.85, 0.028, 0.018);
      emitWalkSegments(fWalk.pts, veilHalfW * 0.42, 0.48, rootFrac, Math.min(0.42, 1.0 - rootFrac), arcId, true);

      // Fine tertiary hairline capillary off the descending fork
      const twIdx = clamp(Math.floor(0.45 * fSteps), 1, fSteps - 2);
      const twWalk = walkSurfacePath(
        fWalk.angs[twIdx],
        fWalk.ys[twIdx],
        fWalk.angs[twIdx] + (rng() - 0.5) * 0.28,
        clamp(fWalk.ys[twIdx] - 0.16 - rng() * 0.18, -2.08, -0.2),
        9,
        0.95,
        0.025,
        0.012
      );
      emitWalkSegments(twWalk.pts, veilHalfW * 0.22, 0.88, clamp(rootFrac + 0.15, 0, 0.92), 0.22, arcId, true);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aOther', new THREE.Float32BufferAttribute(others, 3));
  geo.setAttribute('aRibbon', new THREE.Float32BufferAttribute(ribbons, 4));
  geo.setAttribute('aArcMeta', new THREE.Float32BufferAttribute(metas, 4));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  if (geo.boundingSphere) {
    geo.boundingSphere.radius = Math.max(geo.boundingSphere.radius * 1.45, 2.8);
  }
  return geo;
}

function createCreatureMistGeometry(yTop, yBottom, rTop, rBottom) {
  const b = new MeshBuilder('aMistData', 2);
  const radialSegs = 28;
  const heightSegs = 10;

  for (let layer = 0; layer < 2; layer++) {
    const rScale = layer === 0 ? 1.0 : 1.38;
    const layerSeed = layer * 0.53 + 0.17;
    const baseV = b.vertexCount;

    for (let j = 0; j <= heightSegs; j++) {
      const hangT = j / heightSegs;
      const y = yTop + (yBottom - yTop) * hangT;
      const swell = 1.0 + Math.sin(hangT * Math.PI) * 0.24;
      const r = (rTop + (rBottom - rTop) * hangT) * rScale * swell;

      for (let i = 0; i <= radialSegs; i++) {
        const u = i / radialSegs;
        const theta = u * TWO_PI;
        const undul = 1.0 + 0.08 * Math.sin(theta * 5.0 + layer * 2.1 + hangT * 3.0);
        b.addVertex(r * undul * Math.cos(theta), y, r * undul * Math.sin(theta), u, hangT, hangT, layerSeed);
      }
    }

    const stride = radialSegs + 1;
    for (let j = 0; j < heightSegs; j++) {
      for (let i = 0; i < radialSegs; i++) {
        const a = baseV + j * stride + i;
        b.addQuad(a, a + 1, a + stride, a + stride + 1);
      }
    }
  }

  return b.build(2.0);
}

// ============================================================================
// 3. SKY-MANTA & VOID-JELLY GEOMETRIES
// ============================================================================

function createMantaGeometry() {
  const b = new MeshBuilder('aSwimData', 2);
  const uSegs = 36;
  const vSegs = 20;

  const evalWingPos = (uNorm, vNorm, isTop) => {
    const s = Math.abs(uNorm);
    const x = uNorm * 1.55;
    const horn = Math.exp(-Math.pow((s - 0.14) / 0.055, 2.0)) * 0.34;
    const wingLead = -0.82 - horn + Math.pow(s, 1.28) * 1.24;
    const pelvic = Math.exp(-Math.pow((s - 0.16) / 0.085, 2.0)) * 0.16;
    const wingTrail = 0.64 + pelvic - Math.sin(s * Math.PI * 0.72) * 0.26 + Math.pow(s, 1.65) * 0.24;
    const z = wingLead + (wingTrail - wingLead) * vNorm;

    const chordEnv = Math.sin(vNorm * Math.PI);
    const bodyCore = Math.exp(-s * s * 14.0) * 0.165;
    const wingAirfoil = Math.pow(1.0 - s * 0.94, 1.45) * 0.052;
    const dorsalRidge = Math.exp(-s * s * 65.0) * 0.035 * Math.sin(vNorm * Math.PI);
    const halfThick = (bodyCore + wingAirfoil) * Math.pow(chordEnv, 0.72) + (isTop ? dorsalRidge : 0.0);

    const camber = Math.sin(s * Math.PI) * 0.065 * (1.0 - vNorm * 0.5) - s * s * 0.04;
    const y = camber + (isTop ? halfThick : -halfThick * 0.65);

    const flexWeight = clamp(s, 0.0, 1.0);
    const edgeGlow = clamp(
      smoothstep(0.62, 1.0, s) * 0.95 +
        (1.0 - smoothstep(0.0, 0.18, vNorm)) * 0.7 +
        smoothstep(0.84, 1.0, vNorm) * 0.75 +
        horn * 1.4,
      0.0,
      1.0
    );
    return { x, y, z, flexWeight, edgeGlow };
  };

  for (let side = 0; side < 2; side++) {
    const isTop = side === 0;
    const baseV = b.vertexCount;
    for (let j = 0; j <= vSegs; j++) {
      const vNorm = j / vSegs;
      for (let i = 0; i <= uSegs; i++) {
        const uNorm = (i / uSegs) * 2.0 - 1.0;
        const p = evalWingPos(uNorm, vNorm, isTop);
        b.addVertex(p.x, p.y, p.z, Math.abs(uNorm) * 0.92 + 0.04, vNorm * 0.92 + 0.04, p.flexWeight, p.edgeGlow);
      }
    }
    const stride = uSegs + 1;
    for (let j = 0; j < vSegs; j++) {
      for (let i = 0; i < uSegs; i++) {
        const a = baseV + j * stride + i;
        if (isTop) {
          b.addTri(a, a + stride, a + 1);
          b.addTri(a + 1, a + stride, a + stride + 1);
        } else {
          b.addTri(a, a + 1, a + stride);
          b.addTri(a + 1, a + stride + 1, a + stride);
        }
      }
    }
  }

  const tailPts = [];
  const tailRads = [];
  for (let j = 0; j <= 14; j++) {
    const t = j / 14;
    tailPts.push(new THREE.Vector3(0, -0.015 * t, 0.56 + t * 2.15));
    tailRads.push(Math.max(0.004, 0.046 * Math.pow(1.0 - t * 0.92, 1.35)));
  }
  b.addTube(tailPts, tailRads, 4, (t) => [t, 0.45 + 0.55 * t]);

  return b.build(2.2);
}

function createVoidJellyGeometry() {
  const b = new MeshBuilder('aSwimData', 2);
  const radialSegs = 48;
  const bellProfile = [
    [0.002, -0.78], [0.18, -0.75], [0.38, -0.66], [0.56, -0.51],
    [0.69, -0.32], [0.76, -0.11], [0.79, 0.09], [0.77, 0.24],
    [0.64, 0.28], [0.42, 0.14], [0.18, -0.08],
  ];

  const bellBase = b.vertexCount;
  for (let j = 0; j < bellProfile.length; j++) {
    const [baseR, baseZ] = bellProfile[j];
    const v = j / (bellProfile.length - 1);
    const marginWeight = smoothstep(0.38, 0.78, v) * (1.0 - smoothstep(0.82, 1.0, v));

    for (let i = 0; i <= radialSegs; i++) {
      const u = i / radialSegs;
      const theta = u * TWO_PI;
      const scallop = 0.075 * Math.cos(theta * 12.0) * (0.25 + 0.75 * marginWeight);
      const r = baseR * (1.0 + scallop);
      const z = baseZ + 0.055 * Math.cos(theta * 12.0) * marginWeight;
      b.addVertex(r * Math.cos(theta), r * Math.sin(theta), z, u * 2.0, v, 0.0, clamp(marginWeight * 0.95 + (1.0 - v) * 0.25, 0.0, 1.0));
    }
  }

  const stride = radialSegs + 1;
  for (let j = 0; j < bellProfile.length - 1; j++) {
    for (let i = 0; i < radialSegs; i++) {
      const a = bellBase + j * stride + i;
      b.addQuad(a, a + stride, a + 1, a + stride + 1);
    }
  }

  const rng = mulberry32(3177);
  for (let k = 0; k < 8; k++) {
    const ang = (k / 8) * TWO_PI + (rng() - 0.5) * 0.22;
    const isInner = k % 2 === 0;
    const r0 = isInner ? 0.16 : 0.44;
    const len = isInner ? 2.45 + rng() * 0.45 : 1.95 + rng() * 0.55;
    const baseThick = isInner ? 0.036 : 0.022;
    const pts = [];
    const rads = [];
    for (let j = 0; j <= 16; j++) {
      const t = j / 16;
      const swirl = ang + Math.sin(t * 4.2 + k) * 0.24 * t;
      const r = r0 * (1.0 - t * 0.48) + Math.cos(t * 5.0 + k) * 0.05 * t;
      pts.push(new THREE.Vector3(Math.cos(swirl) * r, Math.sin(swirl) * r, 0.05 + t * len));
      rads.push(Math.max(0.004, baseThick * (1.0 - t * 0.86)));
    }
    b.addTube(pts, rads, 4, (t) => [t, 0.4 + 0.6 * t]);
  }

  return b.build(2.1);
}

// ============================================================================
// 4. ABYSSAL SIPHONOPHORE VEIL-WHALE GEOMETRY
// ============================================================================

function createSiphonophoreGeometry() {
  const b = new MeshBuilder('aSpineData', 3);

  const headRadial = 20;
  const headProf = [
    [0.001, -0.505], [0.018, -0.492], [0.034, -0.468],
    [0.039, -0.440], [0.030, -0.415], [0.015, -0.398],
  ];
  const headBase = b.vertexCount;
  for (let j = 0; j < headProf.length; j++) {
    const [baseR, z] = headProf[j];
    const spineT = z + 0.5;
    for (let i = 0; i <= headRadial; i++) {
      const u = i / headRadial;
      const theta = u * TWO_PI;
      const ridge = 1.0 + 0.14 * Math.cos(theta * 8.0) * Math.sin((j / (headProf.length - 1)) * Math.PI);
      const r = baseR * ridge;
      b.addVertex(r * Math.cos(theta), r * Math.sin(theta) * 0.78, z, u, spineT, clamp(spineT, 0, 1), 0.55, 0.35);
    }
  }
  const hStride = headRadial + 1;
  for (let j = 0; j < headProf.length - 1; j++) {
    for (let i = 0; i < headRadial; i++) {
      const a = headBase + j * hStride + i;
      b.addQuad(a, a + hStride, a + 1, a + hStride + 1);
    }
  }

  const lenSegs = 84;
  const crossCols = 8;
  const ribbonBase = b.vertexCount;
  for (let j = 0; j <= lenSegs; j++) {
    const t = j / lenSegs;
    const z = -0.42 + t * 0.92;
    const spineT = clamp(z + 0.5, 0.0, 1.0);
    const widthEnv = Math.sin(Math.pow(t, 0.65) * Math.PI) * 0.095 + 0.008 * (1.0 - t);
    const halfW = widthEnv * (1.0 + 0.16 * Math.sin(t * 42.0));

    for (let i = 0; i <= crossCols; i++) {
      const uNorm = (i / crossCols) * 2.0 - 1.0;
      const absU = Math.abs(uNorm);
      const x = uNorm * halfW;
      const y = (1.0 - absU * absU) * 0.015 * (1.0 - t * 0.5) + Math.sin(t * 36.0 + absU * 2.2) * 0.005 * absU;
      b.addVertex(x, y, z, i / crossCols, t, spineT, smoothstep(0.25, 1.0, absU), 0.0);
    }
  }
  const rStride = crossCols + 1;
  for (let j = 0; j < lenSegs; j++) {
    for (let i = 0; i < crossCols; i++) {
      const a = ribbonBase + j * rStride + i;
      b.addTri(a, a + rStride, a + 1);
      b.addTri(a + 1, a + rStride, a + rStride + 1);
    }
  }

  const veilRows = 4;
  const veilBase = b.vertexCount;
  for (let j = 0; j <= lenSegs; j++) {
    const t = j / lenSegs;
    const z = -0.40 + t * 0.84;
    const spineT = clamp(z + 0.5, 0.0, 1.0);
    const depth = Math.sin(Math.pow(t, 0.7) * Math.PI) * 0.068 * (0.78 + 0.22 * Math.sin(t * 58.0));

    for (let r = 0; r <= veilRows; r++) {
      const vt = r / veilRows;
      const x = Math.sin(t * 28.0 + vt * 1.8) * 0.009 * vt;
      b.addVertex(x, -vt * depth, z, vt, t, spineT, smoothstep(0.15, 1.0, vt) * 0.9, 0.0);
    }
  }
  const vStride = veilRows + 1;
  for (let j = 0; j < lenSegs; j++) {
    for (let r = 0; r < veilRows; r++) {
      const a = veilBase + j * vStride + r;
      b.addQuad(a, a + 1, a + vStride, a + vStride + 1);
    }
  }

  const nodeCount = 26;
  for (let n = 0; n < nodeCount; n++) {
    const nt = (n + 0.5) / nodeCount;
    const zCenter = -0.40 + nt * 0.82;
    const spineT = clamp(zCenter + 0.5, 0.0, 1.0);
    const nodeScale = (0.0082 * (1.0 - nt * 0.52) + 0.0028) * (n % 3 === 0 ? 1.35 : 0.85);
    const yCenter = 0.016 * (1.0 - nt * 0.5);

    const topIdx = b.addVertex(0, yCenter + nodeScale * 1.15, zCenter, 0.5, nt, spineT, 0.2, 1.0);
    const botIdx = b.addVertex(0, yCenter - nodeScale * 0.85, zCenter, 0.5, nt, spineT, 0.2, 1.0);
    const eqBase = b.vertexCount;
    for (let k = 0; k < 6; k++) {
      const ang = (k / 6) * TWO_PI;
      b.addVertex(Math.cos(ang) * nodeScale * 0.95, yCenter, zCenter + Math.sin(ang) * nodeScale * 1.35, k / 6, nt, spineT, 0.2, 1.0);
    }
    for (let k = 0; k < 6; k++) {
      const c0 = eqBase + k;
      const c1 = eqBase + ((k + 1) % 6);
      b.addTri(topIdx, c1, c0);
      b.addTri(botIdx, c0, c1);
    }
  }

  return b.build(2.2);
}

// ============================================================================
// 5. NEW V3 ALIEN ARCHETYPE: AETHERIC RADIOLARIAN (Hollow Crystal Geodesic Cage + Gyro-Core)
// ============================================================================

function createRadiolarianShellGeometry() {
  const b = new MeshBuilder('aAlienData', 3);

  // Build exact golden-ratio icosahedron (12 vertices, 20 faces) then subdivide 1 level -> 42 vertices, 120 struts!
  const phi = (1 + Math.sqrt(5)) * 0.5;
  const rawVerts = [
    [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
    [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
    [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
  ].map((v) => new THREE.Vector3(v[0], v[1], v[2]).normalize());

  const icoFaces = [
    [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
    [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
    [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
  ];

  const verts = rawVerts.map((v) => v.clone());
  const midCache = new Map();
  const getMid = (i, j) => {
    const key = i < j ? `${i}_${j}` : `${j}_${i}`;
    if (midCache.has(key)) return midCache.get(key);
    const idx = verts.length;
    verts.push(verts[i].clone().add(verts[j]).normalize());
    midCache.set(key, idx);
    return idx;
  };

  // Collect all 120 unique geodesic edges of the subdivided hollow lattice cage
  const edgeSet = new Set();
  const edges = [];
  const addEdge = (a, c) => {
    const key = a < c ? `${a}_${c}` : `${c}_${a}`;
    if (!edgeSet.has(key)) {
      edgeSet.add(key);
      edges.push([a, c]);
    }
  };

  for (let f = 0; f < icoFaces.length; f++) {
    const [a, c, d] = icoFaces[f];
    const ab = getMid(a, c);
    const bc = getMid(c, d);
    const ca = getMid(d, a);
    addEdge(a, ab); addEdge(ab, ca); addEdge(ca, a);
    addEdge(c, bc); addEdge(bc, ab); addEdge(ab, c);
    addEdge(d, ca); addEdge(ca, bc); addEdge(bc, d);
    addEdge(ab, bc); addEdge(bc, ca); addEdge(ca, ab);
  }

  // A. Sculpt organic curved hourglass crystal struts along all 120 geodesic edges!
  for (let e = 0; e < edges.length; e++) {
    const p0 = verts[edges[e][0]];
    const p1 = verts[edges[e][1]];
    const pts = [];
    const rads = [];
    const segs = 4;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const p = p0.clone().lerp(p1, t).normalize().multiplyScalar(0.96);
      pts.push(p);
      // Organic bone-crystal flare at nodes, slender sculpted waist at mid-strut
      const flare = 0.022 + 0.026 * Math.pow(Math.abs(t - 0.5) * 2.0, 1.8);
      rads.push(flare);
    }
    b.addTube(pts, rads, 4, (t) => [0.0, Math.pow(Math.abs(t - 0.5) * 2.0, 2.0) * 0.78, 0.0]);
  }

  // B. 12 Long Tapering Radial Crystalline Spines jutting out from the 12 primary icosahedron vertices!
  for (let k = 0; k < 12; k++) {
    const dir = rawVerts[k];
    const pts = [];
    const rads = [];
    const segs = 6;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      pts.push(dir.clone().multiplyScalar(0.92 + t * 0.68));
      rads.push(Math.max(0.004, 0.055 * Math.pow(1.0 - t * 0.92, 1.35)));
    }
    b.addTube(pts, rads, 5, (t) => [0.0, 0.35 + 0.65 * t, 0.0]);
  }

  // C. 10 Delicate Refractive Hanging Filaments descending from the lower lattice hemisphere
  const rng = mulberry32(3091);
  for (let k = 0; k < 10; k++) {
    const ang = (k / 10) * TWO_PI + (rng() - 0.5) * 0.3;
    const r0 = 0.25 + rng() * 0.42;
    const y0 = -Math.sqrt(Math.max(0.1, 0.90 - r0 * r0));
    const len = 1.45 + rng() * 1.15;
    const pts = [];
    const rads = [];
    for (let s = 0; s <= 14; s++) {
      const t = s / 14;
      pts.push(
        new THREE.Vector3(
          Math.cos(ang + t * 0.4) * r0 * (1.0 - t * 0.35),
          y0 - t * len,
          Math.sin(ang + t * 0.4) * r0 * (1.0 - t * 0.35)
        )
      );
      rads.push(Math.max(0.0025, 0.011 * (1.0 - t * 0.85)));
    }
    b.addTube(pts, rads, 4, (t) => [2.0, 0.5 + 0.5 * (1.0 - t), t]);
  }

  return b.build(2.2);
}

function createRadiolarianCoreGeometry() {
  const b = new MeshBuilder('aAlienData', 3);

  // A. Two tilted orthogonal sculpted crystalline gyro-rings orbiting inside the hollow cage!
  const ringConfigs = [
    { majorR: 0.58, minorR: 0.032, tiltX: 0.62, tiltZ: 0.35, ridges: 16 },
    { majorR: 0.42, minorR: 0.026, tiltX: -0.95, tiltZ: 0.78, ridges: 12 },
  ];
  const mRot = new THREE.Matrix4();
  const euler = new THREE.Euler();
  const vTmp = new THREE.Vector3();

  for (let rIdx = 0; rIdx < ringConfigs.length; rIdx++) {
    const cfg = ringConfigs[rIdx];
    euler.set(cfg.tiltX, 0, cfg.tiltZ);
    mRot.makeRotationFromEuler(euler);

    const segU = 40;
    const segV = 8;
    const baseV = b.vertexCount;
    for (let i = 0; i <= segU; i++) {
      const u = i / segU;
      const phi = u * TWO_PI;
      const scallop = 1.0 + 0.22 * Math.cos(phi * cfg.ridges);
      const cx = Math.cos(phi) * cfg.majorR;
      const cz = Math.sin(phi) * cfg.majorR;

      for (let j = 0; j <= segV; j++) {
        const v = j / segV;
        const th = v * TWO_PI;
        const rr = cfg.minorR * scallop;
        const x = (cfg.majorR + rr * Math.cos(th)) * Math.cos(phi);
        const y = rr * Math.sin(th) * 1.35;
        const z = (cfg.majorR + rr * Math.cos(th)) * Math.sin(phi);
        vTmp.set(x, y, z).applyMatrix4(mRot);
        b.addVertex(vTmp.x, vTmp.y, vTmp.z, u, v, 1.0, 0.55 + 0.35 * Math.abs(Math.cos(phi * cfg.ridges * 0.5)), 0.0);
      }
    }
    const stride = segV + 1;
    for (let i = 0; i < segU; i++) {
      for (let j = 0; j < segV; j++) {
        const a = baseV + i * stride + j;
        b.addQuad(a, a + 1, a + stride, a + stride + 1);
      }
    }
  }

  // B. Central Stellated Prismatic Crystal Nucleus (glowW = 1.0!)
  const nucR = 0.24;
  const top = b.addVertex(0, nucR * 1.45, 0, 0.5, 0, 1.0, 1.0, 0.0);
  const bot = b.addVertex(0, -nucR * 1.45, 0, 0.5, 1, 1.0, 1.0, 0.0);
  const eqBase = b.vertexCount;
  const sides = 8;
  for (let k = 0; k < sides; k++) {
    const ang = (k / sides) * TWO_PI;
    const rad = k % 2 === 0 ? nucR * 1.15 : nucR * 0.68;
    b.addVertex(Math.cos(ang) * rad, 0, Math.sin(ang) * rad, k / sides, 0.5, 1.0, 1.0, 0.0);
  }
  for (let k = 0; k < sides; k++) {
    const c0 = eqBase + k;
    const c1 = eqBase + ((k + 1) % sides);
    b.addTri(top, c1, c0);
    b.addTri(bot, c0, c1);
  }

  return b.build(1.5);
}

// ============================================================================
// 6. NEW V3 ALIEN ARCHETYPE: CYCLONE LEVIATHAN KITE (Swept Triple-Finned Ember-Sail)
// ============================================================================

function createCycloneKiteGeometry() {
  const b = new MeshBuilder('aAlienData', 3); // x: spanFrac, y: sailMask, z: ribbonT

  // A. Swept Primary Living Airfoil Wings + Split Hammerhead Crest (facing -Z, span +/-1.12)
  const uSegs = 40;
  const vSegs = 16;

  const evalKiteWing = (uNorm, vNorm, isTop) => {
    const s = Math.abs(uNorm);
    const x = uNorm * 1.12;

    // Dramatic swept scythe-delta leading edge + split hammerhead cranial foil near nose!
    const hammer = Math.exp(-Math.pow((s - 0.14) / 0.08, 2.0)) * 0.24;
    const zLead = -0.42 - hammer + Math.pow(s, 1.15) * 0.56 - Math.sin(s * Math.PI) * 0.12;
    // Deeply scalloped concave trailing ember-sail margin
    const zTrail = 0.22 - Math.sin(s * Math.PI * 0.85) * 0.18 + Math.pow(s, 1.45) * 0.22;
    const z = zLead + (zTrail - zLead) * vNorm;

    // Armored spine core + prominent raised skeletal radial wing spars across the sail!
    const chord = Math.sin(vNorm * Math.PI);
    const spineCore = Math.exp(-s * s * 48.0) * 0.082;
    const leadSpar = Math.exp(-vNorm * vNorm * 38.0) * 0.032 * (1.0 - s * 0.65);
    const radialRib = Math.pow(Math.max(0, Math.cos(s * Math.PI * 7.0)), 6.0) * 0.018 * (1.0 - vNorm * 0.4);
    const halfThick = (spineCore + leadSpar + radialRib + 0.008 * (1.0 - s * 0.7)) * Math.pow(chord, 0.65);

    // Sleek gull-wing anhedral-dihedral sweep
    const arch = Math.sin(s * Math.PI) * 0.065 - s * s * 0.055;
    const y = arch + (isTop ? halfThick : -halfThick * 0.58);

    // Armored spars have sailMask ~0; taut glowing translucent ember webbing has sailMask ~1!
    const isSpar = clamp((spineCore * 14.0) + (leadSpar * 26.0) + (radialRib * 38.0), 0.0, 1.0);
    const sailMask = 1.0 - isSpar;
    return { x, y, z, span: s, sailMask };
  };

  for (let side = 0; side < 2; side++) {
    const isTop = side === 0;
    const baseV = b.vertexCount;
    for (let j = 0; j <= vSegs; j++) {
      const v = j / vSegs;
      for (let i = 0; i <= uSegs; i++) {
        const uNorm = (i / uSegs) * 2.0 - 1.0;
        const p = evalKiteWing(uNorm, v, isTop);
        b.addVertex(p.x, p.y, p.z, Math.abs(uNorm), v, p.span, p.sailMask, 0.0);
      }
    }
    const stride = uSegs + 1;
    for (let j = 0; j < vSegs; j++) {
      for (let i = 0; i < uSegs; i++) {
        const a = baseV + j * stride + i;
        if (isTop) {
          b.addTri(a, a + stride, a + 1);
          b.addTri(a + 1, a + stride, a + stride + 1);
        } else {
          b.addTri(a, a + 1, a + stride);
          b.addTri(a + 1, a + stride + 1, a + stride);
        }
      }
    }
  }

  // B. Twin Swept Aft Ventral Stabilizer Fins (completing the unmistakable triple-finned silhouette!)
  for (let side = -1; side <= 1; side += 2) {
    const baseV = b.vertexCount;
    const cols = 8;
    const rows = 6;
    for (let j = 0; j <= rows; j++) {
      const vt = j / rows;
      for (let i = 0; i <= cols; i++) {
        const st = i / cols;
        const x = side * (0.04 + st * 0.44);
        const zL = 0.14 + st * 0.24;
        const zT = 0.36 + st * 0.16;
        const z = zL + (zT - zL) * vt;
        const y = -0.02 - st * 0.14;
        b.addVertex(x, y, z, st, vt, st * 0.5, 0.85 * (1.0 - Math.exp(-vt * 12.0)), 0.0);
      }
    }
    const stride = cols + 1;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const a = baseV + j * stride + i;
        b.addQuad(a, a + 1, a + stride, a + stride + 1);
      }
    }
  }

  // C. Tall Swept Dorsal Vertical Keel Sail along the armored spine
  const keelBase = b.vertexCount;
  const kCols = 14;
  const kRows = 4;
  for (let j = 0; j <= kRows; j++) {
    const ht = j / kRows;
    for (let i = 0; i <= kCols; i++) {
      const lt = i / kCols;
      const z = -0.34 + lt * 0.82;
      const maxH = Math.sin(Math.pow(lt, 0.72) * Math.PI) * 0.22;
      b.addVertex(0, 0.03 + ht * maxH, z + ht * 0.14, lt, ht, 0.15, 0.25 + 0.75 * ht, 0.0);
    }
  }
  const kStride = kCols + 1;
  for (let j = 0; j < kRows; j++) {
    for (let i = 0; i < kCols; i++) {
      const a = keelBase + j * kStride + i;
      b.addQuad(a, a + 1, a + kStride, a + kStride + 1);
    }
  }

  // D. Twin Long Trailing Wingtip Wind-Wake Ribbon Streamers + Central Tail Streamer
  const ribbonAnchors = [
    { x: -1.08, y: -0.04, z: 0.22, len: 0.92, w: 0.032 },
    { x: 1.08, y: -0.04, z: 0.22, len: 0.92, w: 0.032 },
    { x: 0.0, y: -0.01, z: 0.36, len: 0.88, w: 0.024 },
  ];
  for (let r = 0; r < ribbonAnchors.length; r++) {
    const ra = ribbonAnchors[r];
    const rBase = b.vertexCount;
    const segs = 16;
    for (let j = 0; j <= segs; j++) {
      const t = j / segs;
      const hw = ra.w * (1.0 - t * 0.88);
      const z = ra.z + t * ra.len;
      b.addVertex(ra.x - hw, ra.y, z, 0, t, Math.abs(ra.x), 0.9, t);
      b.addVertex(ra.x + hw, ra.y, z, 1, t, Math.abs(ra.x), 0.9, t);
    }
    for (let j = 0; j < segs; j++) {
      const a = rBase + j * 2;
      b.addQuad(a, a + 1, a + 2, a + 3);
    }
  }

  return b.build(2.2);
}

// ============================================================================
// 7. NEW V3 ALIEN ARCHETYPE: SOLAR CROWN-ANEMONE (Hollow Undulating Torus Halo-Crown)
// ============================================================================

function createCrownAnemoneGeometry() {
  const b = new MeshBuilder('aAlienData', 3); // x: ciliaMask, y: anchorHangT, z: ringAngleNorm

  // A. Sculpted Hollow Organic Torus Halo-Crown (majorR = 0.62, minorR = 0.135, open sky right through the center!)
  const segU = 64;
  const segV = 20;
  const torusBase = b.vertexCount;
  const majorR = 0.62;
  const minorR = 0.135;

  for (let i = 0; i <= segU; i++) {
    const u = i / segU;
    const phi = u * TWO_PI;
    const lobe = 1.0 + 0.12 * Math.cos(phi * 16.0) + 0.045 * Math.sin(phi * 5.0);
    const crownWaveY = 0.045 * Math.sin(phi * 4.0);

    for (let j = 0; j <= segV; j++) {
      const v = j / segV;
      const theta = v * TWO_PI;
      const radialMod = minorR * lobe * (1.0 + 0.16 * Math.cos(theta * 3.0));
      const rRing = majorR + radialMod * Math.cos(theta);
      const y = crownWaveY + radialMod * Math.sin(theta) * 0.78;
      // Highlight the inner aperture lip (cos(theta) < -0.4) for glowing cilia transition
      const innerRim = smoothstep(-0.2, -0.95, Math.cos(theta)) * 0.35;
      b.addVertex(rRing * Math.cos(phi), y, rRing * Math.sin(phi), u * 4.0, v, innerRim, 0.0, u);
    }
  }

  const tStride = segV + 1;
  for (let i = 0; i < segU; i++) {
    for (let j = 0; j < segV; j++) {
      const a = torusBase + i * tStride + j;
      b.addQuad(a, a + 1, a + tStride, a + tStride + 1);
    }
  }

  // B. 48 Inward-Pointing Bioluminescent Cilia Fronds ringing the hollow aperture!
  const ciliaCount = 48;
  for (let k = 0; k < ciliaCount; k++) {
    const u = k / ciliaCount;
    const phi = u * TWO_PI;
    const altY = (k % 2 === 0 ? 1 : -1) * 0.032;
    const crownY = 0.045 * Math.sin(phi * 4.0);
    const pts = [];
    const rads = [];
    const segs = 6;
    const tipR = k % 3 === 0 ? 0.21 : 0.29;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const r = 0.50 + (tipR - 0.50) * t;
      const curveY = crownY + altY * (1.0 - t * 0.4) + Math.sin(t * Math.PI) * 0.035 * (k % 2 === 0 ? 1 : -1);
      pts.push(new THREE.Vector3(Math.cos(phi) * r, curveY, Math.sin(phi) * r));
      rads.push(Math.max(0.004, 0.022 * (1.0 - t * 0.82)));
    }
    b.addTube(pts, rads, 4, (t) => [0.35 + 0.65 * t, 0.0, u]);
  }

  // C. 20 Long Swaying Anchor Curtain Filaments descending from the outer torus belly!
  const rng = mulberry32(7213);
  const curtainCount = 20;
  for (let k = 0; k < curtainCount; k++) {
    const u = k / curtainCount;
    const phi = u * TWO_PI + (rng() - 0.5) * 0.14;
    const r0 = majorR + (rng() - 0.5) * 0.08;
    const y0 = 0.045 * Math.sin(phi * 4.0) - 0.09;
    const len = 1.15 + rng() * 0.85;
    const pts = [];
    const rads = [];
    for (let s = 0; s <= 14; s++) {
      const t = s / 14;
      const driftAng = phi + Math.sin(t * 3.2 + k) * 0.12 * t;
      const r = r0 * (1.0 - t * 0.14) + Math.cos(t * 4.0 + k) * 0.04 * t;
      pts.push(new THREE.Vector3(Math.cos(driftAng) * r, y0 - t * len, Math.sin(driftAng) * r));
      rads.push(Math.max(0.003, 0.015 * (1.0 - t * 0.86)));
    }
    b.addTube(pts, rads, 4, (t) => [0.15 * (1.0 - t), t, u]);
  }

  return b.build(2.15);
}

// ============================================================================
// MAIN ECOSYSTEM CONTROLLER CLASS
// ============================================================================

export class JovianEcosystem {
  constructor(scene, textureLoader) {
    this.scene = scene;
    this.loader = textureLoader || new THREE.TextureLoader();

    this.root = new THREE.Group();
    this.root.name = 'JovianEcosystem';
    this.scene.add(this.root);

    this.textures = {
      floaterAlbedo: this._loadTexture('/assets/textures/floater-albedo.png', true),
      floaterNormal: this._loadTexture('/assets/textures/floater-normal.png', false),
      medusaAlbedo: this._loadTexture('/assets/textures/medusa-albedo.png', true),
      medusaNormal: this._loadTexture('/assets/textures/medusa-normal.png', false),
      mantaAlbedo: this._loadTexture('/assets/textures/manta-albedo.png', true),
      mantaNormal: this._loadTexture('/assets/textures/manta-normal.png', false),
      // V8 PATINA 1024² seamless PBR micro-textures (neutral 1x1 fallback until decoded)
      membraneAlbedo: this._makeNeutralTexture(232, 222, 208, true),
      membraneNormal: this._makeNeutralTexture(128, 128, 255, false),
      membraneRoughness: this._makeNeutralTexture(148, 148, 148, false),
      crystalAlbedo: this._makeNeutralTexture(212, 218, 224, true),
      crystalNormal: this._makeNeutralTexture(128, 128, 255, false),
      crystalRoughness: this._makeNeutralTexture(118, 118, 118, false),
    };

    // Shared global HDR atmosphere / lighting / sonar / 11-biome / V8 micro-texture uniform objects (O(1) per-frame updates!)
    this.sharedUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.46, 0.56, -0.68).normalize() },
      uSunColor: { value: new THREE.Color(0xffe1a6).multiplyScalar(4.4) },
      uSkyZenith: { value: new THREE.Color(0x285684).multiplyScalar(1.35) },
      uSkyHorizon: { value: new THREE.Color(0xc9b48c).multiplyScalar(1.15) },
      uAmbientTop: { value: new THREE.Color(0x6da4d6).multiplyScalar(0.95) },
      uAmbientBottom: { value: new THREE.Color(0x52301d).multiplyScalar(0.65) },
      uFogColor: { value: new THREE.Color(0x8a6d52) },
      uHazeAmount: { value: 0.28 },
      uStormIntensity: { value: 0.35 },
      uBiolumMult: { value: 1.0 },
      uAccentColor: { value: new THREE.Color(0x6bd4ff) },
      uAuroraColorA: { value: new THREE.Color(0x22ff99) },
      uAuroraColorB: { value: new THREE.Color(0x8844ff) },
      uAuroraStrength: { value: 0.0 },
      uIridescence: { value: 0.0 },
      uDiamondRain: { value: 0.0 },
      uRainDensity: { value: 0.0 },
      uSpriteStorm: { value: 0.0 },
      uWispCurl: { value: 0.5 },
      uFogBankDensity: { value: 0.85 },
      uMembraneAlbedo: { value: this.textures.membraneAlbedo },
      uMembraneNormal: { value: this.textures.membraneNormal },
      uMembraneRoughness: { value: this.textures.membraneRoughness },
      uCrystalAlbedo: { value: this.textures.crystalAlbedo },
      uCrystalNormal: { value: this.textures.crystalNormal },
      uCrystalRoughness: { value: this.textures.crystalRoughness },
      uLightningPos: {
        value: [
          new THREE.Vector4(0, 0, 0, 0),
          new THREE.Vector4(0, 0, 0, 0),
          new THREE.Vector4(0, 0, 0, 0),
          new THREE.Vector4(0, 0, 0, 0),
        ],
      },
      uLightningCol: {
        value: [
          new THREE.Color(0xa6dcff),
          new THREE.Color(0xa6dcff),
          new THREE.Color(0xa6dcff),
          new THREE.Color(0xa6dcff),
        ],
      },
      uSonarOrigin: { value: new THREE.Vector3() },
      uSonarRadius: { value: 0 },
      uSonarStrength: { value: 0 },
    };

    // Build all shared sculptural procedural geometries once
    this.geometries = {
      floaterClassic: createFloaterDomeGeometry('classic'),
      floaterSpire: createFloaterDomeGeometry('spire'),
      floaterBellows: createFloaterDomeGeometry('bellows'),
      floaterTendrils: createFloaterTendrilGeometry(),
      floaterMist: createCreatureMistGeometry(-0.62, -3.15, 0.44, 0.62),
      medusaClassic: createMedusaGeometry(false),
      medusaTwinLobe: createMedusaGeometry(true),
      medusaArcsClassic: createMedusaArcGeometry(false),
      medusaArcsTwinLobe: createMedusaArcGeometry(true),
      medusaMist: createCreatureMistGeometry(-0.75, -3.45, 0.56, 0.72),
      manta: createMantaGeometry(),
      voidJelly: createVoidJellyGeometry(),
      siphonophore: createSiphonophoreGeometry(),
      radiolarianShell: createRadiolarianShellGeometry(),
      radiolarianCore: createRadiolarianCoreGeometry(),
      cycloneKite: createCycloneKiteGeometry(),
      crownAnemone: createCrownAnemoneGeometry(),
    };

    // Entity collections
    this.floaterPods = [];
    this.floaters = [];
    this.medusas = [];
    this.hunterFlocks = [];
    this.hunters = [];
    this.siphonophores = [];
    this.radiolarians = [];
    this.kiteFormations = [];
    this.cycloneKites = [];
    this.crownAnemones = [];

    // Reusable scratch vectors & fallback weights array (zero per-frame allocations)
    this._tmpPos = new THREE.Vector3();
    this._tmpNext = new THREE.Vector3();
    this._tmpLook = new THREE.Vector3();
    this._nearestPos = new THREE.Vector3();
    this._showcasePos = new THREE.Vector3();
    this._fallbackWeights = new Float32Array(11);
    this._lastSonarWhaleTime = -10;
    this._lastSonarActive = false;

    this._spawnFloaters();
    this._spawnMedusas();
    this._spawnHunters();
    this._spawnHunterSporeTrails();
    this._spawnSiphonophores();
    this._spawnRadiolarians();
    this._spawnCycloneKites();
    this._spawnCrownAnemones();

    // Asynchronously load V8 PATINA micro-textures & hot-swap into sharedUniforms when decoded
    this._loadMicroTexture('/assets/textures/membrane-albedo.png', true, 'membraneAlbedo', 'uMembraneAlbedo');
    this._loadMicroTexture('/assets/textures/membrane-normal.png', false, 'membraneNormal', 'uMembraneNormal');
    this._loadMicroTexture('/assets/textures/membrane-roughness.png', false, 'membraneRoughness', 'uMembraneRoughness');
    this._loadMicroTexture('/assets/textures/crystal-albedo.png', true, 'crystalAlbedo', 'uCrystalAlbedo');
    this._loadMicroTexture('/assets/textures/crystal-normal.png', false, 'crystalNormal', 'uCrystalNormal');
    this._loadMicroTexture('/assets/textures/crystal-roughness.png', false, 'crystalRoughness', 'uCrystalRoughness');
  }

  _makeNeutralTexture(r, g, b, isSRGB) {
    const data = new Uint8Array([r, g, b, 255]);
    const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }

  _loadMicroTexture(path, isSRGB, texKey, uniformKey) {
    if (typeof window === 'undefined' || !this.loader || typeof this.loader.load !== 'function') return;
    this.loader.load(
      path,
      (tex) => {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = 4;
        tex.needsUpdate = true;
        const oldTex = this.textures[texKey];
        this.textures[texKey] = tex;
        this.sharedUniforms[uniformKey].value = tex;
        if (oldTex && oldTex.isDataTexture) oldTex.dispose();
      },
      undefined,
      () => {
        // Keep neutral 1x1 fallback seamlessly if texture fails to load
      }
    );
  }

  _loadTexture(path, isSRGB) {
    const tex = this.loader.load(path);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = 4;
    return tex;
  }

  _makeMaterial(vertexShader, fragmentShader, extraUniforms, opts = {}) {
    return new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader,
      fragmentShader,
      uniforms: {
        ...this.sharedUniforms,
        uPhase: { value: extraUniforms.uPhase ?? 0 },
        uVariant: { value: extraUniforms.uVariant ?? 0.5 },
        uCallPulse: { value: 0 },
        uSonarExcite: { value: 0 },
        uScaleFade: { value: 1 },
        ...extraUniforms,
      },
      side: opts.side ?? THREE.FrontSide,
      depthWrite: opts.depthWrite ?? true,
      depthTest: opts.depthTest ?? true,
      transparent: opts.transparent ?? false,
      blending: opts.blending ?? THREE.NormalBlending,
      premultipliedAlpha: opts.premultipliedAlpha ?? false,
    });
  }

  // --------------------------------------------------------------------------
  // SPAWN 1: COLOSSAL JOVIAN FLOATERS (Multi-scale pods: Classic, Spire & Ember-Bellows!)
  // --------------------------------------------------------------------------
  _spawnFloaters() {
    const rng = mulberry32(1980);

    const podConfigs = [
      {
        name: 'HeroForwardPod',
        anchor: new THREE.Vector3(-75, -18, -455),
        drift: new THREE.Vector3(0.70, 0.10, -0.35),
        // Epic IMAX panoramic framing (255m–680m): leaves central & upper-right sky/cloud cliffs wide open!
        members: [
          { off: [-115, -6, 115], scale: 52, variant: 0.18, style: 'classic' }, // Left-third hero Matriarch (~390m)
          { off: [42, -36, -65], scale: 40, variant: 0.52, style: 'spire' },    // Deep lower-center Cathedral Spire (~524m)
          { off: [-145, -52, 200], scale: 16.5, variant: 0.36, style: 'classic' }, // Lower-left foreground juvenile (~344m)
          { off: [-155, 66, -210], scale: 74, variant: 0.08, style: 'bellows' }, // Distant colossal cloud-cliff Elder (~705m)
          { off: [310, -48, -110], scale: 34, variant: 0.82, style: 'spire' },  // Far lower-right canyon spire (~615m)
          { off: [-210, -22, 25], scale: 46, variant: 0.62, style: 'bellows' }, // Armored Cyclone bellows (~517m)
        ],
      },
      {
        name: 'UpperCanopyPod',
        anchor: new THREE.Vector3(270, 390, 170),
        drift: new THREE.Vector3(-0.72, 0.15, 0.52),
        members: [
          { off: [0, 15, 0], scale: 86, variant: 0.25, style: 'spire' },
          { off: [-110, -32, 68], scale: 54, variant: 0.61, style: 'classic' },
          { off: [92, 48, -74], scale: 42, variant: 0.84, style: 'bellows' },
          { off: [-46, 62, -98], scale: 26, variant: 0.14, style: 'classic' },
          { off: [118, -46, 84], scale: 32, variant: 0.44, style: 'spire' },
          { off: [-18, -72, -32], scale: 17, variant: 0.76, style: 'classic' },
        ],
      },
      {
        name: 'AbyssalDriftPod',
        anchor: new THREE.Vector3(-310, -385, 250),
        drift: new THREE.Vector3(0.62, -0.10, -0.70),
        members: [
          { off: [0, 0, 0], scale: 92, variant: 0.32, style: 'bellows' },
          { off: [115, 42, -82], scale: 58, variant: 0.72, style: 'classic' },
          { off: [-96, -36, 76], scale: 44, variant: 0.12, style: 'spire' },
          { off: [48, -58, 92], scale: 24, variant: 0.56, style: 'bellows' },
          { off: [-64, 54, -88], scale: 18, variant: 0.88, style: 'classic' },
          { off: [-140, -12, -45], scale: 38, variant: 0.68, style: 'bellows' },
        ],
      },
    ];

    for (let p = 0; p < podConfigs.length; p++) {
      const cfg = podConfigs[p];
      const pod = {
        name: cfg.name,
        anchor: cfg.anchor.clone(),
        drift: cfg.drift.clone(),
        wrappedAnchor: cfg.anchor.clone(),
        members: [],
      };
      this.floaterPods.push(pod);

      for (let m = 0; m < cfg.members.length; m++) {
        const mc = cfg.members[m];
        const phase = rng() * TWO_PI;
        const styleNum = mc.style === 'spire' ? 1.0 : mc.style === 'bellows' ? 2.0 : 0.0;
        const domeGeo =
          mc.style === 'spire'
            ? this.geometries.floaterSpire
            : mc.style === 'bellows'
            ? this.geometries.floaterBellows
            : this.geometries.floaterClassic;
        const affinity =
          mc.style === 'spire'
            ? SPECIES_AFFINITY.floaterSpire
            : mc.style === 'bellows'
            ? SPECIES_AFFINITY.floaterBellows
            : SPECIES_AFFINITY.floaterClassic;

        const group = new THREE.Group();
        const domeMat = this._makeMaterial(
          FLOATER_DOME_VERT,
          FLOATER_DOME_FRAG,
          {
            uAlbedoMap: { value: this.textures.floaterAlbedo },
            uNormalMap: { value: this.textures.floaterNormal },
            uFloaterStyle: { value: styleNum },
            uPhase: { value: phase },
            uVariant: { value: mc.variant },
          },
          { side: THREE.DoubleSide, depthWrite: true }
        );
        const tendrilMat = this._makeMaterial(
          FLOATER_TENDRIL_VERT,
          FLOATER_TENDRIL_FRAG,
          { uPhase: { value: phase }, uVariant: { value: mc.variant } },
          { side: THREE.FrontSide, depthWrite: true }
        );
        const mistMat = this._makeMaterial(
          CREATURE_MIST_VERT,
          CREATURE_MIST_FRAG,
          { uPhase: { value: phase }, uVariant: { value: mc.variant } },
          {
            side: THREE.DoubleSide,
            depthWrite: false,
            transparent: true,
            blending: THREE.NormalBlending,
            premultipliedAlpha: true,
          }
        );

        const domeMesh = new THREE.Mesh(domeGeo, domeMat);
        const tendrilMesh = new THREE.Mesh(this.geometries.floaterTendrils, tendrilMat);
        const mistMesh = new THREE.Mesh(this.geometries.floaterMist, mistMat);
        mistMesh.renderOrder = 3;
        group.add(domeMesh, tendrilMesh, mistMesh);
        this.root.add(group);

        const floater = {
          type: 'floater',
          style: mc.style,
          affinity,
          presenceSpread: rng() * 0.14,
          altDriftSign: rng() > 0.5 ? 1 : -1,
          pod,
          group,
          domeMat,
          tendrilMat,
          mistMat,
          localOffset: new THREE.Vector3(mc.off[0], mc.off[1], mc.off[2]),
          worldPos: new THREE.Vector3(),
          baseScale: mc.scale,
          phase,
          bobFreq: 0.08 + rng() * 0.06,
          bobAmp: 3.6 + rng() * 4.8,
          yawBase: rng() * TWO_PI,
          yawSpeed: (rng() - 0.5) * 0.012,
          callPulse: 0,
          sonarExcite: 0,
          sonarHitId: -1,
          presence: 1,
        };
        pod.members.push(floater);
        this.floaters.push(floater);
      }
    }
  }

  // --------------------------------------------------------------------------
  // SPAWN 2: SOLITARY OBSIDIAN STORM MEDUSAS (Widely-spaced lone monarchs — Classic & Twin-Lobed!)
  // Absent in sunny Citadels; one monumental solitary monarch rules the forward storm canyon in Supercell/Squall/Diamond!
  // --------------------------------------------------------------------------
  _spawnMedusas() {
    const rng = mulberry32(7411);
    const configs = [
      // Monolithic solitary storm monarchs reframed wider for panoramic IMAX thunderhead vistas (~0.30x drift)
      { pos: [-158, 12, -395], scale: 72, drift: [0.39, 0.05, 0.24], twin: false },
      { pos: [410, -45, -565], scale: 68, drift: [-0.45, 0.07, 0.27], twin: true },
      { pos: [-160, 485, -190], scale: 66, drift: [0.45, 0.04, -0.48], twin: true },
      { pos: [145, -455, -180], scale: 76, drift: [-0.48, 0.07, -0.36], twin: false },
      { pos: [490, 145, 360], scale: 64, drift: [-0.60, 0.08, -0.42], twin: false },
      { pos: [-490, -165, 420], scale: 70, drift: [0.63, -0.06, -0.45], twin: true },
    ];

    for (let i = 0; i < configs.length; i++) {
      const cfg = configs[i];
      const phase = rng() * TWO_PI;
      const variant = rng();

      const group = new THREE.Group();
      const bodyMat = this._makeMaterial(
        MEDUSA_DOME_VERT,
        MEDUSA_DOME_FRAG,
        {
          uAlbedoMap: { value: this.textures.medusaAlbedo },
          uNormalMap: { value: this.textures.medusaNormal },
          uPhase: { value: phase },
          uVariant: { value: variant },
        },
        { side: THREE.DoubleSide, depthWrite: true }
      );
      const arcMat = this._makeMaterial(
        MEDUSA_ARC_VERT,
        MEDUSA_ARC_FRAG,
        { uPhase: { value: phase }, uVariant: { value: variant } },
        {
          side: THREE.DoubleSide,
          depthWrite: false,
          transparent: true,
          blending: THREE.AdditiveBlending,
          premultipliedAlpha: true,
        }
      );
      const mistMat = this._makeMaterial(
        CREATURE_MIST_VERT,
        CREATURE_MIST_FRAG,
        { uPhase: { value: phase }, uVariant: { value: variant } },
        {
          side: THREE.DoubleSide,
          depthWrite: false,
          transparent: true,
          blending: THREE.NormalBlending,
          premultipliedAlpha: true,
        }
      );

      const bodyMesh = new THREE.Mesh(
        cfg.twin ? this.geometries.medusaTwinLobe : this.geometries.medusaClassic,
        bodyMat
      );
      const arcMesh = new THREE.Mesh(
        cfg.twin ? this.geometries.medusaArcsTwinLobe : this.geometries.medusaArcsClassic,
        arcMat
      );
      const mistMesh = new THREE.Mesh(this.geometries.medusaMist, mistMat);
      mistMesh.renderOrder = 3;
      arcMesh.renderOrder = 4;
      group.add(bodyMesh, mistMesh, arcMesh);
      this.root.add(group);

      this.medusas.push({
        type: 'medusa',
        affinity: SPECIES_AFFINITY.medusa,
        presenceSpread: rng() * 0.14,
        altDriftSign: rng() > 0.5 ? 1 : -1,
        group,
        bodyMat,
        arcMat,
        mistMat,
        basePos: new THREE.Vector3(cfg.pos[0], cfg.pos[1], cfg.pos[2]),
        drift: new THREE.Vector3(cfg.drift[0], cfg.drift[1], cfg.drift[2]),
        worldPos: new THREE.Vector3(),
        baseScale: cfg.scale,
        phase,
        bobFreq: 0.06 + rng() * 0.04,
        bobAmp: 4.5 + rng() * 3.8,
        yawBase: rng() * TWO_PI,
        callPulse: 0,
        sonarExcite: 0,
        sonarHitId: -1,
        presence: 0,
      });
    }
  }

  // --------------------------------------------------------------------------
  // SPAWN 3: BIOLUMINESCENT SKY-MANTAS & VOID-JELLIES (Banking Flocks!)
  // --------------------------------------------------------------------------
  _spawnHunters() {
    const rng = mulberry32(2049);

    const flockConfigs = [
      // Hero opening Sky-Manta flock gliding along lower-right mid-canyon (leaving upper sky/cliffs wide open!)
      {
        anchor: new THREE.Vector3(122, -46, -295),
        orbitRx: 54, orbitRy: 16, orbitRz: 44, orbitSpeed: 0.075,
        drift: new THREE.Vector3(-0.58, 0.10, -0.72),
        count: 7, jellyRatio: 0.0, scaleMin: 4.8, scaleMax: 8.0, startAngle: 0.45,
      },
      // Forward-mid Void-Jelly drift (serene slow pulsing in Aurora, Amber Abyss, Supercell, Phosphine)
      {
        anchor: new THREE.Vector3(145, 16, -340),
        orbitRx: 58, orbitRy: 24, orbitRz: 52, orbitSpeed: 0.052,
        drift: new THREE.Vector3(0.72, 0.30, -0.48),
        count: 7, jellyRatio: 1.0, scaleMin: 7.0, scaleMax: 12.5, startAngle: 1.6,
      },
      // Deep canyon Sky-Manta squadron
      {
        anchor: new THREE.Vector3(-230, -250, 210),
        orbitRx: 96, orbitRy: 26, orbitRz: 84, orbitSpeed: 0.088,
        drift: new THREE.Vector3(1.35, -0.18, -1.15),
        count: 8, jellyRatio: 0.0, scaleMin: 8.0, scaleMax: 14.5, startAngle: 3.4,
      },
      // Upper Void-Jelly & Manta drift
      {
        anchor: new THREE.Vector3(-160, 320, -210),
        orbitRx: 76, orbitRy: 30, orbitRz: 70, orbitSpeed: 0.062,
        drift: new THREE.Vector3(-1.05, 0.26, -0.76),
        count: 8, jellyRatio: 0.65, scaleMin: 8.0, scaleMax: 14.5, startAngle: 5.1,
      },
    ];

    for (let f = 0; f < flockConfigs.length; f++) {
      const cfg = flockConfigs[f];
      const flock = {
        anchor: cfg.anchor.clone(),
        wrappedAnchor: cfg.anchor.clone(),
        drift: cfg.drift.clone(),
        orbitRx: cfg.orbitRx,
        orbitRy: cfg.orbitRy,
        orbitRz: cfg.orbitRz,
        orbitSpeed: cfg.orbitSpeed,
        startAngle: cfg.startAngle,
        members: [],
      };
      this.hunterFlocks.push(flock);

      for (let i = 0; i < cfg.count; i++) {
        const isJelly = rng() < cfg.jellyRatio;
        const phase = rng() * TWO_PI;
        const variant = rng();
        const scale = cfg.scaleMin + rng() * (cfg.scaleMax - cfg.scaleMin);

        const mat = this._makeMaterial(
          MANTA_VERT,
          MANTA_FRAG,
          {
            uAlbedoMap: { value: this.textures.mantaAlbedo },
            uNormalMap: { value: this.textures.mantaNormal },
            uIsJelly: { value: isJelly ? 1.0 : 0.0 },
            uPhase: { value: phase },
            uVariant: { value: variant },
          },
          { side: THREE.DoubleSide, depthWrite: true }
        );

        const mesh = new THREE.Mesh(isJelly ? this.geometries.voidJelly : this.geometries.manta, mat);
        this.root.add(mesh);

        const arcLag = i * 0.24 + (rng() - 0.5) * 0.08;
        const lateralOff = (i % 2 === 0 ? 1 : -1) * (6 + Math.floor(i / 2) * 9.5 + rng() * 5);
        const vertOff = ((i % 3) - 1) * 7.5 + (rng() - 0.5) * 6;

        const hunter = {
          type: isJelly ? 'jelly' : 'manta',
          affinity: isJelly ? SPECIES_AFFINITY.jelly : SPECIES_AFFINITY.manta,
          presenceSpread: rng() * 0.14,
          isJelly,
          flock,
          mesh,
          mat,
          baseScale: scale,
          arcLag,
          lateralOff,
          vertOff,
          phase,
          worldPos: new THREE.Vector3(),
          sonarExcite: 0,
          presence: 1,
        };
        flock.members.push(hunter);
        this.hunters.push(hunter);
      }
    }
  }

  _spawnHunterSporeTrails() {
    const rng = mulberry32(8429);
    const sporesPerHunter = 18;
    const total = this.hunters.length * sporesPerHunter;

    const positions = new Float32Array(total * 3);
    const meta = new Float32Array(total * 4);
    const baseTrailT = new Float32Array(total);
    const scatter = new Float32Array(total * 3);

    for (let h = 0; h < this.hunters.length; h++) {
      for (let s = 0; s < sporesPerHunter; s++) {
        const idx = h * sporesPerHunter + s;
        const trailT = (s + 0.3 + rng() * 0.65) / sporesPerHunter;
        baseTrailT[idx] = trailT;
        meta[idx * 4 + 0] = trailT;
        meta[idx * 4 + 1] = rng();
        meta[idx * 4 + 2] = 2.6 + rng() * 3.8;
        meta[idx * 4 + 3] = 1.0;

        const spread = 1.8 + trailT * 9.5;
        scatter[idx * 3 + 0] = (rng() - 0.5) * spread;
        scatter[idx * 3 + 1] = (rng() - 0.5) * spread * 0.72;
        scatter[idx * 3 + 2] = (rng() - 0.5) * spread;
      }
    }

    const geo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(positions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    const metaAttr = new THREE.BufferAttribute(meta, 4);
    metaAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);
    geo.setAttribute('aTrailMeta', metaAttr);

    const mat = this._makeMaterial(
      MANTA_TRAIL_VERT,
      MANTA_TRAIL_FRAG,
      { uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1 } },
      {
        depthWrite: false,
        transparent: true,
        blending: THREE.AdditiveBlending,
        premultipliedAlpha: true,
      }
    );

    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    points.renderOrder = 5;
    this.root.add(points);

    this.hunterTrails = { points, mat, posAttr, metaAttr, positions, meta, baseTrailT, scatter, sporesPerHunter };
  }

  // --------------------------------------------------------------------------
  // SPAWN 4: SOLITARY ABYSSAL SIPHONOPHORE VEIL-WHALES (4 vast lone 230m–295m colonies!)
  // --------------------------------------------------------------------------
  _spawnSiphonophores() {
    const rng = mulberry32(6061);
    const configs = [
      // Vast 235–292m lone ribbon leviathans drifting along deep canyon floors (~0.48x speed)
      { pos: [-72, -74, -425], length: 248, heading: 0.92, pitch: 0.08, speed: 3.2 },
      { pos: [195, 425, -280], length: 278, heading: 2.35, pitch: -0.10, speed: 3.5 },
      { pos: [-440, -285, 360], length: 292, heading: -0.85, pitch: 0.06, speed: 2.8 },
      { pos: [465, -85, -75], length: 235, heading: 3.9, pitch: -0.05, speed: 3.2 },
    ];

    for (let i = 0; i < configs.length; i++) {
      const cfg = configs[i];
      const phase = rng() * TWO_PI;
      const variant = rng();

      const mat = this._makeMaterial(
        SIPHONOPHORE_VERT,
        SIPHONOPHORE_FRAG,
        { uPhase: { value: phase }, uVariant: { value: variant } },
        { side: THREE.DoubleSide, depthWrite: true }
      );
      const mesh = new THREE.Mesh(this.geometries.siphonophore, mat);
      this.root.add(mesh);

      const dir = new THREE.Vector3(
        -Math.sin(cfg.heading) * Math.cos(cfg.pitch),
        Math.sin(cfg.pitch),
        -Math.cos(cfg.heading) * Math.cos(cfg.pitch)
      ).normalize();

      this.siphonophores.push({
        type: 'siphonophore',
        affinity: SPECIES_AFFINITY.siphonophore,
        presenceSpread: rng() * 0.14,
        altDriftSign: rng() > 0.5 ? 1 : -1,
        mesh,
        mat,
        basePos: new THREE.Vector3(cfg.pos[0], cfg.pos[1], cfg.pos[2]),
        dir,
        heading: cfg.heading,
        pitch: cfg.pitch,
        speed: cfg.speed,
        baseScale: cfg.length,
        phase,
        worldPos: new THREE.Vector3(),
        callPulse: 0,
        sonarExcite: 0,
        presence: 0,
      });
    }
  }

  // --------------------------------------------------------------------------
  // SPAWN 5: AETHERIC RADIOLARIANS (Mix of Ancient Solitary Elders + Loose Trios!)
  // Endemic to Turquoise Ice Stratosphere (3) & Crystal Diamond Rain (9)!
  // --------------------------------------------------------------------------
  _spawnRadiolarians() {
    const rng = mulberry32(9403);
    const configs = [
      // Serene glacial crystal elders & loose trios framed wide so 22° Sun-Dog halo breathes wide open!
      { pos: [-148, 16, -365], scale: 52, drift: [0.38, 0.11, -0.26], rotSpeed: 0.038 },
      { pos: [175, -24, -430], scale: 34, drift: [-0.45, 0.08, -0.32], rotSpeed: -0.050 },
      { pos: [235, 38, -510], scale: 26, drift: [-0.42, 0.09, -0.29], rotSpeed: 0.062 },
      { pos: [110, -72, -495], scale: 22, drift: [-0.38, 0.06, -0.35], rotSpeed: -0.066 },
      { pos: [-120, 415, -230], scale: 58, drift: [0.51, -0.06, 0.38], rotSpeed: 0.034 },
      { pos: [-340, -320, 260], scale: 36, drift: [0.58, 0.11, -0.45], rotSpeed: -0.044 },
      { pos: [-265, -265, 315], scale: 25, drift: [0.54, 0.10, -0.42], rotSpeed: 0.056 },
      { pos: [380, 120, 320], scale: 42, drift: [-0.58, -0.08, -0.48], rotSpeed: 0.042 },
    ];

    for (let i = 0; i < configs.length; i++) {
      const cfg = configs[i];
      const phase = rng() * TWO_PI;
      const variant = rng();

      const group = new THREE.Group();
      const shellMat = this._makeMaterial(
        RADIOLARIAN_VERT,
        RADIOLARIAN_FRAG,
        { uPhase: { value: phase }, uVariant: { value: variant } },
        { side: THREE.DoubleSide, depthWrite: true }
      );
      const coreMat = this._makeMaterial(
        RADIOLARIAN_VERT,
        RADIOLARIAN_FRAG,
        { uPhase: { value: phase + 1.5 }, uVariant: { value: variant } },
        { side: THREE.DoubleSide, depthWrite: true }
      );

      const shellMesh = new THREE.Mesh(this.geometries.radiolarianShell, shellMat);
      const coreMesh = new THREE.Mesh(this.geometries.radiolarianCore, coreMat);
      group.add(shellMesh, coreMesh);
      this.root.add(group);

      this.radiolarians.push({
        type: 'radiolarian',
        affinity: SPECIES_AFFINITY.radiolarian,
        presenceSpread: rng() * 0.14,
        altDriftSign: rng() > 0.5 ? 1 : -1,
        group,
        shellMesh,
        coreMesh,
        shellMat,
        coreMat,
        basePos: new THREE.Vector3(cfg.pos[0], cfg.pos[1], cfg.pos[2]),
        drift: new THREE.Vector3(cfg.drift[0], cfg.drift[1], cfg.drift[2]),
        worldPos: new THREE.Vector3(),
        baseScale: cfg.scale,
        phase,
        rotSpeed: cfg.rotSpeed,
        bobFreq: 0.068 + rng() * 0.042,
        bobAmp: 4.0 + rng() * 3.8,
        callPulse: 0,
        sonarExcite: 0,
        sonarHitId: -1,
        presence: 0,
      });
    }
  }

  // --------------------------------------------------------------------------
  // SPAWN 6: CYCLONE LEVIATHAN KITES (Soaring Riding Pairs & V-Trios!)
  // Enormous 95m–150m swept ember-sail airfoils gliding rapidly in Great Red Cyclone (1) & Crimson Squall (8)!
  // --------------------------------------------------------------------------
  _spawnCycloneKites() {
    const rng = mulberry32(5119);
    const formationConfigs = [
      // Monumental 120m soaring wings sweeping majestically across wide canyon cliffs (~0.46x speed)
      {
        anchor: new THREE.Vector3(85, 18, -425),
        orbitRx: 195, orbitRy: 44, orbitRz: 155, orbitSpeed: 0.078,
        drift: new THREE.Vector3(3.1, 0.38, -1.68),
        startAngle: 0.55,
        members: [
          { lag: 0.0, lat: 0, vert: 8, scale: 72, variant: 0.25 },
          { lag: 0.26, lat: 46, vert: -12, scale: 56, variant: 0.62 },
          { lag: 0.30, lat: -48, vert: 14, scale: 52, variant: 0.85 },
        ],
      },
      // High Riding Pair surfing upper shear canyons
      {
        anchor: new THREE.Vector3(-240, 360, 140),
        orbitRx: 215, orbitRy: 50, orbitRz: 185, orbitSpeed: 0.068,
        drift: new THREE.Vector3(-3.3, 0.24, 2.0),
        startAngle: 2.4,
        members: [
          { lag: 0.0, lat: 0, vert: 0, scale: 68, variant: 0.40 },
          { lag: 0.25, lat: 42, vert: -16, scale: 54, variant: 0.78 },
        ],
      },
      // Deep Abyssal V-Trio soaring through lower storm valleys
      {
        anchor: new THREE.Vector3(260, -340, 220),
        orbitRx: 230, orbitRy: 46, orbitRz: 195, orbitSpeed: 0.082,
        drift: new THREE.Vector3(2.6, -0.28, -2.4),
        startAngle: 4.3,
        members: [
          { lag: 0.0, lat: 0, vert: 0, scale: 70, variant: 0.18 },
          { lag: 0.27, lat: -44, vert: 10, scale: 55, variant: 0.55 },
          { lag: 0.31, lat: 48, vert: -14, scale: 48, variant: 0.90 },
        ],
      },
    ];

    for (let f = 0; f < formationConfigs.length; f++) {
      const cfg = formationConfigs[f];
      const form = {
        anchor: cfg.anchor.clone(),
        wrappedAnchor: cfg.anchor.clone(),
        drift: cfg.drift.clone(),
        orbitRx: cfg.orbitRx,
        orbitRy: cfg.orbitRy,
        orbitRz: cfg.orbitRz,
        orbitSpeed: cfg.orbitSpeed,
        startAngle: cfg.startAngle,
        members: [],
      };
      this.kiteFormations.push(form);

      for (let m = 0; m < cfg.members.length; m++) {
        const mc = cfg.members[m];
        const phase = rng() * TWO_PI;
        const mat = this._makeMaterial(
          CYCLONE_KITE_VERT,
          CYCLONE_KITE_FRAG,
          {
            uAlbedoMap: { value: this.textures.floaterAlbedo },
            uPhase: { value: phase },
            uVariant: { value: mc.variant },
          },
          { side: THREE.DoubleSide, depthWrite: true }
        );
        const mesh = new THREE.Mesh(this.geometries.cycloneKite, mat);
        this.root.add(mesh);

        const kite = {
          type: 'cycloneKite',
          affinity: SPECIES_AFFINITY.cycloneKite,
          presenceSpread: rng() * 0.14,
          formation: form,
          mesh,
          mat,
          baseScale: mc.scale,
          arcLag: mc.lag,
          lateralOff: mc.lat,
          vertOff: mc.vert,
          phase,
          worldPos: new THREE.Vector3(),
          callPulse: 0,
          sonarExcite: 0,
          presence: 0,
        };
        form.members.push(kite);
        this.cycloneKites.push(kite);
      }
    }
  }

  // --------------------------------------------------------------------------
  // SPAWN 7: SOLAR CROWN-ANEMONES (Solitary Floating Halo-Cities + Orbiting Satellite Polyps!)
  // Endemic to Sulfur Aurora (4), Emerald Phosphine (7), Rose-Gold (2), and sparse Citadels (0)!
  // --------------------------------------------------------------------------
  _spawnCrownAnemones() {
    const rng = mulberry32(6827);
    const elderConfigs = [
      // Serene floating halo-cities framed wide so central aurora & starry twilight sky remain panoramic!
      { pos: [148, 28, -395], scale: 82, tiltX: 0.72, tiltZ: -0.35, drift: [-0.30, 0.08, -0.18], spread: 0.34 },
      { pos: [-178, 8, -465], scale: 68, tiltX: 0.85, tiltZ: 0.42, drift: [0.33, -0.06, -0.24], spread: 0.36 },
      // Distant upper-right occasional halo visible serenely even in Ammonia Citadels (spread = 0.0)!
      { pos: [275, 92, -605], scale: 64, tiltX: 0.65, tiltZ: -0.22, drift: [-0.27, 0.07, 0.15], spread: 0.0 },
      // Soaring High Aurora Elder (straight UP view!)
      { pos: [85, 425, -185], scale: 88, tiltX: 0.25, tiltZ: 0.18, drift: [0.36, 0.05, -0.36], spread: 0.34 },
      // Deep Abyssal Halo-City
      { pos: [-335, -340, 290], scale: 84, tiltX: 0.58, tiltZ: -0.45, drift: [0.42, 0.09, -0.33], spread: 0.35 },
    ];

    for (let i = 0; i < elderConfigs.length; i++) {
      const cfg = elderConfigs[i];
      const phase = rng() * TWO_PI;
      const variant = rng();

      const mat = this._makeMaterial(
        CROWN_ANEMONE_VERT,
        CROWN_ANEMONE_FRAG,
        { uPhase: { value: phase }, uVariant: { value: variant } },
        { side: THREE.DoubleSide, depthWrite: true }
      );
      const mesh = new THREE.Mesh(this.geometries.crownAnemone, mat);
      this.root.add(mesh);

      const elder = {
        type: 'crownAnemone',
        isSatellite: false,
        affinity: SPECIES_AFFINITY.crownAnemone,
        presenceSpread: cfg.spread,
        altDriftSign: rng() > 0.5 ? 1 : -1,
        mesh,
        mat,
        basePos: new THREE.Vector3(cfg.pos[0], cfg.pos[1], cfg.pos[2]),
        drift: new THREE.Vector3(cfg.drift[0], cfg.drift[1], cfg.drift[2]),
        worldPos: new THREE.Vector3(),
        baseScale: cfg.scale,
        tiltX: cfg.tiltX,
        tiltZ: cfg.tiltZ,
        phase,
        bobFreq: 0.062 + rng() * 0.036,
        bobAmp: 4.2 + rng() * 3.2,
        callPulse: 0,
        sonarExcite: 0,
        sonarHitId: -1,
        presence: 0,
      };
      this.crownAnemones.push(elder);

      // Pair first 3 elder halo-cities with 1–2 tiny orbiting juvenile satellite polyps!
      if (i < 3) {
        const satCount = i === 2 ? 1 : 2;
        for (let s = 0; s < satCount; s++) {
          const satPhase = rng() * TWO_PI;
          const satMat = this._makeMaterial(
            CROWN_ANEMONE_VERT,
            CROWN_ANEMONE_FRAG,
            { uPhase: { value: satPhase }, uVariant: { value: rng() } },
            { side: THREE.DoubleSide, depthWrite: true }
          );
          const satMesh = new THREE.Mesh(this.geometries.crownAnemone, satMat);
          this.root.add(satMesh);

          this.crownAnemones.push({
            type: 'crownAnemone',
            isSatellite: true,
            parentElder: elder,
            orbitR: cfg.scale * (0.95 + s * 0.35),
            orbitY: (s === 0 ? 1 : -1) * cfg.scale * 0.35,
            orbitSpeed: (s === 0 ? 0.065 : -0.052),
            affinity: SPECIES_AFFINITY.crownAnemone,
            presenceSpread: cfg.spread + 0.06,
            altDriftSign: 1,
            mesh: satMesh,
            mat: satMat,
            worldPos: new THREE.Vector3(),
            baseScale: 16 + rng() * 8,
            tiltX: 0.45 + rng() * 0.5,
            tiltZ: (rng() - 0.5) * 0.8,
            phase: satPhase,
            callPulse: 0,
            sonarExcite: 0,
            sonarHitId: -1,
            presence: 0,
          });
        }
      }
    }
  }

  _evalFlockPoint(flock, a, latOff, vertOff, outVec) {
    const x = Math.cos(a) * flock.orbitRx + Math.sin(a * 0.5) * 18.0 + latOff * Math.sin(a);
    const y = Math.sin(a * 1.5) * flock.orbitRy + vertOff;
    const z = Math.sin(a) * flock.orbitRz - latOff * Math.cos(a);
    outVec.set(flock.wrappedAnchor.x + x, flock.wrappedAnchor.y + y, flock.wrappedAnchor.z + z);
    return outVec;
  }

  // Extract 11-element biome weights gracefully (supports both 10-biome & 11-biome arrays or one-hot fallback)
  _resolveBiomeWeights(biome) {
    if (biome && biome.weights && biome.weights.length >= 10) {
      return biome.weights;
    }
    const fw = this._fallbackWeights;
    fw.fill(0);
    const domId = biome?.dominant?.id ?? biome?.id ?? 0;
    fw[clamp(domId, 0, 10)] = 1.0;
    return fw;
  }

  // --------------------------------------------------------------------------
  // FRAME UPDATE
  // Returns { nearbyBioCount, nearestCreaturePos, sonarTriggeredWhale }
  // --------------------------------------------------------------------------
  update(dt, elapsed, cameraPos, biome, sonar, stormIntensity, biolumMult, activeBolts) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.0001), 0.1);
    const t = elapsed || 0;
    const camX = cameraPos ? cameraPos.x : 0;
    const camY = cameraPos ? cameraPos.y : 0;
    const camZ = cameraPos ? cameraPos.z : 0;

    const storm = clamp(stormIntensity ?? 0.35, 0, 2);
    const bioMult = clamp((biolumMult ?? 1.0) * (biome?.biolumBoost ?? 1.0), 0.1, 4.5);
    const weights = this._resolveBiomeWeights(biome);

    // 1. Sync shared HDR atmosphere, lighting, lightning, sonar & 10-biome uniforms once per frame
    const su = this.sharedUniforms;
    su.uTime.value = t;
    su.uStormIntensity.value = storm;
    su.uBiolumMult.value = bioMult;

    if (biome) {
      if (biome.sunDir) su.uSunDir.value.copy(biome.sunDir).normalize();
      if (biome.sunColor) su.uSunColor.value.copy(biome.sunColor);
      if (biome.skyZenith) su.uSkyZenith.value.copy(biome.skyZenith);
      if (biome.skyHorizon) su.uSkyHorizon.value.copy(biome.skyHorizon);
      if (biome.ambientTop) su.uAmbientTop.value.copy(biome.ambientTop);
      if (biome.ambientBottom) su.uAmbientBottom.value.copy(biome.ambientBottom);
      if (biome.fogColor) su.uFogColor.value.copy(biome.fogColor);
      if (typeof biome.hazeAmount === 'number') su.uHazeAmount.value = biome.hazeAmount;

      if (biome.accentColor) su.uAccentColor.value.copy(biome.accentColor);
      else if (biome.lightningColor) su.uAccentColor.value.copy(biome.lightningColor);
      if (biome.auroraColorA) su.uAuroraColorA.value.copy(biome.auroraColorA);
      if (biome.auroraColorB) su.uAuroraColorB.value.copy(biome.auroraColorB);
      su.uAuroraStrength.value = typeof biome.auroraStrength === 'number' ? biome.auroraStrength : 0.0;
      su.uIridescence.value = typeof biome.iridescence === 'number' ? biome.iridescence : 0.0;
      su.uDiamondRain.value = typeof biome.diamondRain === 'number' ? biome.diamondRain : 0.0;
      su.uRainDensity.value = typeof biome.rainDensity === 'number' ? biome.rainDensity : 0.0;
      su.uSpriteStorm.value = typeof biome.spriteStorm === 'number' ? biome.spriteStorm : 0.0;
      su.uWispCurl.value = typeof biome.wispCurl === 'number' ? biome.wispCurl : 0.5;
      su.uFogBankDensity.value = typeof biome.fogBankDensity === 'number' ? biome.fogBankDensity : 0.85;
    }

    const bolts = activeBolts || [];
    for (let i = 0; i < 4; i++) {
      const bolt = bolts[i];
      if (bolt && bolt.pos && bolt.intensity > 0.01) {
        su.uLightningPos.value[i].set(bolt.pos.x, bolt.pos.y, bolt.pos.z, bolt.intensity);
        if (bolt.color) su.uLightningCol.value[i].copy(bolt.color);
      } else {
        su.uLightningPos.value[i].set(0, 0, 0, 0);
      }
    }

    const sonarActive = Boolean(sonar && sonar.active && sonar.strength > 0.005);
    if (sonarActive && !this._lastSonarActive) {
      for (let i = 0; i < this.floaters.length; i++) this.floaters[i].sonarHitId = 0;
      for (let i = 0; i < this.medusas.length; i++) this.medusas[i].sonarHitId = 0;
      for (let i = 0; i < this.radiolarians.length; i++) this.radiolarians[i].sonarHitId = 0;
      for (let i = 0; i < this.crownAnemones.length; i++) this.crownAnemones[i].sonarHitId = 0;
    }
    this._lastSonarActive = sonarActive;

    const sonarOrigin = sonar && sonar.origin ? sonar.origin : this._tmpPos.set(camX, camY, camZ);
    const sonarRadius = sonar ? sonar.radius || 0 : 0;
    const sonarStrength = sonarActive ? sonar.strength : 0;
    su.uSonarOrigin.value.copy(sonarOrigin);
    su.uSonarRadius.value = sonarRadius;
    su.uSonarStrength.value = sonarStrength;

    let nearbyBioCount = 0;
    let nearestDistSq = Infinity;
    let hasNearest = false;
    let sonarTriggeredWhale = false;

    const decayCall = Math.exp(-safeDt * 0.42);
    const decaySonar = Math.exp(-safeDt * 0.36);

    const recordVisible = (pos, rx, ry, rz, countRadius = 540) => {
      const dSq = rx * rx + ry * ry + rz * rz;
      if (dSq < countRadius * countRadius) nearbyBioCount++;
      if (dSq < nearestDistSq) {
        nearestDistSq = dSq;
        this._nearestPos.copy(pos);
        hasNearest = true;
      }
    };

    // Precompute species biome affinities once per frame
    const affMedusa = evalAffinity(weights, SPECIES_AFFINITY.medusa);
    const affManta = evalAffinity(weights, SPECIES_AFFINITY.manta);
    const affJelly = evalAffinity(weights, SPECIES_AFFINITY.jelly);
    const affSiphon = evalAffinity(weights, SPECIES_AFFINITY.siphonophore);
    const affRadio = evalAffinity(weights, SPECIES_AFFINITY.radiolarian);
    const affKite = evalAffinity(weights, SPECIES_AFFINITY.cycloneKite);
    const affCrown = evalAffinity(weights, SPECIES_AFFINITY.crownAnemone);

    // 2. Update Colossal Jovian Floaters
    for (let p = 0; p < this.floaterPods.length; p++) {
      const pod = this.floaterPods[p];
      pod.anchor.addScaledVector(pod.drift, safeDt);
      pod.wrappedAnchor.set(
        camX + wrapAxis(pod.anchor.x - camX),
        camY + wrapAxis(pod.anchor.y - camY),
        camZ + wrapAxis(pod.anchor.z - camZ)
      );
    }

    for (let i = 0; i < this.floaters.length; i++) {
      const f = this.floaters[i];
      const rawAff = evalAffinity(weights, f.affinity);
      const presence = smoothstep(0.06 + f.presenceSpread, 0.42 + f.presenceSpread, rawAff);
      f.presence = presence;

      f.callPulse *= decayCall;
      f.sonarExcite *= decaySonar;

      if (presence <= 0.008) {
        f.group.visible = false;
        continue;
      }

      const bobY = Math.sin(t * f.bobFreq + f.phase) * f.bobAmp;
      const swayX = Math.cos(t * f.bobFreq * 0.6 + f.phase) * 3.5;
      const emergeDriftY = (1.0 - presence) * f.altDriftSign * 58.0;

      const rx = wrapAxis(f.pod.wrappedAnchor.x + f.localOffset.x + swayX - camX);
      const ry = wrapAxis(f.pod.wrappedAnchor.y + f.localOffset.y + bobY + emergeDriftY - camY);
      const rz = wrapAxis(f.pod.wrappedAnchor.z + f.localOffset.z - camZ);
      f.worldPos.set(camX + rx, camY + ry, camZ + rz);

      const totalFade = computeEdgeFade(rx, ry, rz) * presence;
      f.group.visible = totalFade > 0.008;
      if (!f.group.visible) continue;

      if (sonarActive) {
        const dSonar = f.worldPos.distanceTo(sonarOrigin);
        if (Math.abs(dSonar - sonarRadius) < f.baseScale * 1.1 + 52) {
          f.sonarExcite = Math.max(f.sonarExcite, Math.min(1.0, sonarStrength * 1.25));
          if (f.sonarHitId === 0 && t - this._lastSonarWhaleTime > 2.4 && f.baseScale >= 30) {
            f.sonarHitId = 1;
            f.callPulse = 1.0;
            this._lastSonarWhaleTime = t;
            sonarTriggeredWhale = true;
          }
        }
      }

      f.group.position.copy(f.worldPos);
      f.group.rotation.set(
        Math.sin(t * 0.065 + f.phase) * 0.042,
        f.yawBase + t * f.yawSpeed,
        Math.cos(t * 0.055 + f.phase) * 0.042
      );
      f.group.scale.setScalar(f.baseScale * (0.35 + 0.65 * smoothstep(0.0, 0.72, totalFade)));

      f.domeMat.uniforms.uCallPulse.value = f.callPulse;
      f.domeMat.uniforms.uSonarExcite.value = f.sonarExcite;
      f.domeMat.uniforms.uScaleFade.value = totalFade;
      f.tendrilMat.uniforms.uCallPulse.value = f.callPulse;
      f.tendrilMat.uniforms.uSonarExcite.value = f.sonarExcite;
      f.tendrilMat.uniforms.uScaleFade.value = totalFade;
      f.mistMat.uniforms.uScaleFade.value = totalFade;

      if (presence > 0.25) recordVisible(f.worldPos, rx, ry, rz);
    }

    // 3. Update Solitary Obsidian Storm Medusas
    for (let i = 0; i < this.medusas.length; i++) {
      const m = this.medusas[i];
      m.basePos.addScaledVector(m.drift, safeDt);
      const presence = smoothstep(0.06 + m.presenceSpread, 0.42 + m.presenceSpread, affMedusa);
      m.presence = presence;

      m.callPulse *= decayCall;
      m.sonarExcite *= decaySonar;

      if (presence <= 0.008) {
        m.group.visible = false;
        continue;
      }

      const bobY = Math.sin(t * m.bobFreq + m.phase) * m.bobAmp + (1.0 - presence) * m.altDriftSign * 65.0;
      const rx = wrapAxis(m.basePos.x - camX);
      const ry = wrapAxis(m.basePos.y + bobY - camY);
      const rz = wrapAxis(m.basePos.z - camZ);
      m.worldPos.set(camX + rx, camY + ry, camZ + rz);

      const totalFade = computeEdgeFade(rx, ry, rz) * presence;
      m.group.visible = totalFade > 0.008;
      if (!m.group.visible) continue;

      if (sonarActive) {
        const dSonar = m.worldPos.distanceTo(sonarOrigin);
        if (Math.abs(dSonar - sonarRadius) < m.baseScale * 1.25 + 56) {
          m.sonarExcite = Math.max(m.sonarExcite, Math.min(1.0, sonarStrength * 1.35));
          if (m.sonarHitId === 0 && t - this._lastSonarWhaleTime > 2.4) {
            m.sonarHitId = 1;
            m.callPulse = 1.0;
            this._lastSonarWhaleTime = t;
            sonarTriggeredWhale = true;
          }
        }
      }

      m.group.position.copy(m.worldPos);
      m.group.rotation.set(
        Math.sin(t * 0.045 + m.phase) * 0.048,
        m.yawBase + t * 0.0055,
        Math.cos(t * 0.040 + m.phase) * 0.048
      );
      m.group.scale.setScalar(m.baseScale * (0.35 + 0.65 * smoothstep(0.0, 0.72, totalFade)));

      m.bodyMat.uniforms.uCallPulse.value = m.callPulse;
      m.bodyMat.uniforms.uSonarExcite.value = m.sonarExcite;
      m.bodyMat.uniforms.uScaleFade.value = totalFade;
      m.arcMat.uniforms.uCallPulse.value = m.callPulse;
      m.arcMat.uniforms.uSonarExcite.value = m.sonarExcite;
      m.arcMat.uniforms.uScaleFade.value = totalFade;
      m.mistMat.uniforms.uScaleFade.value = totalFade;

      if (presence > 0.25) recordVisible(m.worldPos, rx, ry, rz);
    }

    // 4. Update Bioluminescent Sky-Mantas & Void-Jellies + Laminar Spore Wake Trails
    for (let f = 0; f < this.hunterFlocks.length; f++) {
      const flock = this.hunterFlocks[f];
      flock.anchor.addScaledVector(flock.drift, safeDt);
      flock.wrappedAnchor.set(
        camX + wrapAxis(flock.anchor.x - camX),
        camY + wrapAxis(flock.anchor.y - camY),
        camZ + wrapAxis(flock.anchor.z - camZ)
      );
    }

    const trails = this.hunterTrails;
    const tPos = trails ? trails.positions : null;
    const tMeta = trails ? trails.meta : null;
    const tBaseT = trails ? trails.baseTrailT : null;
    const tScatter = trails ? trails.scatter : null;
    const perHunter = trails ? trails.sporesPerHunter : 0;

    for (let i = 0; i < this.hunters.length; i++) {
      const h = this.hunters[i];
      const rawAff = h.isJelly ? affJelly : affManta;
      const presence = smoothstep(0.06 + h.presenceSpread, 0.42 + h.presenceSpread, rawAff);
      h.presence = presence;
      h.sonarExcite *= decaySonar;

      const angle = h.flock.startAngle + t * h.flock.orbitSpeed - h.arcLag;
      this._evalFlockPoint(h.flock, angle, h.lateralOff, h.vertOff, this._tmpPos);
      this._evalFlockPoint(h.flock, angle + 0.045, h.lateralOff, h.vertOff, this._tmpNext);

      const rx = wrapAxis(this._tmpPos.x - camX);
      const ry = wrapAxis(this._tmpPos.y - camY);
      const rz = wrapAxis(this._tmpPos.z - camZ);
      h.worldPos.set(camX + rx, camY + ry, camZ + rz);

      const totalFade = computeEdgeFade(rx, ry, rz) * presence;
      h.mesh.visible = totalFade > 0.008;

      if (h.mesh.visible) {
        if (sonarActive) {
          const dSonar = h.worldPos.distanceTo(sonarOrigin);
          if (Math.abs(dSonar - sonarRadius) < 62) {
            h.sonarExcite = Math.max(h.sonarExcite, Math.min(1.0, sonarStrength * 1.4));
          }
        }

        h.mesh.position.copy(h.worldPos);
        this._tmpLook.subVectors(this._tmpNext, this._tmpPos).normalize();
        this._tmpNext.copy(h.worldPos).sub(this._tmpLook);
        h.mesh.lookAt(this._tmpNext);
        if (!h.isJelly) h.mesh.rotateZ(Math.sin(angle * 2.0 + h.phase) * 0.24);
        else h.mesh.rotateZ(t * 0.075 + h.phase);

        h.mesh.scale.setScalar(h.baseScale * (0.28 + 0.72 * smoothstep(0.0, 0.7, totalFade)));
        h.mat.uniforms.uSonarExcite.value = h.sonarExcite;
        h.mat.uniforms.uScaleFade.value = totalFade;

        if (presence > 0.25) recordVisible(h.worldPos, rx, ry, rz);
      }

      if (trails) {
        const exciteFade = h.mesh.visible ? totalFade * (1.0 + h.sonarExcite * 1.4) : 0.0;
        for (let s = 0; s < perHunter; s++) {
          const idx = i * perHunter + s;
          if (!h.mesh.visible) {
            tMeta[idx * 4 + 3] = 0.0;
            continue;
          }
          const streamT = (tBaseT[idx] + t * 0.068) % 1.0;
          const wakeAngle = angle - streamT * 0.42;
          this._evalFlockPoint(h.flock, wakeAngle, h.lateralOff, h.vertOff, this._tmpNext);

          tPos[idx * 3 + 0] = h.worldPos.x + (this._tmpNext.x - this._tmpPos.x) + tScatter[idx * 3 + 0];
          tPos[idx * 3 + 1] = h.worldPos.y + (this._tmpNext.y - this._tmpPos.y) + tScatter[idx * 3 + 1];
          tPos[idx * 3 + 2] = h.worldPos.z + (this._tmpNext.z - this._tmpPos.z) + tScatter[idx * 3 + 2];
          tMeta[idx * 4 + 0] = streamT;
          tMeta[idx * 4 + 3] = exciteFade;
        }
      }
    }

    if (trails) {
      trails.posAttr.needsUpdate = true;
      trails.metaAttr.needsUpdate = true;
    }

    // 5. Update Solitary Abyssal Siphonophore Veil-Whales
    for (let i = 0; i < this.siphonophores.length; i++) {
      const sw = this.siphonophores[i];
      const yaw = sw.heading + Math.sin(t * 0.014 + sw.phase) * 0.26;
      const pitch = sw.pitch + Math.cos(t * 0.011 + sw.phase) * 0.07;
      sw.dir.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).normalize();
      sw.basePos.addScaledVector(sw.dir, sw.speed * safeDt);

      const presence = smoothstep(0.06 + sw.presenceSpread, 0.42 + sw.presenceSpread, affSiphon);
      sw.presence = presence;
      sw.callPulse *= decayCall;
      sw.sonarExcite *= decaySonar;

      if (presence <= 0.008) {
        sw.mesh.visible = false;
        continue;
      }

      const rx = wrapAxis(sw.basePos.x - camX);
      const ry = wrapAxis(sw.basePos.y + (1.0 - presence) * sw.altDriftSign * 70.0 - camY);
      const rz = wrapAxis(sw.basePos.z - camZ);
      sw.worldPos.set(camX + rx, camY + ry, camZ + rz);

      const totalFade = computeEdgeFade(rx, ry, rz) * presence;
      sw.mesh.visible = totalFade > 0.008;
      if (!sw.mesh.visible) continue;

      if (sonarActive) {
        const dSonar = sw.worldPos.distanceTo(sonarOrigin);
        if (Math.abs(dSonar - sonarRadius) < sw.baseScale * 0.58 + 58) {
          sw.sonarExcite = Math.max(sw.sonarExcite, Math.min(1.0, sonarStrength * 1.4));
          sw.callPulse = Math.max(sw.callPulse, 0.85);
        }
      }

      sw.mesh.position.copy(sw.worldPos);
      this._tmpNext.copy(sw.worldPos).sub(sw.dir);
      sw.mesh.lookAt(this._tmpNext);
      sw.mesh.rotateZ(Math.sin(t * 0.09 + sw.phase) * 0.14);
      sw.mesh.scale.setScalar(sw.baseScale * (0.35 + 0.65 * smoothstep(0.0, 0.72, totalFade)));

      sw.mat.uniforms.uCallPulse.value = sw.callPulse;
      sw.mat.uniforms.uSonarExcite.value = sw.sonarExcite;
      sw.mat.uniforms.uScaleFade.value = totalFade;

      if (presence > 0.25) recordVisible(sw.worldPos, rx, ry, rz, 600);
    }

    // 6. Update Aetheric Radiolarians (Counter-Rotating Crystal Gyro-Rings & Hollow Geodesic Cages!)
    for (let i = 0; i < this.radiolarians.length; i++) {
      const r = this.radiolarians[i];
      r.basePos.addScaledVector(r.drift, safeDt);
      const presence = smoothstep(0.06 + r.presenceSpread, 0.42 + r.presenceSpread, affRadio);
      r.presence = presence;
      r.callPulse *= decayCall;
      r.sonarExcite *= decaySonar;

      if (presence <= 0.008) {
        r.group.visible = false;
        continue;
      }

      const bobY = Math.sin(t * r.bobFreq + r.phase) * r.bobAmp + (1.0 - presence) * r.altDriftSign * 62.0;
      const rx = wrapAxis(r.basePos.x - camX);
      const ry = wrapAxis(r.basePos.y + bobY - camY);
      const rz = wrapAxis(r.basePos.z - camZ);
      r.worldPos.set(camX + rx, camY + ry, camZ + rz);

      const totalFade = computeEdgeFade(rx, ry, rz) * presence;
      r.group.visible = totalFade > 0.008;
      if (!r.group.visible) continue;

      if (sonarActive) {
        const dSonar = r.worldPos.distanceTo(sonarOrigin);
        if (Math.abs(dSonar - sonarRadius) < r.baseScale * 1.4 + 55) {
          r.sonarExcite = Math.max(r.sonarExcite, Math.min(1.0, sonarStrength * 1.45));
          if (r.sonarHitId === 0 && t - this._lastSonarWhaleTime > 2.4 && r.baseScale >= 40) {
            r.sonarHitId = 1;
            r.callPulse = 1.0;
            this._lastSonarWhaleTime = t;
            sonarTriggeredWhale = true;
          }
        }
      }

      r.group.position.copy(r.worldPos);
      // Serene, hypnotic glacial crystal-ring counter-rotation
      r.shellMesh.rotation.set(
        Math.sin(t * 0.045 + r.phase) * 0.16,
        t * r.rotSpeed + r.phase,
        Math.cos(t * 0.038 + r.phase) * 0.16
      );
      r.coreMesh.rotation.set(
        t * -r.rotSpeed * 1.45 + r.phase,
        t * -r.rotSpeed * 1.85,
        t * r.rotSpeed * 1.15
      );
      r.group.scale.setScalar(r.baseScale * (0.35 + 0.65 * smoothstep(0.0, 0.72, totalFade)));

      r.shellMat.uniforms.uCallPulse.value = r.callPulse;
      r.shellMat.uniforms.uSonarExcite.value = r.sonarExcite;
      r.shellMat.uniforms.uScaleFade.value = totalFade;
      r.coreMat.uniforms.uCallPulse.value = r.callPulse;
      r.coreMat.uniforms.uSonarExcite.value = r.sonarExcite;
      r.coreMat.uniforms.uScaleFade.value = totalFade;

      if (presence > 0.25) recordVisible(r.worldPos, rx, ry, rz);
    }

    // 7. Update Cyclone Leviathan Kites (Soaring Riding Pairs & V-Trios!)
    for (let f = 0; f < this.kiteFormations.length; f++) {
      const form = this.kiteFormations[f];
      form.anchor.addScaledVector(form.drift, safeDt);
      form.wrappedAnchor.set(
        camX + wrapAxis(form.anchor.x - camX),
        camY + wrapAxis(form.anchor.y - camY),
        camZ + wrapAxis(form.anchor.z - camZ)
      );
    }

    for (let i = 0; i < this.cycloneKites.length; i++) {
      const k = this.cycloneKites[i];
      const presence = smoothstep(0.06 + k.presenceSpread, 0.42 + k.presenceSpread, affKite);
      k.presence = presence;
      k.callPulse *= decayCall;
      k.sonarExcite *= decaySonar;

      if (presence <= 0.008) {
        k.mesh.visible = false;
        continue;
      }

      const angle = k.formation.startAngle + t * k.formation.orbitSpeed - k.arcLag;
      this._evalFlockPoint(k.formation, angle, k.lateralOff, k.vertOff, this._tmpPos);
      this._evalFlockPoint(k.formation, angle + 0.05, k.lateralOff, k.vertOff, this._tmpNext);

      const rx = wrapAxis(this._tmpPos.x - camX);
      const ry = wrapAxis(this._tmpPos.y + (1.0 - presence) * 55.0 - camY);
      const rz = wrapAxis(this._tmpPos.z - camZ);
      k.worldPos.set(camX + rx, camY + ry, camZ + rz);

      const totalFade = computeEdgeFade(rx, ry, rz) * presence;
      k.mesh.visible = totalFade > 0.008;
      if (!k.mesh.visible) continue;

      if (sonarActive) {
        const dSonar = k.worldPos.distanceTo(sonarOrigin);
        if (Math.abs(dSonar - sonarRadius) < k.baseScale * 1.3 + 55) {
          k.sonarExcite = Math.max(k.sonarExcite, Math.min(1.0, sonarStrength * 1.4));
        }
      }

      k.mesh.position.copy(k.worldPos);
      this._tmpLook.subVectors(this._tmpNext, this._tmpPos).normalize();
      this._tmpNext.copy(k.worldPos).sub(this._tmpLook);
      k.mesh.lookAt(this._tmpNext);
      // Stately wide aerodynamic canyon banking into sweeping glides
      k.mesh.rotateZ(Math.sin(angle * 1.5 + k.phase) * 0.30);
      k.mesh.scale.setScalar(k.baseScale * (0.35 + 0.65 * smoothstep(0.0, 0.72, totalFade)));

      k.mat.uniforms.uCallPulse.value = k.callPulse;
      k.mat.uniforms.uSonarExcite.value = k.sonarExcite;
      k.mat.uniforms.uScaleFade.value = totalFade;

      if (presence > 0.25) recordVisible(k.worldPos, rx, ry, rz, 600);
    }

    // 8. Update Solar Crown-Anemones (Solitary Floating Halo-Cities + Orbiting Satellite Polyps!)
    for (let i = 0; i < this.crownAnemones.length; i++) {
      const ca = this.crownAnemones[i];
      const presence = smoothstep(0.06 + ca.presenceSpread, 0.42 + ca.presenceSpread, affCrown);
      ca.presence = presence;
      ca.callPulse *= decayCall;
      ca.sonarExcite *= decaySonar;

      if (!ca.isSatellite) {
        ca.basePos.addScaledVector(ca.drift, safeDt);
      }

      if (presence <= 0.008) {
        ca.mesh.visible = false;
        continue;
      }

      let rx, ry, rz;
      if (!ca.isSatellite) {
        const bobY = Math.sin(t * ca.bobFreq + ca.phase) * ca.bobAmp + (1.0 - presence) * ca.altDriftSign * 60.0;
        rx = wrapAxis(ca.basePos.x - camX);
        ry = wrapAxis(ca.basePos.y + bobY - camY);
        rz = wrapAxis(ca.basePos.z - camZ);
      } else {
        const parent = ca.parentElder;
        if (!parent || !parent.mesh.visible) {
          ca.mesh.visible = false;
          continue;
        }
        const orbitA = t * ca.orbitSpeed + ca.phase;
        rx = wrapAxis(parent.worldPos.x + Math.cos(orbitA) * ca.orbitR - camX);
        ry = wrapAxis(parent.worldPos.y + ca.orbitY + Math.sin(orbitA * 1.5) * 14.0 - camY);
        rz = wrapAxis(parent.worldPos.z + Math.sin(orbitA) * ca.orbitR - camZ);
      }
      ca.worldPos.set(camX + rx, camY + ry, camZ + rz);

      const totalFade = computeEdgeFade(rx, ry, rz) * presence;
      ca.mesh.visible = totalFade > 0.008;
      if (!ca.mesh.visible) continue;

      if (sonarActive) {
        const dSonar = ca.worldPos.distanceTo(sonarOrigin);
        if (Math.abs(dSonar - sonarRadius) < ca.baseScale * 1.2 + 56) {
          ca.sonarExcite = Math.max(ca.sonarExcite, Math.min(1.0, sonarStrength * 1.45));
          if (!ca.isSatellite && ca.sonarHitId === 0 && t - this._lastSonarWhaleTime > 2.4) {
            ca.sonarHitId = 1;
            ca.callPulse = 1.0;
            this._lastSonarWhaleTime = t;
            sonarTriggeredWhale = true;
          }
        }
      }

      ca.mesh.position.copy(ca.worldPos);
      ca.mesh.rotation.set(
        ca.tiltX + Math.sin(t * 0.05 + ca.phase) * 0.09,
        t * 0.020 + ca.phase,
        ca.tiltZ + Math.cos(t * 0.045 + ca.phase) * 0.09
      );
      ca.mesh.scale.setScalar(ca.baseScale * (0.35 + 0.65 * smoothstep(0.0, 0.72, totalFade)));

      ca.mat.uniforms.uCallPulse.value = ca.callPulse;
      ca.mat.uniforms.uSonarExcite.value = ca.sonarExcite;
      ca.mat.uniforms.uScaleFade.value = totalFade;

      if (presence > 0.25) recordVisible(ca.worldPos, rx, ry, rz);
    }

    return {
      nearbyBioCount,
      nearestCreaturePos: hasNearest ? this._nearestPos : null,
      sonarTriggeredWhale,
    };
  }

  // --------------------------------------------------------------------------
  // TRIGGER WHALE CALL — Biome-aware! Calls nearest visible leviathan in active biome
  // --------------------------------------------------------------------------
  triggerWhaleCall(cameraPos) {
    const refX = cameraPos ? cameraPos.x : 0;
    const refY = cameraPos ? cameraPos.y : 0;
    const refZ = cameraPos ? cameraPos.z : 0;

    let best = null;
    let bestDistSq = Infinity;

    const consider = (list) => {
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        const obj = c.group || c.mesh;
        if (!obj || !obj.visible || (c.presence ?? 1) < 0.25) continue;
        const dx = c.worldPos.x - refX;
        const dy = c.worldPos.y - refY;
        const dz = c.worldPos.z - refZ;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          best = c;
        }
      }
    };

    consider(this.floaters);
    consider(this.medusas);
    consider(this.radiolarians);
    consider(this.crownAnemones);
    consider(this.cycloneKites);
    consider(this.siphonophores);

    if (!best) {
      return new THREE.Vector3(refX, refY, refZ - 240);
    }

    best.callPulse = 1.0;
    best.sonarExcite = Math.max(best.sonarExcite, 0.9);

    if (best.type === 'floater' && best.pod) {
      for (let i = 0; i < best.pod.members.length; i++) {
        const sibling = best.pod.members[i];
        if (sibling !== best && sibling.group.visible) {
          sibling.callPulse = Math.max(sibling.callPulse, 0.65);
        }
      }
    } else if (best.type === 'cycloneKite' && best.formation) {
      for (let i = 0; i < best.formation.members.length; i++) {
        best.formation.members[i].callPulse = Math.max(best.formation.members[i].callPulse, 0.72);
      }
    }

    return best.worldPos.clone();
  }

  // --------------------------------------------------------------------------
  // GET SHOWCASE TARGET — Biome-aware! Frames active endemic mega-fauna for Autopilot Cruise
  // --------------------------------------------------------------------------
  getShowcaseTarget(cameraPos) {
    const refX = cameraPos ? cameraPos.x : 0;
    const refY = cameraPos ? cameraPos.y : 0;
    const refZ = cameraPos ? cameraPos.z : 0;

    let bestTarget = null;
    let bestScore = -Infinity;
    const cyclePhase = this.sharedUniforms.uTime.value * 0.045;

    const scoreCandidate = (pos, idealDist, bias) => {
      const dx = pos.x - refX;
      const dy = pos.y - refY;
      const dz = pos.z - refZ;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const score = 1.0 - Math.abs(dist - idealDist) / 560 + bias;
      if (score > bestScore) {
        bestScore = score;
        bestTarget = pos;
      }
    };

    // Score only currently visible endemic mega-creatures in the active biome!
    for (let i = 0; i < this.floaters.length; i++) {
      const f = this.floaters[i];
      if (!f.group.visible || f.presence < 0.4 || f.baseScale < 36) continue;
      scoreCandidate(f.worldPos, 300, 0.20 * Math.sin(cyclePhase + i * 1.9));
    }
    for (let i = 0; i < this.medusas.length; i++) {
      const m = this.medusas[i];
      if (!m.group.visible || m.presence < 0.4) continue;
      scoreCandidate(m.worldPos, 320, 0.25 * Math.cos(cyclePhase * 0.9 + i * 1.7));
    }
    for (let i = 0; i < this.radiolarians.length; i++) {
      const r = this.radiolarians[i];
      if (!r.group.visible || r.presence < 0.4) continue;
      scoreCandidate(r.worldPos, 290, 0.24 * Math.sin(cyclePhase * 1.1 + i * 2.1));
    }
    for (let i = 0; i < this.cycloneKites.length; i++) {
      const k = this.cycloneKites[i];
      if (!k.mesh.visible || k.presence < 0.4 || k.arcLag > 0.1) continue;
      scoreCandidate(k.worldPos, 310, 0.26 * Math.cos(cyclePhase + i * 2.3));
    }
    for (let i = 0; i < this.crownAnemones.length; i++) {
      const ca = this.crownAnemones[i];
      if (!ca.mesh.visible || ca.presence < 0.4 || ca.isSatellite) continue;
      scoreCandidate(ca.worldPos, 310, 0.24 * Math.sin(cyclePhase * 0.85 + i * 1.5));
    }
    for (let i = 0; i < this.siphonophores.length; i++) {
      const sw = this.siphonophores[i];
      if (!sw.mesh.visible || sw.presence < 0.4) continue;
      scoreCandidate(sw.worldPos, 330, 0.18 * Math.cos(cyclePhase * 0.7 + i * 2.0));
    }

    if (bestTarget) {
      return this._showcasePos.copy(bestTarget).clone();
    }
    return new THREE.Vector3(refX, refY, refZ - 260);
  }
}
