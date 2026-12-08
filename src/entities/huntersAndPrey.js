import * as THREE from 'three';
import {
  PREY_SHOAL_VERT,
  PREY_SHOAL_FRAG,
  COMB_DRAGON_VERT,
  COMB_DRAGON_FRAG,
  STORM_SHRIKE_VERT,
  STORM_SHRIKE_FRAG,
  PLASMA_TRAIL_VERT,
  PLASMA_TRAIL_FRAG,
  STUN_FLASH_VERT,
  STUN_FLASH_FRAG,
} from '../shaders/hunterPreyShaders.js';

/**
 * Fast Alien Predators & Flocking Prey Ecosystem ("Jovian Depths" V3)
 * Infinite 3D toroidal streaming space (1400m across X, Y, Z — NO ceiling, NO floor):
 *
 * 1. THE HUNTED — 3 Biome-Endemic 3D Boids Aero-Shoals (32 boids each = 96 instanced alien prey):
 *    - Shoal A: Glacial/Prismatic Crystal-Darts (tri-fin crystal-arrows) — Turquoise (3), Diamond Rain (9), Ammonia (0), Rose-Gold (2)
 *    - Shoal B: Phosphine Neon-Polyp Darts (winged aero-squids) — Sulfur Aurora (4), Emerald Phosphine (7), Obsidian Supercell (6)
 *    - Shoal C: Ember-Glider Spindles (four-wing ember sails) — Great Red Cyclone (1), Amber Abyss (5), Crimson Squall (8)
 *    Real 3D Boids AI (cohesion, alignment, separation, curved 3D canyon patrol, explosive starburst evasion < 95m, sonar spiral).
 *
 * 2. THE HUNTERS — 2 Distinct Fast Alien Apex Predator Species:
 *    - Abyssal Comb-Dragons (4 solitary territorial segmented apex predators, 46–68m long, 48 m/s cruise / 125 m/s lunge!)
 *      Obsidian Supercell (6), Crimson Squall (8), Emerald Phosphine (7), Sulfur Aurora (4), Amber Abyss (5), Great Red Cyclone (1)
 *    - Razor Storm-Shrikes (6 ultra-agile twin-crescent-wing dart predators in 2 coordinated packs of 3, 55 m/s cruise / 140 m/s dive!)
 *      Great Red Cyclone (1), Turquoise Stratosphere (3), Rose-Gold Alpenglow (2), Crystal Diamond Rain (9), Ammonia Citadels (0)
 *
 * Real State Machine: PATROL -> STALK -> LUNGE_PURSUIT -> STRIKE_FLASH -> BANK_RECOVERY
 * Every biome 0..9 hosts at least 1 thriving Hunter species + 1 thriving Flocking Prey species!
 */

const WRAP_SIZE = 1400;
const HALF_WRAP = WRAP_SIZE * 0.5;
const TWO_PI = Math.PI * 2;
const BOIDS_PER_SHOAL = 32;
const SHOAL_COUNT = 3;

const STATE_PATROL = 0;
const STATE_STALK = 1;
const STATE_LUNGE = 2;
const STATE_STRIKE = 3;
const STATE_RECOVER = 4;

// 11-Biome Affinity Matrices (indexed 0..10 matching BIOMES in src/world/biomes.js):
// 0: Ammonia Citadels, 1: Great Red Cyclone, 2: Rose-Gold Alpenglow, 3: Turquoise Ice Stratosphere,
// 4: Sulfur Aurora Belt, 5: Amber Abyssal Soup, 6: Obsidian Supercell, 7: Emerald Phosphine Depths,
// 8: Crimson Plasma Squall, 9: Crystal Diamond Rain, 10: Cosmos Twilight Canyon
const BIOME_COUNT = 11;

const SHOAL_AFFINITIES = [
  // Shoal A: Glacial/Prismatic Crystal-Darts (also gleaming in starlit Biome 10 Cosmos Twilight Canyon!)
  [0.85, 0.05, 0.80, 1.00, 0.10, 0.04, 0.04, 0.06, 0.03, 1.00, 0.40],
  // Shoal B: Phosphine Neon-Polyp Darts
  [0.05, 0.05, 0.08, 0.08, 1.00, 0.10, 0.96, 1.00, 0.08, 0.14, 0.04],
  // Shoal C: Ember-Glider Spindles (primary golden showcase shoal in Biome 10 Cosmos Twilight Canyon!)
  [0.12, 1.00, 0.18, 0.03, 0.04, 1.00, 0.06, 0.05, 1.00, 0.03, 0.96],
];

const DRAGON_AFFINITY = [0.05, 0.82, 0.08, 0.04, 0.96, 0.92, 1.00, 1.00, 1.00, 0.08, 0.06];
const SHRIKE_AFFINITY = [1.00, 0.95, 1.00, 1.00, 0.08, 0.08, 0.05, 0.05, 0.10, 1.00, 1.00];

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

function computeEdgeFade(rx, ry, rz) {
  const maxAxis = Math.max(Math.abs(rx), Math.abs(ry), Math.abs(rz)) / HALF_WRAP;
  const radial = Math.sqrt(rx * rx + ry * ry + rz * rz) / (HALF_WRAP * 1.14);
  const axisFade = 1.0 - smoothstep(0.74, 0.985, maxAxis);
  const radFade = 1.0 - smoothstep(0.76, 0.99, radial);
  return axisFade * radFade;
}

function evalBiomeAffinity(weights, dominantId, affinityArr) {
  const maxLen = affinityArr.length;
  if (weights && weights.length > 0) {
    const n = Math.min(weights.length, maxLen);
    let acc = 0;
    let wSum = 0;
    for (let i = 0; i < n; i++) {
      const w = weights[i] || 0;
      acc += w * affinityArr[i];
      wSum += w;
    }
    const raw = wSum > 0.001 ? acc / wSum : affinityArr[0];
    return smoothstep(0.14, 0.44, raw);
  }
  const idx = typeof dominantId === 'number' && dominantId >= 0 && dominantId < maxLen ? dominantId : 0;
  return smoothstep(0.14, 0.44, affinityArr[idx]);
}

function safeNormalizeVec(v, fallbackX = 0, fallbackY = 0, fallbackZ = -1) {
  const lenSq = v.lengthSq();
  if (lenSq < 1e-10 || !Number.isFinite(lenSq)) {
    v.set(fallbackX, fallbackY, fallbackZ);
    return v;
  }
  return v.multiplyScalar(1.0 / Math.sqrt(lenSq));
}

// ============================================================================
// PROCEDURAL MESH BUILDER (supports 2/3/4-component custom attributes)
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

  addVertex(x, y, z, u, v, e0 = 0, e1 = 0, e2 = 0, e3 = 0) {
    this.positions.push(x, y, z);
    this.uvs.push(u, v);
    if (this.extraAttrSize === 2) {
      this.extra.push(e0, e1);
    } else if (this.extraAttrSize === 3) {
      this.extra.push(e0, e1, e2);
    } else if (this.extraAttrSize === 4) {
      this.extra.push(e0, e1, e2, e3);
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
      if (j === 0) tangent.subVectors(points[1], points[0]);
      else if (j === numPts - 1) tangent.subVectors(points[j], points[j - 1]);
      else tangent.subVectors(points[j + 1], points[j - 1]);
      safeNormalizeVec(tangent, 0, 0, 1);

      if (Math.abs(tangent.x) > 0.88) fallbackUp.set(0, 0, 1);
      else fallbackUp.set(1, 0, 0);

      uVec.crossVectors(fallbackUp, tangent);
      safeNormalizeVec(uVec, 0, 1, 0);
      vVec.crossVectors(tangent, uVec);
      safeNormalizeVec(vVec, 1, 0, 0);

      const r = radii[j];
      const vCoord = j / Math.max(1, numPts - 1);
      const ex = extraFn(vCoord, j);

      for (let i = 0; i <= radialSegs; i++) {
        const uCoord = i / radialSegs;
        const angle = uCoord * TWO_PI;
        const cs = Math.cos(angle);
        const sn = Math.sin(angle);
        this.addVertex(
          p.x + (uVec.x * cs + vVec.x * sn) * r,
          p.y + (uVec.y * cs + vVec.y * sn) * r,
          p.z + (uVec.z * cs + vVec.z * sn) * r,
          uCoord,
          vCoord,
          ex[0] || 0,
          ex[1] || 0,
          ex[2] || 0,
          ex[3] || 0
        );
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

  // Add a sculpted double-sided ribbon strip from two edge point arrays
  addStrip(edgeA, edgeB, extraAFn, extraBFn) {
    const n = edgeA.length;
    const baseV = this.vertexCount;
    for (let i = 0; i < n; i++) {
      const t = i / Math.max(1, n - 1);
      const pA = edgeA[i];
      const pB = edgeB[i];
      const eA = extraAFn(t, i);
      const eB = extraBFn(t, i);
      this.addVertex(pA.x, pA.y, pA.z, 0, t, eA[0] || 0, eA[1] || 0, eA[2] || 0, eA[3] || 0);
      this.addVertex(pB.x, pB.y, pB.z, 1, t, eB[0] || 0, eB[1] || 0, eB[2] || 0, eB[3] || 0);
    }
    for (let i = 0; i < n - 1; i++) {
      const a = baseV + i * 2;
      this.addQuad(a, a + 1, a + 2, a + 3);
    }
  }

  build(inflateRadius = 2.0) {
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
// 1. PREY GEOMETRIES — 3 DISTINCT ALIEN AERO-SHOAL MORPHOLOGIES (facing -Z)
//    aPreyData: x = axialT (0 nose -> 1 tail tip), y = finMask, z = organMask
// ============================================================================

// Shoal A: Glacial / Prismatic Crystal-Darts (Tri-finned 120° radial crystal-arrow + sail streamers)
function createCrystalDartGeometry() {
  const b = new MeshBuilder('aPreyData', 3);

  // A. Faceted tri-keeled crystalline fuselage (6 radial sides with 3 sharp prism keels)
  const radialSegs = 6;
  const profile = [
    [0.002, -0.72, 0.0, 0.0],
    [0.065, -0.52, 0.12, 0.35],
    [0.145, -0.26, 0.24, 0.95],
    [0.165, -0.02, 0.34, 0.85],
    [0.122, 0.22, 0.45, 0.30],
    [0.056, 0.44, 0.56, 0.05],
    [0.004, 0.62, 0.65, 0.0],
  ];

  const bodyBase = b.vertexCount;
  for (let j = 0; j < profile.length; j++) {
    const [baseR, z, axialT, organM] = profile[j];
    const v = j / (profile.length - 1);
    for (let i = 0; i <= radialSegs; i++) {
      const u = i / radialSegs;
      const theta = u * TWO_PI + Math.PI * 0.5;
      // Tri-radial prism cresting (sharp ridges at 90°, 210°, 330°)
      const triKeel = 1.0 + 0.34 * Math.cos((theta - Math.PI * 0.5) * 3.0);
      const r = baseR * triKeel;
      b.addVertex(r * Math.cos(theta), r * Math.sin(theta), z, u, v, axialT, 0.08, organM);
    }
  }
  const stride = radialSegs + 1;
  for (let j = 0; j < profile.length - 1; j++) {
    for (let i = 0; i < radialSegs; i++) {
      const a = bodyBase + j * stride + i;
      b.addQuad(a, a + stride, a + 1, a + stride + 1);
    }
  }

  // B. 3 Swept Translucent Delta Crystal-Fins + 3 Rippling Rear Sail-Streamers at 120° radial symmetry
  for (let k = 0; k < 3; k++) {
    const ang = Math.PI * 0.5 + (k * TWO_PI) / 3.0;
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    const px = -dy;
    const py = dx;

    // Swept delta crystal wingblade
    const finSegs = 8;
    const innerEdge = [];
    const outerEdge = [];
    for (let s = 0; s <= finSegs; s++) {
      const t = s / finSegs;
      const zIn = -0.34 + t * 0.78;
      const zOut = -0.10 + t * 0.92;
      const spanEnv = Math.sin(Math.pow(t, 0.62) * Math.PI);
      const rOut = 0.14 + spanEnv * (k === 0 ? 0.62 : 0.78);
      innerEdge.push(new THREE.Vector3(dx * 0.10, dy * 0.10, zIn));
      outerEdge.push(new THREE.Vector3(dx * rOut, dy * rOut, zOut));
    }
    b.addStrip(
      innerEdge,
      outerEdge,
      (t) => [0.18 + t * 0.42, 0.18, t < 0.4 ? 0.55 : 0.12],
      (t) => [0.28 + t * 0.48, 1.0, t > 0.72 ? 0.75 : 0.25]
    );

    // Rippling rear crystal sail-streamer trailing from z = +0.26 to +1.52
    const streamSegs = 10;
    const sEdgeA = [];
    const sEdgeB = [];
    for (let s = 0; s <= streamSegs; s++) {
      const t = s / streamSegs;
      const z = 0.28 + t * 1.24;
      const radial = 0.16 * (1.0 - t * 0.55) + Math.sin(t * 4.2 + k) * 0.04 * t;
      const halfW = 0.068 * Math.sin((1.0 - t * 0.85) * Math.PI * 0.75) + 0.008;
      sEdgeA.push(new THREE.Vector3(dx * radial - px * halfW, dy * radial - py * halfW, z));
      sEdgeB.push(new THREE.Vector3(dx * radial + px * halfW, dy * radial + py * halfW, z));
    }
    b.addStrip(
      sEdgeA,
      sEdgeB,
      (t) => [0.46 + t * 0.54, 0.75 + 0.25 * t, t > 0.78 ? 0.85 : 0.2],
      (t) => [0.46 + t * 0.54, 0.95, t > 0.78 ? 0.85 : 0.2]
    );
  }

  return b.build(2.2);
}

// Shoal B: Phosphine Neon-Polyp Darts (Winged translucent aero-squid + 5 glowing polyp streamers)
function createNeonPolypGeometry() {
  const b = new MeshBuilder('aPreyData', 3);

  // A. Fluted translucent 6-lobed aero-squid mantle bell + luminous internal alarm sac
  const radialSegs = 12;
  const profile = [
    [0.003, -0.66, 0.0, 0.25],
    [0.12, -0.52, 0.10, 0.90],
    [0.21, -0.30, 0.22, 1.00],
    [0.23, -0.05, 0.34, 0.85],
    [0.19, 0.18, 0.44, 0.45],
    [0.11, 0.30, 0.50, 0.20],
    [0.04, 0.22, 0.48, 0.50],
  ];
  const baseV = b.vertexCount;
  for (let j = 0; j < profile.length; j++) {
    const [baseR, z, axialT, organM] = profile[j];
    const v = j / (profile.length - 1);
    for (let i = 0; i <= radialSegs; i++) {
      const u = i / radialSegs;
      const theta = u * TWO_PI;
      const flute = 1.0 + 0.14 * Math.cos(theta * 6.0) * Math.sin(v * Math.PI);
      const r = baseR * flute;
      b.addVertex(r * Math.cos(theta), r * Math.sin(theta) * 0.84, z, u, v, axialT, 0.22, organM);
    }
  }
  const stride = radialSegs + 1;
  for (let j = 0; j < profile.length - 1; j++) {
    for (let i = 0; i < radialSegs; i++) {
      const a = baseV + j * stride + i;
      b.addQuad(a, a + stride, a + 1, a + stride + 1);
    }
  }

  // B. Twin wide undulating aero-squid wing membranes curving out laterally + dorsal crest
  for (let side = -1; side <= 1; side += 2) {
    const segs = 10;
    const inner = [];
    const outer = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const zIn = -0.44 + t * 0.68;
      const zOut = -0.32 + t * 0.86;
      const wingSpan = Math.sin(Math.pow(t, 0.58) * Math.PI) * 0.82;
      const archY = Math.sin(t * Math.PI) * 0.12;
      inner.push(new THREE.Vector3(side * 0.16, 0.0, zIn));
      outer.push(new THREE.Vector3(side * (0.18 + wingSpan), archY, zOut));
    }
    b.addStrip(
      inner,
      outer,
      (t) => [0.12 + t * 0.36, 0.35, 0.45 * (1.0 - t)],
      (t) => [0.18 + t * 0.42, 1.0, 0.65 * Math.sin(t * Math.PI)]
    );
  }

  // C. 5 Trailing rippling polyp ribbon streamers with glowing terminal photophores
  for (let k = 0; k < 5; k++) {
    const ang = (k / 5) * TWO_PI + 0.3;
    const r0 = k === 0 ? 0.03 : 0.13;
    const len = k === 0 ? 1.38 : 1.05 + (k % 2) * 0.24;
    const pts = [];
    const rads = [];
    const segs = 10;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const swirl = ang + Math.sin(t * 3.8 + k * 1.4) * 0.35 * t;
      const r = r0 * (1.0 - t * 0.4) + Math.sin(t * 4.5 + k) * 0.04 * t;
      pts.push(new THREE.Vector3(Math.cos(swirl) * r, Math.sin(swirl) * r, 0.16 + t * len));
      // Swell slightly right at the terminal photophore bulb!
      const bulb = t > 0.84 ? 1.85 : 1.0;
      rads.push(Math.max(0.008, 0.034 * (1.0 - t * 0.68) * bulb));
    }
    b.addTube(pts, rads, 4, (t) => [0.44 + t * 0.56, 0.72 + 0.28 * t, t > 0.80 ? 1.0 : 0.22]);
  }

  return b.build(2.2);
}

// Shoal C: Ember-Glider Spindles (Split-beak obsidian spindle + 4 swept X-crescent ember sails + twin tails)
function createEmberSpindleGeometry() {
  const b = new MeshBuilder('aPreyData', 3);

  // A. Sleek armored diamond-spindle torso
  const radialSegs = 8;
  const profile = [
    [0.003, -0.74, 0.0, 0.3],
    [0.085, -0.46, 0.14, 0.85],
    [0.155, -0.16, 0.28, 1.0],
    [0.145, 0.10, 0.40, 0.85],
    [0.088, 0.34, 0.52, 0.35],
    [0.012, 0.54, 0.62, 0.1],
  ];
  const baseV = b.vertexCount;
  for (let j = 0; j < profile.length; j++) {
    const [baseR, z, axialT, organM] = profile[j];
    const v = j / (profile.length - 1);
    for (let i = 0; i <= radialSegs; i++) {
      const u = i / radialSegs;
      const theta = u * TWO_PI;
      const flatX = 1.24;
      const flatY = 0.68;
      // Glowing lateral core slits around theta = 0, PI
      const slitOrgan = organM * (0.4 + 0.6 * Math.abs(Math.cos(theta)));
      b.addVertex(baseR * flatX * Math.cos(theta), baseR * flatY * Math.sin(theta), z, u, v, axialT, 0.12, slitOrgan);
    }
  }
  const stride = radialSegs + 1;
  for (let j = 0; j < profile.length - 1; j++) {
    for (let i = 0; i < radialSegs; i++) {
      const a = baseV + j * stride + i;
      b.addQuad(a, a + stride, a + 1, a + stride + 1);
    }
  }

  // B. Four-wing X-configuration swept crescent aero-sails (forward broad upper + rear ventral scythes)
  const wingSets = [
    { z0: -0.40, zSpan: 0.72, maxSpan: 0.94, tiltY: 0.24, sweepBack: 0.38 },
    { z0: 0.02, zSpan: 0.54, maxSpan: 0.62, tiltY: -0.26, sweepBack: 0.46 },
  ];
  for (let w = 0; w < wingSets.length; w++) {
    const ws = wingSets[w];
    for (let side = -1; side <= 1; side += 2) {
      const segs = 8;
      const inner = [];
      const outer = [];
      for (let s = 0; s <= segs; s++) {
        const t = s / segs;
        const env = Math.sin(Math.pow(t, 0.55) * Math.PI);
        const span = env * ws.maxSpan;
        inner.push(new THREE.Vector3(side * 0.12, ws.tiltY * 0.15, ws.z0 + t * ws.zSpan));
        outer.push(new THREE.Vector3(side * (0.14 + span), ws.tiltY * (0.25 + env), ws.z0 + t * ws.zSpan + ws.sweepBack * env));
      }
      b.addStrip(
        inner,
        outer,
        (t) => [0.16 + t * 0.38, 0.25, 0.65 * (1.0 - t * 0.6)],
        (t) => [0.24 + t * 0.44, 1.0, 0.35 + 0.55 * t]
      );
    }
  }

  // C. Twin bifurcated ember-veined ribbon tails trailing behind
  for (let side = -1; side <= 1; side += 2) {
    const segs = 10;
    const edgeA = [];
    const edgeB = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const z = 0.34 + t * 1.16;
      const xCenter = side * (0.07 + t * 0.24);
      const halfW = 0.064 * (1.0 - t * 0.78) + 0.008;
      edgeA.push(new THREE.Vector3(xCenter, -halfW, z));
      edgeB.push(new THREE.Vector3(xCenter, halfW, z));
    }
    b.addStrip(
      edgeA,
      edgeB,
      (t) => [0.48 + t * 0.52, 0.85, t > 0.7 ? 0.9 : 0.3],
      (t) => [0.48 + t * 0.52, 1.0, t > 0.7 ? 0.9 : 0.3]
    );
  }

  return b.build(2.2);
}

// ============================================================================
// 2. ABYSSAL COMB-DRAGON GEOMETRY (Normalized length ~1.08, scaled 46–68m!)
//    aDragonData: x=spineT, y=combMask, z=segParam, w=partType
//      partType: 0=segmented torso, 1=iridescent comb-fins, 2=tri-mandibles, 3=lures/pharynx
// ============================================================================

function createCombDragonGeometry() {
  const b = new MeshBuilder('aDragonData', 4);

  // A. Elongated 14-Segment Armored Serpentine Torso (z = -0.38 head base -> +0.48 tail tip)
  const radialSegs = 12;
  const lenSegs = 56;
  const torsoBase = b.vertexCount;

  for (let j = 0; j <= lenSegs; j++) {
    const t = j / lenSegs; // 0 anterior -> 1 posterior
    const z = -0.38 + t * 0.86;
    const spineT = clamp((z + 0.50) / 1.06, 0.0, 1.0);

    // Muscular armored anterior shoulders tapering into a whip-like serpentine tail
    const bodyTaper = Math.sin(Math.pow(clamp(t * 0.94 + 0.06, 0.0, 1.0), 0.52) * Math.PI) * 0.056 + 0.005 * (1.0 - t);
    // 14 crisp overlapping chitin carapace segments!
    const segFrac = (t * 14.0) % 1.0;
    const segFlare = 0.82 + 0.24 * Math.sin(segFrac * Math.PI) + 0.08 * segFrac;
    const baseR = bodyTaper * segFlare;

    for (let i = 0; i <= radialSegs; i++) {
      const u = i / radialSegs;
      const theta = u * TWO_PI;
      // Sculpted hexagonal-keeled cross-section (sharp armored dorsal ridge + wide armored shoulders)
      const dorsalKeel = Math.pow(Math.max(0, Math.sin(theta)), 3.0) * 0.28;
      const lateralRib = Math.abs(Math.cos(theta)) * 0.16;
      const rX = baseR * (1.16 + lateralRib);
      const rY = baseR * (0.86 + dorsalKeel);
      b.addVertex(
        rX * Math.cos(theta),
        rY * Math.sin(theta),
        z,
        u,
        t,
        spineT,
        0.0, // combMask
        segFrac,
        0.0 // partType = torso
      );
    }
  }

  const stride = radialSegs + 1;
  for (let j = 0; j < lenSegs; j++) {
    for (let i = 0; i < radialSegs; i++) {
      const a = torsoBase + j * stride + i;
      b.addQuad(a, a + stride, a + 1, a + stride + 1);
    }
  }

  // B. 4 Continuous Rippling Iridescent Ctenophore Comb-Fin Rows down BOTH Flanks!
  //    Upper-left, upper-right, lower-left, lower-right — scalloped into 26 ctenophore comb plates!
  const combRows = [
    { sideX: 1, dirY: 0.68, baseAng: 0.55, spanMult: 1.05 },
    { sideX: -1, dirY: 0.68, baseAng: Math.PI - 0.55, spanMult: 1.05 },
    { sideX: 1, dirY: -0.62, baseAng: -0.58, spanMult: 0.82 },
    { sideX: -1, dirY: -0.62, baseAng: -Math.PI + 0.58, spanMult: 0.82 },
  ];
  const combSegs = 78;
  for (let rIdx = 0; rIdx < combRows.length; rIdx++) {
    const cr = combRows[rIdx];
    const dx = Math.cos(cr.baseAng);
    const dy = Math.sin(cr.baseAng);
    const innerPts = [];
    const outerPts = [];

    for (let s = 0; s <= combSegs; s++) {
      const t = s / combSegs;
      const z = -0.34 + t * 0.80;
      const env = Math.sin(Math.pow(t, 0.58) * Math.PI);
      // 26 distinct ctenophore comb-plate scallops!
      const combPlate = 0.72 + 0.28 * Math.abs(Math.sin(t * 26.0 * Math.PI));
      const innerR = 0.044 * (0.4 + 0.6 * env);
      const finWidth = (0.095 * env * combPlate + 0.012) * cr.spanMult;
      innerPts.push(new THREE.Vector3(dx * innerR, dy * innerR, z));
      outerPts.push(new THREE.Vector3(dx * (innerR + finWidth), dy * (innerR + finWidth) + cr.dirY * 0.015 * env, z + 0.018));
    }

    b.addStrip(
      innerPts,
      outerPts,
      (t) => [clamp((-0.34 + t * 0.80 + 0.50) / 1.06, 0, 1), 0.14, t, 1.0],
      (t) => [clamp((-0.34 + t * 0.80 + 0.50) / 1.06, 0, 1), 1.0, t, 1.0]
    );
  }

  // C. Bifurcated Scythe Tail-Fin (dorsal & ventral swept glowing blades at z = +0.38 .. +0.58)
  for (let vSign = -1; vSign <= 1; vSign += 2) {
    const tSegs = 10;
    const inner = [];
    const outer = [];
    for (let s = 0; s <= tSegs; s++) {
      const t = s / tSegs;
      const z = 0.38 + t * 0.19;
      const flare = Math.sin(Math.pow(t, 0.6) * Math.PI) * 0.105 + t * 0.032;
      inner.push(new THREE.Vector3(0, vSign * 0.008 * (1.0 - t * 0.5), z));
      outer.push(new THREE.Vector3(0, vSign * flare, z + 0.045 * t));
    }
    b.addStrip(
      inner,
      outer,
      (t) => [clamp(0.84 + t * 0.16, 0, 1), 0.25, t, 1.0],
      (t) => [clamp(0.86 + t * 0.14, 0, 1), 1.0, t, 1.0]
    );
  }

  // D. Articulated Split Tri-Mandible Head Crest (1 dorsal arched horn + 2 curved lateral jaw-scythes!)
  //    partType = 2, segParam = 0 (jaw hinge) -> 1 (razor mandible tip, flares open on lunge!)
  const mandibles = [
    { ang: Math.PI * 0.5, len: 0.165, flareR: 0.068, thick: 0.022 }, // Dorsal crest horn
    { ang: -Math.PI * 0.16, len: 0.175, flareR: 0.074, thick: 0.021 }, // Right venomous jaw-scythe
    { ang: Math.PI + Math.PI * 0.16, len: 0.175, flareR: 0.074, thick: 0.021 }, // Left venomous jaw-scythe
  ];
  for (let m = 0; m < mandibles.length; m++) {
    const md = mandibles[m];
    const pts = [];
    const rads = [];
    const segs = 9;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      // Curves outward from cranial wedge then hooks menacingly inward like alien insectoid mandibles
      const r = 0.032 + Math.sin(t * Math.PI * 0.85) * md.flareR;
      const z = -0.35 - t * md.len;
      pts.push(new THREE.Vector3(Math.cos(md.ang) * r, Math.sin(md.ang) * r, z));
      rads.push(Math.max(0.003, md.thick * Math.pow(1.0 - t * 0.88, 1.15)));
    }
    b.addTube(pts, rads, 5, (t) => [clamp(0.14 * (1.0 - t), 0, 1), 0.18 * t, t, 2.0]);
  }

  // E. Blazing Internal Abyssal Pharynx Core + 4 Long Sweeping Cheek Lure Filaments (partType = 3)
  const pharynxPts = [
    new THREE.Vector3(0, 0, -0.34),
    new THREE.Vector3(0, 0, -0.39),
    new THREE.Vector3(0, 0, -0.44),
  ];
  b.addTube(pharynxPts, [0.024, 0.032, 0.006], 8, (t) => [0.10, 0.0, 0.72 + t * 0.28, 3.0]);

  const lureAngles = [0.42, Math.PI - 0.42, -0.52, -Math.PI + 0.52];
  for (let l = 0; l < lureAngles.length; l++) {
    const ang = lureAngles[l];
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    const pts = [];
    const rads = [];
    const segs = 12;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const r = 0.046 + Math.sin(t * Math.PI * 0.72) * 0.095 + t * 0.045;
      const z = -0.36 + t * 0.28;
      pts.push(new THREE.Vector3(dx * r, dy * r, z));
      // Swell into blazing abyssal lure photophore bulb at tip!
      const bulb = t > 0.82 ? 2.6 : 1.0;
      rads.push(Math.max(0.0025, 0.0065 * (1.0 - t * 0.45) * bulb));
    }
    b.addTube(pts, rads, 4, (t) => [clamp(0.12 + t * 0.22, 0, 1), 0.0, t, 3.0]);
  }

  return b.build(2.5);
}

// ============================================================================
// 3. RAZOR STORM-SHRIKE GEOMETRY (Normalized wingspan ~2.3, scaled 10–13.5m -> 23–31m wingspan!)
//    aShrikeData: x=wingSpan (0..1), y=chordT (0..1), z=partMask (0 armor, 0.5 wingblade, 1.0 optic/crest)
// ============================================================================

function createStormShrikeGeometry() {
  const b = new MeshBuilder('aShrikeData', 3);

  // A. Sleek Armored Predator Fuselage + Dorsal Fin Keel (z = -0.92 nose -> +0.76 tail base)
  const radialSegs = 10;
  const bodyProf = [
    [0.003, -0.92, 0.0, 0.0],
    [0.055, -0.72, 0.12, 0.15],
    [0.125, -0.44, 0.26, 0.05],
    [0.175, -0.14, 0.44, 0.0],
    [0.155, 0.18, 0.62, 0.0],
    [0.098, 0.48, 0.80, 0.0],
    [0.032, 0.76, 0.96, 0.0],
  ];
  const bodyBase = b.vertexCount;
  for (let j = 0; j < bodyProf.length; j++) {
    const [r, z, chordT, pMask] = bodyProf[j];
    const v = j / (bodyProf.length - 1);
    for (let i = 0; i <= radialSegs; i++) {
      const u = i / radialSegs;
      const theta = u * TWO_PI;
      const dorsalKeel = Math.pow(Math.max(0, Math.sin(theta)), 4.0) * 0.55;
      const rx = r * 1.18;
      const ry = r * (0.64 + dorsalKeel);
      // Glowing lateral optic/flank slits near anterior nose-sides
      const opticMask = j >= 1 && j <= 2 && Math.abs(Math.cos(theta)) > 0.78 ? 1.0 : pMask;
      b.addVertex(rx * Math.cos(theta), ry * Math.sin(theta), z, u, v, 0.05, chordT, opticMask);
    }
  }
  const stride = radialSegs + 1;
  for (let j = 0; j < bodyProf.length - 1; j++) {
    for (let i = 0; i < radialSegs; i++) {
      const a = bodyBase + j * stride + i;
      b.addQuad(a, a + stride, a + 1, a + stride + 1);
    }
  }

  // B. Twin Forward Split-Lance Sensor Horns flanking the beak (alien predator silhouette!)
  for (let side = -1; side <= 1; side += 2) {
    const pts = [
      new THREE.Vector3(side * 0.06, 0.02, -0.52),
      new THREE.Vector3(side * 0.14, 0.04, -0.78),
      new THREE.Vector3(side * 0.18, 0.03, -1.04),
    ];
    b.addTube(pts, [0.028, 0.020, 0.004], 5, (t) => [0.16, 0.05, t > 0.45 ? 1.0 : 0.2]);
  }

  // C. Twin-Crescent Primary Scythe Wingblades (3D contoured hollow-ground razor airfoil!)
  const uSegs = 28; // -1..+1 across wingspan
  const vSegs = 12; // 0 leading razor edge -> 1 trailing serrated edge

  const evalWing = (uNorm, vNorm, isTop) => {
    const s = Math.abs(uNorm); // 0 spine -> 1 wingtip
    const x = uNorm * 1.15;

    // Dramatic forward-hooked razor crescent sweep (sweeps forward mid-wing, then hooks sharply aft to needle tip!)
    const forwardHook = Math.sin(s * Math.PI * 0.78) * 0.36;
    const wingLead = -0.34 - forwardHook + Math.pow(s, 1.55) * 0.64;
    const wingTrail = 0.24 - Math.sin(s * Math.PI * 0.85) * 0.22 + Math.pow(s, 1.45) * 0.26;
    const z = wingLead + (wingTrail - wingLead) * vNorm;

    const chordEnv = Math.sin(vNorm * Math.PI);
    const thick = (0.055 * (1.0 - s * 0.82) + 0.007) * Math.pow(chordEnv, 0.75);
    // Gull-crescent anhedral arch
    const camber = Math.sin(s * Math.PI * 0.88) * 0.11 - s * s * 0.05;
    const y = camber + (isTop ? thick : -thick * 0.55);

    // Leading spar armored (partMask ~ 0.1), translucent glowing razor crescent blade (partMask ~ 0.52)
    const partMask = vNorm < 0.22 ? 0.12 : 0.52;
    return { x, y, z, span: s, chordT: vNorm, partMask };
  };

  for (let side = 0; side < 2; side++) {
    const isTop = side === 0;
    const wBase = b.vertexCount;
    for (let j = 0; j <= vSegs; j++) {
      const vNorm = j / vSegs;
      for (let i = 0; i <= uSegs; i++) {
        const uNorm = (i / uSegs) * 2.0 - 1.0;
        const p = evalWing(uNorm, vNorm, isTop);
        b.addVertex(p.x, p.y, p.z, Math.abs(uNorm), vNorm, p.span, p.chordT, p.partMask);
      }
    }
    const wStride = uSegs + 1;
    for (let j = 0; j < vSegs; j++) {
      for (let i = 0; i < uSegs; i++) {
        const a = wBase + j * wStride + i;
        const bIdx = a + 1;
        const c = a + wStride;
        const d = c + 1;
        if (isTop) {
          b.addTri(a, c, bIdx);
          b.addTri(bIdx, c, d);
        } else {
          b.addTri(a, bIdx, c);
          b.addTri(bIdx, d, c);
        }
      }
    }
  }

  // D. Secondary Ventral Dihedral Crescent Blades (creates alien X-profile dive predator!)
  for (let side = -1; side <= 1; side += 2) {
    const segs = 10;
    const leadEdge = [];
    const trailEdge = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const env = Math.sin(Math.pow(t, 0.55) * Math.PI);
      const x = side * (0.10 + t * 0.62);
      const y = -0.04 - t * 0.30;
      const zLead = 0.04 + t * 0.42 - env * 0.08;
      const zTrail = 0.36 + t * 0.36 - env * 0.04;
      leadEdge.push(new THREE.Vector3(x, y, zLead));
      trailEdge.push(new THREE.Vector3(x, y - 0.02, zTrail));
    }
    b.addStrip(
      leadEdge,
      trailEdge,
      (t) => [0.18 + t * 0.72, 0.15, 0.25],
      (t) => [0.22 + t * 0.76, 0.92, 0.55]
    );
  }

  // E. Twin Outward-Splayed Razor Tail-Scythes (z = +0.52 .. +1.08)
  for (let side = -1; side <= 1; side += 2) {
    const segs = 8;
    const inner = [];
    const outer = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const z = 0.52 + t * 0.56;
      const flare = 0.04 + Math.pow(t, 0.8) * 0.28;
      inner.push(new THREE.Vector3(side * flare * 0.45, 0.01, z));
      outer.push(new THREE.Vector3(side * flare, 0.05 * t, z + 0.06 * t));
    }
    b.addStrip(
      inner,
      outer,
      (t) => [0.35 + t * 0.45, 0.75 + t * 0.25, 0.25],
      (t) => [0.55 + t * 0.45, 0.95, 0.62]
    );
  }

  return b.build(2.2);
}

// ============================================================================
// 4. ORGANIC BIO-STATIC SHIMMER GEOMETRY (14 Curved Spark Filaments + Gossamer Veil)
//    Zero solid sphere, zero rigid flat rings — delicate biological neural tendrils!
//    aFlashData: x=arcT (0..1), y=across (-1..+1), z=partType (0 filament, 1 veil), w=seed
// ============================================================================

function createStunFlashGeometry() {
  const b = new MeshBuilder('aFlashData', 4);
  const rng = mulberry32(314159);

  const addCrossedFilament = (pts, baseHalfWidth, seed) => {
    const n = pts.length;
    const tangent = new THREE.Vector3();
    const n1 = new THREE.Vector3();
    const n2 = new THREE.Vector3();
    const upRef = new THREE.Vector3(0, 1, 0);

    for (let plane = 0; plane < 2; plane++) {
      const baseV = b.vertexCount;
      for (let i = 0; i < n; i++) {
        const p = pts[i];
        const t = i / Math.max(1, n - 1);
        if (i === 0) tangent.subVectors(pts[1], pts[0]);
        else if (i === n - 1) tangent.subVectors(pts[i], pts[i - 1]);
        else tangent.subVectors(pts[i + 1], pts[i - 1]);
        safeNormalizeVec(tangent, 0, 1, 0);

        if (Math.abs(tangent.y) > 0.88) upRef.set(1, 0, 0);
        else upRef.set(0, 1, 0);

        n1.crossVectors(tangent, upRef);
        safeNormalizeVec(n1, 1, 0, 0);
        n2.crossVectors(tangent, n1);
        safeNormalizeVec(n2, 0, 0, 1);
        const side = plane === 0 ? n1 : n2;

        // Whisper-thin organic filament tapering smoothly to hair-fine root & tip
        const taper = Math.sin(Math.pow(clamp(t, 0.0, 1.0), 0.72) * Math.PI);
        const w = baseHalfWidth * (0.14 + 0.86 * taper);
        b.addVertex(p.x - side.x * w, p.y - side.y * w, p.z - side.z * w, t, 0, t, -1.0, 0.0, seed);
        b.addVertex(p.x + side.x * w, p.y + side.y * w, p.z + side.z * w, t, 1, t, 1.0, 0.0, seed);
      }
      for (let i = 0; i < n - 1; i++) {
        const a = baseV + i * 2;
        b.addQuad(a, a + 1, a + 2, a + 3);
      }
    }
  };

  // A. 14 Delicate Asymmetrical Curved Organic Bio-Static Spark Filaments fanning softly in 3D
  const filamentCount = 14;
  const goldenAngle = 2.399963229728653;
  const dir = new THREE.Vector3();
  const perpA = new THREE.Vector3();
  const perpB = new THREE.Vector3();
  const tmpUp = new THREE.Vector3();

  for (let k = 0; k < filamentCount; k++) {
    // Asymmetrical golden-sphere distribution with organic angular jitter
    const yBase = 1.0 - ((k + 0.5) / filamentCount) * 2.0 + (rng() - 0.5) * 0.32;
    const yClamped = clamp(yBase, -0.94, 0.94);
    const rHoriz = Math.sqrt(Math.max(0.01, 1.0 - yClamped * yClamped));
    const azim = k * goldenAngle + (rng() - 0.5) * 0.58;
    dir.set(Math.cos(azim) * rHoriz, yClamped, Math.sin(azim) * rHoriz);
    safeNormalizeVec(dir, 1, 0, 0);

    tmpUp.set(Math.abs(dir.y) > 0.86 ? 1 : 0, Math.abs(dir.y) > 0.86 ? 0 : 1, 0);
    perpA.crossVectors(dir, tmpUp);
    safeNormalizeVec(perpA, 1, 0, 0);
    perpB.crossVectors(dir, perpA);
    safeNormalizeVec(perpB, 0, 0, 1);

    const len = 0.56 + rng() * 0.54; // Asymmetrical lengths (0.56 .. 1.10)
    const rootOff = 0.04 + rng() * 0.12;
    const curveAmpA = (rng() - 0.5) * 0.34;
    const curveAmpB = (rng() - 0.5) * 0.34;
    const twistFreq = 2.1 + rng() * 2.4;
    const phase = rng() * TWO_PI;
    const seed = rng();

    const segs = 10;
    const pts = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const dist = rootOff + t * len;
      const bendA = Math.sin(t * Math.PI * 0.88) * curveAmpA + Math.sin(t * twistFreq + phase) * 0.085 * t;
      const bendB = Math.sin(t * Math.PI * 0.78) * curveAmpB + Math.cos(t * twistFreq * 0.85 + phase) * 0.085 * t;
      pts.push(
        new THREE.Vector3(
          dir.x * dist + perpA.x * bendA + perpB.x * bendB,
          dir.y * dist + perpA.y * bendA + perpB.y * bendB,
          dir.z * dist + perpA.z * bendA + perpB.z * bendB
        )
      );
    }

    addCrossedFilament(pts, 0.011 + rng() * 0.008, seed);

    // Delicate asymmetrical side-spur branching softly off every 3rd longer tendril
    if (k % 3 === 0) {
      const forkIdx = 4;
      const forkRoot = pts[forkIdx];
      const spurPts = [];
      const spurSegs = 6;
      const sSignA = rng() > 0.5 ? 1 : -1;
      const sSignB = rng() > 0.5 ? 1 : -1;
      for (let s = 0; s <= spurSegs; s++) {
        const t = s / spurSegs;
        const reach = t * (0.28 + rng() * 0.08);
        spurPts.push(
          new THREE.Vector3(
            forkRoot.x + (dir.x * 0.65 + perpA.x * 0.55 * sSignA + perpB.x * 0.35 * sSignB) * reach,
            forkRoot.y + (dir.y * 0.65 + perpA.y * 0.55 * sSignA + perpB.y * 0.35 * sSignB) * reach,
            forkRoot.z + (dir.z * 0.65 + perpA.z * 0.55 * sSignA + perpB.z * 0.35 * sSignB) * reach
          )
        );
      }
      addCrossedFilament(spurPts, 0.008, (seed + 0.37) % 1.0);
    }
  }

  // B. 5 Faint Asymmetrical Curved Gossamer Bioluminescent Drift Veil Ribbons (partType = 1.0)
  //    Open organic undulating strips — NO closed sphere, NO circular ring silhouette!
  const veilCount = 5;
  for (let v = 0; v < veilCount; v++) {
    const yaw = (v / veilCount) * TWO_PI + (rng() - 0.5) * 0.7;
    const tilt = (rng() - 0.5) * 1.65;
    const roll = (rng() - 0.5) * 1.4;
    const euler = new THREE.Euler(tilt, yaw, roll);
    const q = new THREE.Quaternion().setFromEuler(euler);
    const radius = 0.32 + rng() * 0.34;
    const arcSpan = 1.15 + rng() * 0.75; // partial organic arc, never a full ring!
    const halfH = 0.14 + rng() * 0.10;
    const seed = rng();

    const segs = 10;
    const edgeTop = [];
    const edgeBot = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const a = (t - 0.5) * arcSpan;
      const rVar = radius * (0.85 + 0.28 * Math.sin(t * Math.PI + seed * 3.0));
      const waveY = Math.sin(t * 4.2 + seed * 6.28) * 0.08;
      const hEnv = halfH * (0.35 + 0.65 * Math.sin(t * Math.PI));

      const pTop = new THREE.Vector3(Math.cos(a) * rVar, waveY + hEnv, Math.sin(a) * rVar).applyQuaternion(q);
      const pBot = new THREE.Vector3(Math.cos(a) * rVar * 0.92, waveY - hEnv, Math.sin(a) * rVar * 0.92).applyQuaternion(q);
      edgeTop.push(pTop);
      edgeBot.push(pBot);
    }

    b.addStrip(
      edgeTop,
      edgeBot,
      (t) => [t, -1.0, 1.0, seed],
      (t) => [t, 1.0, 1.0, seed]
    );
  }

  return b.build(1.8);
}

// ============================================================================
// 5. DYNAMIC CROSSED-PLANE HDR PLASMA TRAIL RIBBON (Zero Stretch on Wrap!)
// ============================================================================

class PlasmaTrailRibbon {
  constructor(nodeCount, baseWidth, hueSeed, material) {
    this.nodeCount = nodeCount;
    this.baseWidth = baseWidth;
    this.hueSeed = hueSeed;
    this.planes = 2; // 2 orthogonal crossed ribbons -> full 3D volumetric visibility from every angle

    this.points = new Float32Array(nodeCount * 3);
    this.sideA = new Float32Array(nodeCount * 3);
    this.sideB = new Float32Array(nodeCount * 3);
    this.energies = new Float32Array(nodeCount);
    this.widths = new Float32Array(nodeCount);

    const vertsPerPlane = nodeCount * 2;
    const totalVerts = vertsPerPlane * this.planes;
    const positions = new Float32Array(totalVerts * 3);
    const trailData = new Float32Array(totalVerts * 4);
    const indices = [];

    for (let p = 0; p < this.planes; p++) {
      const baseV = p * vertsPerPlane;
      for (let i = 0; i < nodeCount; i++) {
        const t = i / (nodeCount - 1);
        const v0 = baseV + i * 2;
        const v1 = v0 + 1;
        trailData[v0 * 4 + 0] = t;
        trailData[v0 * 4 + 1] = -1.0;
        trailData[v0 * 4 + 2] = 0.0;
        trailData[v0 * 4 + 3] = hueSeed;

        trailData[v1 * 4 + 0] = t;
        trailData[v1 * 4 + 1] = 1.0;
        trailData[v1 * 4 + 2] = 0.0;
        trailData[v1 * 4 + 3] = hueSeed;
      }
      for (let i = 0; i < nodeCount - 1; i++) {
        const a = baseV + i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }

    this.geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(positions, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.dataAttr = new THREE.BufferAttribute(trailData, 4);
    this.dataAttr.setUsage(THREE.DynamicDrawUsage);

    this.geo.setAttribute('position', this.posAttr);
    this.geo.setAttribute('aTrailData', this.dataAttr);
    this.geo.setIndex(indices);

    this.mesh = new THREE.Mesh(this.geo, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.sampleAccum = 0;
    this.initialized = false;
  }

  resetAt(pos, backDir, rightVec, upVec, stepDist = 2.8, energy = 0.35, widthMult = 1.0) {
    const n = this.nodeCount;
    for (let i = 0; i < n; i++) {
      const d = i * stepDist;
      const i3 = i * 3;
      this.points[i3 + 0] = pos.x + backDir.x * d;
      this.points[i3 + 1] = pos.y + backDir.y * d;
      this.points[i3 + 2] = pos.z + backDir.z * d;

      this.sideA[i3 + 0] = rightVec.x;
      this.sideA[i3 + 1] = rightVec.y;
      this.sideA[i3 + 2] = rightVec.z;

      this.sideB[i3 + 0] = upVec.x;
      this.sideB[i3 + 1] = upVec.y;
      this.sideB[i3 + 2] = upVec.z;

      const fade = 1.0 - i / n;
      this.energies[i] = energy * fade;
      this.widths[i] = this.baseWidth * widthMult;
    }
    this.sampleAccum = 0;
    this.initialized = true;
    this.uploadGeometry();
  }

  shiftAll(dx, dy, dz) {
    if (!this.initialized) return;
    const n = this.nodeCount;
    for (let i = 0; i < n; i++) {
      const i3 = i * 3;
      this.points[i3 + 0] += dx;
      this.points[i3 + 1] += dy;
      this.points[i3 + 2] += dz;
    }
  }

  pushSample(pos, rightVec, upVec, energy, widthMult, dt, sampleInterval = 0.026) {
    if (!this.initialized) {
      this.resetAt(pos, _tmpBackDir.set(0, 0, 1), rightVec, upVec, 0.2, energy, widthMult);
      return;
    }

    // Safety guard: if head jumped unexpectedly (>220m in one frame), collapse cleanly to prevent cross-sky streak
    const jx = pos.x - this.points[0];
    const jy = pos.y - this.points[1];
    const jz = pos.z - this.points[2];
    if (jx * jx + jy * jy + jz * jz > 220 * 220) {
      this.resetAt(pos, _tmpBackDir.set(0, 0, 1), rightVec, upVec, 0.1, energy, widthMult);
      return;
    }

    this.sampleAccum += dt;
    if (this.sampleAccum >= sampleInterval) {
      this.sampleAccum = this.sampleAccum % sampleInterval;
      const n = this.nodeCount;
      for (let i = n - 1; i >= 1; i--) {
        const dst = i * 3;
        const src = (i - 1) * 3;
        this.points[dst + 0] = this.points[src + 0];
        this.points[dst + 1] = this.points[src + 1];
        this.points[dst + 2] = this.points[src + 2];

        this.sideA[dst + 0] = this.sideA[src + 0];
        this.sideA[dst + 1] = this.sideA[src + 1];
        this.sideA[dst + 2] = this.sideA[src + 2];

        this.sideB[dst + 0] = this.sideB[src + 0];
        this.sideB[dst + 1] = this.sideB[src + 1];
        this.sideB[dst + 2] = this.sideB[src + 2];

        this.energies[i] = this.energies[i - 1];
        this.widths[i] = this.widths[i - 1];
      }
    }

    // Continuously lock node 0 right onto the predator's live emitter point for buttery 60Hz smoothness!
    this.points[0] = pos.x;
    this.points[1] = pos.y;
    this.points[2] = pos.z;
    this.sideA[0] = rightVec.x;
    this.sideA[1] = rightVec.y;
    this.sideA[2] = rightVec.z;
    this.sideB[0] = upVec.x;
    this.sideB[1] = upVec.y;
    this.sideB[2] = upVec.z;
    this.energies[0] = energy;
    this.widths[0] = this.baseWidth * widthMult;

    this.uploadGeometry();
  }

  uploadGeometry() {
    const n = this.nodeCount;
    const posArr = this.posAttr.array;
    const dataArr = this.dataAttr.array;
    const vertsPerPlane = n * 2;

    for (let i = 0; i < n; i++) {
      const i3 = i * 3;
      const px = this.points[i3 + 0];
      const py = this.points[i3 + 1];
      const pz = this.points[i3 + 2];

      const t = i / (n - 1);
      const w = this.widths[i] * (0.28 + 0.72 * Math.sin((1.0 - t * 0.85) * Math.PI * 0.65) * (1.0 - t * 0.65));
      const e = this.energies[i];

      // Plane 0: expanded along sideA
      const ax = this.sideA[i3 + 0] * w;
      const ay = this.sideA[i3 + 1] * w;
      const az = this.sideA[i3 + 2] * w;
      const v0 = i * 2;
      const v1 = v0 + 1;
      posArr[v0 * 3 + 0] = px - ax;
      posArr[v0 * 3 + 1] = py - ay;
      posArr[v0 * 3 + 2] = pz - az;
      posArr[v1 * 3 + 0] = px + ax;
      posArr[v1 * 3 + 1] = py + ay;
      posArr[v1 * 3 + 2] = pz + az;
      dataArr[v0 * 4 + 2] = e;
      dataArr[v1 * 4 + 2] = e;

      // Plane 1: expanded along sideB
      const bx = this.sideB[i3 + 0] * w;
      const by = this.sideB[i3 + 1] * w;
      const bz = this.sideB[i3 + 2] * w;
      const v2 = vertsPerPlane + i * 2;
      const v3 = v2 + 1;
      posArr[v2 * 3 + 0] = px - bx;
      posArr[v2 * 3 + 1] = py - by;
      posArr[v2 * 3 + 2] = pz - bz;
      posArr[v3 * 3 + 0] = px + bx;
      posArr[v3 * 3 + 1] = py + by;
      posArr[v3 * 3 + 2] = pz + bz;
      dataArr[v2 * 4 + 2] = e;
      dataArr[v3 * 4 + 2] = e;
    }

    this.posAttr.needsUpdate = true;
    this.dataAttr.needsUpdate = true;
  }

  dispose() {
    this.geo.dispose();
  }
}

// Module-level reusable scratch vectors & matrices (zero per-frame GC allocation!)
const _tmpBackDir = new THREE.Vector3();
const _tmpCamPos = new THREE.Vector3();
const _tmpFwdArg = new THREE.Vector3();
const _tmpVecA = new THREE.Vector3();
const _tmpVecB = new THREE.Vector3();
const _tmpVecC = new THREE.Vector3();
const _tmpSep = new THREE.Vector3();
const _tmpAlign = new THREE.Vector3();
const _tmpCohesion = new THREE.Vector3();
const _tmpSteer = new THREE.Vector3();
const _tmpRight = new THREE.Vector3();
const _tmpUp = new THREE.Vector3();
const _tmpForward = new THREE.Vector3();
const _tmpTargetPos = new THREE.Vector3();
const _tmpWingTipL = new THREE.Vector3();
const _tmpWingTipR = new THREE.Vector3();
const _tmpTrailEmitter = new THREE.Vector3();
const _tmpMat4 = new THREE.Matrix4();
const _tmpLookMat = new THREE.Matrix4();
const _tmpQuat = new THREE.Quaternion();
const _tmpRollQuat = new THREE.Quaternion();
const _tmpScale = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _altUp = new THREE.Vector3(1, 0, 0);
const _zAxis = new THREE.Vector3(0, 0, 1);

// Build orientation quaternion with -Z pointing along `dir`, rolled by `bankRad` around forward axis
function setOrientedQuat(outQuat, dir, bankRad, outRight, outUp) {
  _tmpForward.copy(dir);
  safeNormalizeVec(_tmpForward, 0, 0, -1);

  const upRef = Math.abs(_tmpForward.y) > 0.92 ? _altUp : _worldUp;
  // Local -Z = _tmpForward, so +Z = -_tmpForward
  _tmpBackDir.copy(_tmpForward).negate();
  outRight.crossVectors(upRef, _tmpBackDir);
  safeNormalizeVec(outRight, 1, 0, 0);
  outUp.crossVectors(_tmpBackDir, outRight);
  safeNormalizeVec(outUp, 0, 1, 0);

  _tmpLookMat.makeBasis(outRight, outUp, _tmpBackDir);
  outQuat.setFromRotationMatrix(_tmpLookMat);

  if (Math.abs(bankRad) > 0.0005) {
    _tmpRollQuat.setFromAxisAngle(_zAxis, bankRad);
    outQuat.multiply(_tmpRollQuat);
    // Update basis vectors with applied bank roll for exact wingtip/trail placement
    outRight.set(1, 0, 0).applyQuaternion(outQuat);
    outUp.set(0, 1, 0).applyQuaternion(outQuat);
  }
}

// ============================================================================
// MAIN HUNTERS & PREY ECOSYSTEM CONTROLLER
// ============================================================================

export class HuntersAndPreySystem {
  constructor(scene, textureLoader = null) {
    this.scene = scene;
    this.loader = textureLoader || new THREE.TextureLoader();
    this._ownedTextures = [];
    this._disposed = false;
    this.root = new THREE.Group();
    this.root.name = 'HuntersAndPreyEcosystem';
    this.scene.add(this.root);

    // Safe 1x1 mean-matched neutral fallback DataTextures while async Scenario PBR micro-textures load
    const chitinAlbFallback = this._makeFallbackTexture(57, 56, 52, true);
    const chitinNormFallback = this._makeFallbackTexture(128, 128, 255, false);
    const chitinRoughFallback = this._makeFallbackTexture(138, 138, 138, false);
    const crystalAlbFallback = this._makeFallbackTexture(211, 212, 207, true);
    const crystalNormFallback = this._makeFallbackTexture(128, 128, 255, false);
    const crystalRoughFallback = this._makeFallbackTexture(69, 69, 69, false);

    // Shared global HDR atmospheric / lighting / sonar / lightning / PBR micro-texture uniforms
    this.sharedUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.36, 0.42, -0.83).normalize() },
      uSunColor: { value: new THREE.Color(0xffe4ad).multiplyScalar(3.6) },
      uSkyZenith: { value: new THREE.Color(0x1152a6).multiplyScalar(1.36) },
      uSkyHorizon: { value: new THREE.Color(0xe3bd88).multiplyScalar(0.96) },
      uAmbientTop: { value: new THREE.Color(0x64aaf0).multiplyScalar(0.96) },
      uAmbientBottom: { value: new THREE.Color(0x6c3a1d).multiplyScalar(0.68) },
      uFogColor: { value: new THREE.Color(0x8d6c4d).multiplyScalar(0.70) },
      uHazeAmount: { value: 0.22 },
      uFogBankDensity: { value: 1.0 },
      uStormIntensity: { value: 0.35 },
      uBiolumMult: { value: 1.0 },
      uAccentColor: { value: new THREE.Color(0xffd28c) },
      uAuroraColorA: { value: new THREE.Color(0x28e8c8) },
      uAuroraColorB: { value: new THREE.Color(0x7c5cff) },
      uAuroraStrength: { value: 0.0 },
      uIridescence: { value: 0.24 },
      uDiamondRain: { value: 0.0 },
      uRainDensity: { value: 0.04 },
      uSpriteStorm: { value: 0.05 },
      uWispCurl: { value: 0.92 },
      uChitinAlbedo: { value: chitinAlbFallback },
      uChitinNormal: { value: chitinNormFallback },
      uChitinRoughness: { value: chitinRoughFallback },
      uCrystalAlbedo: { value: crystalAlbFallback },
      uCrystalNormal: { value: crystalNormFallback },
      uCrystalRoughness: { value: crystalRoughFallback },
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
          new THREE.Color(0x9ce0ff),
          new THREE.Color(0x9ce0ff),
          new THREE.Color(0x9ce0ff),
          new THREE.Color(0x9ce0ff),
        ],
      },
      uSonarOrigin: { value: new THREE.Vector3() },
      uSonarRadius: { value: 0 },
      uSonarStrength: { value: 0 },
    };

    // Asynchronously load seamless 1024^2 Scenario PBR micro-textures (chitin & crystal)
    this._loadMicroTexture('/assets/textures/chitin-albedo.png', this.sharedUniforms.uChitinAlbedo, true);
    this._loadMicroTexture('/assets/textures/chitin-normal.png', this.sharedUniforms.uChitinNormal, false);
    this._loadMicroTexture('/assets/textures/chitin-roughness.png', this.sharedUniforms.uChitinRoughness, false);
    this._loadMicroTexture('/assets/textures/crystal-albedo.png', this.sharedUniforms.uCrystalAlbedo, true);
    this._loadMicroTexture('/assets/textures/crystal-normal.png', this.sharedUniforms.uCrystalNormal, false);
    this._loadMicroTexture('/assets/textures/crystal-roughness.png', this.sharedUniforms.uCrystalRoughness, false);

    // Sculpted procedural alien geometries (built once, zero texture fetch latency)
    this.geometries = {
      preyShoals: [
        createCrystalDartGeometry(),
        createNeonPolypGeometry(),
        createEmberSpindleGeometry(),
      ],
      combDragon: createCombDragonGeometry(),
      stormShrike: createStormShrikeGeometry(),
      stunFlash: createStunFlashGeometry(),
    };

    // Biome presence tracking & snap detection (11 biomes: 0..10)
    this._initialized = false;
    this._lastWeights = new Float32Array(BIOME_COUNT);
    this._lastCameraPos = new THREE.Vector3(0, 0, 0);
    this._camForward = new THREE.Vector3(0, 0, -1);
    this._stageTimer = 0;

    this.shoals = [];
    this.combDragons = [];
    this.shrikePacks = [];
    this.stormShrikes = [];
    this.stunFlashes = [];

    this._spawnPreyShoals();
    this._spawnCombDragons();
    this._spawnStormShrikes();
    this._spawnStunFlashPool();
  }

  _makeFallbackTexture(r, g, b, isSRGB) {
    const data = new Uint8Array([r, g, b, 255]);
    const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    this._ownedTextures.push(tex);
    return tex;
  }

  _loadMicroTexture(path, uniformObj, isSRGB) {
    if (typeof Image === 'undefined' || !this.loader || typeof this.loader.load !== 'function') {
      return;
    }
    try {
      this.loader.load(
        path,
        (tex) => {
          if (this._disposed) {
            tex.dispose();
            return;
          }
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
          tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          tex.generateMipmaps = true;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.anisotropy = 4;
          tex.needsUpdate = true;
          this._ownedTextures.push(tex);
          uniformObj.value = tex;
        },
        undefined,
        () => {
          // Keep neutral 1x1 fallback silently if texture load fails
        }
      );
    } catch {
      // Keep neutral 1x1 fallback safely in non-DOM environments
    }
  }

  _makeMaterial(vertexShader, fragmentShader, extraUniforms = {}, opts = {}) {
    return new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader,
      fragmentShader,
      uniforms: {
        ...this.sharedUniforms,
        uPhase: { value: extraUniforms.uPhase ?? 0 },
        uVariant: { value: extraUniforms.uVariant ?? 0.5 },
        uSonarExcite: { value: 0 },
        uScaleFade: { value: 1 },
        uBiomePresence: { value: 1 },
        ...extraUniforms,
      },
      side: opts.side ?? THREE.DoubleSide,
      depthWrite: opts.depthWrite ?? true,
      depthTest: opts.depthTest ?? true,
      transparent: opts.transparent ?? false,
      blending: opts.blending ?? THREE.NormalBlending,
      premultipliedAlpha: opts.premultipliedAlpha ?? false,
    });
  }

  // --------------------------------------------------------------------------
  // SPAWN 1: 3 BIOME-ENDEMIC 3D BOIDS AERO-SHOALS (96 TOTAL INSTANCED PREY)
  // --------------------------------------------------------------------------
  _spawnPreyShoals() {
    const rng = mulberry32(48151);

    // Framed majestically in the mid-canyon chasm (220m–440m) so colossal cloud vistas breathe wide open!
    const shoalConfigs = [
      {
        name: 'Crystal-Darts',
        type: 0,
        affinity: SHOAL_AFFINITIES[0],
        startCenter: new THREE.Vector3(116, -18, -326),
        patrolRx: 155,
        patrolRy: 52,
        patrolRz: 130,
        patrolSpeed: 0.082,
        scaleMin: 3.8,
        scaleMax: 5.8,
        cruiseSpeed: 18,
      },
      {
        name: 'Phosphine-Neon-Polyps',
        type: 1,
        affinity: SHOAL_AFFINITIES[1],
        startCenter: new THREE.Vector3(-94, 16, -334),
        patrolRx: 145,
        patrolRy: 56,
        patrolRz: 135,
        patrolSpeed: 0.074,
        scaleMin: 4.1,
        scaleMax: 6.2,
        cruiseSpeed: 17,
      },
      {
        name: 'Ember-Glider-Spindles',
        type: 2,
        affinity: SHOAL_AFFINITIES[2],
        startCenter: new THREE.Vector3(88, -26, -342),
        patrolRx: 160,
        patrolRy: 54,
        patrolRz: 140,
        patrolSpeed: 0.088,
        scaleMin: 4.0,
        scaleMax: 6.1,
        cruiseSpeed: 20,
      },
    ];

    for (let s = 0; s < SHOAL_COUNT; s++) {
      const cfg = shoalConfigs[s];
      const baseGeo = this.geometries.preyShoals[s];

      // Per-instance metadata: x=phase, y=alarm(0..1.5), z=speedNorm(0..1), w=variant(0..1)
      const instMetaArray = new Float32Array(BOIDS_PER_SHOAL * 4);
      const instMetaAttr = new THREE.InstancedBufferAttribute(instMetaArray, 4);
      instMetaAttr.setUsage(THREE.DynamicDrawUsage);
      baseGeo.setAttribute('aInstMeta', instMetaAttr);

      const mat = this._makeMaterial(
        PREY_SHOAL_VERT,
        PREY_SHOAL_FRAG,
        {
          uShoalType: { value: cfg.type },
          uPhase: { value: rng() * TWO_PI },
          uVariant: { value: rng() },
        },
        { side: THREE.DoubleSide, depthWrite: true, transparent: false }
      );

      const instMesh = new THREE.InstancedMesh(baseGeo, mat, BOIDS_PER_SHOAL);
      instMesh.frustumCulled = false;
      instMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.root.add(instMesh);

      const boids = [];
      for (let i = 0; i < BOIDS_PER_SHOAL; i++) {
        // Organic ellipsoid school distribution (~26m radius)
        const theta = rng() * TWO_PI;
        const cosPhi = rng() * 2 - 1;
        const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
        const rad = 6 + Math.pow(rng(), 0.65) * 26;

        const px = cfg.startCenter.x + sinPhi * Math.cos(theta) * rad;
        const py = cfg.startCenter.y + cosPhi * rad * 0.65;
        const pz = cfg.startCenter.z + sinPhi * Math.sin(theta) * rad;

        const vx = -10.5 + (rng() - 0.5) * 8;
        const vy = (rng() - 0.5) * 4.5;
        const vz = -7 + (rng() - 0.5) * 8;

        const phase = rng() * TWO_PI;
        const variant = rng();
        instMetaArray[i * 4 + 0] = phase;
        instMetaArray[i * 4 + 1] = 0.0;
        instMetaArray[i * 4 + 2] = 0.35;
        instMetaArray[i * 4 + 3] = variant;

        boids.push({
          pos: new THREE.Vector3(px, py, pz),
          vel: new THREE.Vector3(vx, vy, vz),
          acc: new THREE.Vector3(),
          bank: 0,
          baseScale: cfg.scaleMin + rng() * (cfg.scaleMax - cfg.scaleMin),
          phase,
          variant,
          alarm: 0,
          starburstTimer: 0,
          speedNorm: 0.35,
        });
      }

      this.shoals.push({
        id: s,
        name: cfg.name,
        type: cfg.type,
        affinity: cfg.affinity,
        presence: s === 0 ? 1.0 : 0.0,
        instMesh,
        mat,
        instMetaAttr,
        instMetaArray,
        boids,
        anchor: cfg.startCenter.clone(),
        center: cfg.startCenter.clone(),
        avgVel: new THREE.Vector3(-10, 0, -6),
        patrolTarget: cfg.startCenter.clone(),
        patrolPhase: rng() * TWO_PI,
        patrolRx: cfg.patrolRx,
        patrolRy: cfg.patrolRy,
        patrolRz: cfg.patrolRz,
        patrolSpeed: cfg.patrolSpeed,
        cruiseSpeed: cfg.cruiseSpeed,
        sonarSpiral: 0,
        sonarExcite: 0,
        visibleCount: 0,
      });
    }
  }

  // --------------------------------------------------------------------------
  // SPAWN 2: 4 SOLITARY ABYSSAL COMB-DRAGONS (46–68m long, 48 m/s -> 125 m/s!)
  // Widely separated territorial solo apex hunters across the 1400m torus!
  // --------------------------------------------------------------------------
  _spawnCombDragons() {
    const rng = mulberry32(90210);

    // Spaced >440m apart so every Comb-Dragon patrols its own solitary territory (hero framed in mid-canyon chasm!)
    const configs = [
      { pos: [-215, 36, -365], dir: [0.85, -0.14, 0.45], length: 58, variant: 0.15, startState: STATE_STALK },
      { pos: [380, -185, 190], dir: [-0.72, 0.20, -0.66], length: 68, variant: 0.48, startState: STATE_PATROL },
      { pos: [-410, 290, 260], dir: [0.65, -0.22, -0.72], length: 51, variant: 0.76, startState: STATE_PATROL },
      { pos: [290, 340, -340], dir: [-0.62, -0.28, 0.73], length: 47, variant: 0.92, startState: STATE_PATROL },
    ];

    for (let i = 0; i < configs.length; i++) {
      const cfg = configs[i];
      const phase = rng() * TWO_PI;

      const bodyMat = this._makeMaterial(
        COMB_DRAGON_VERT,
        COMB_DRAGON_FRAG,
        {
          uPhase: { value: phase },
          uVariant: { value: cfg.variant },
          uSpeedNorm: { value: 0.25 },
          uLungeFactor: { value: 0.0 },
          uStrikeFlash: { value: 0.0 },
          uTurnCurve: { value: 0.0 },
          uPitchCurve: { value: 0.0 },
        },
        { side: THREE.DoubleSide, depthWrite: true, transparent: false }
      );

      const mesh = new THREE.Mesh(this.geometries.combDragon, bodyMat);
      mesh.frustumCulled = false;
      this.root.add(mesh);

      const trailMat = this._makeMaterial(
        PLASMA_TRAIL_VERT,
        PLASMA_TRAIL_FRAG,
        {
          uTrailStyle: { value: 0.0 }, // Comb-Dragon plasma slipstream
          uPhase: { value: phase },
          uVariant: { value: cfg.variant },
        },
        {
          side: THREE.DoubleSide,
          depthWrite: false,
          transparent: true,
          blending: THREE.AdditiveBlending,
          premultipliedAlpha: true,
        }
      );

      const trail = new PlasmaTrailRibbon(34, cfg.length * 0.062, cfg.variant, trailMat);
      this.root.add(trail.mesh);

      const dir = new THREE.Vector3(cfg.dir[0], cfg.dir[1], cfg.dir[2]).normalize();
      const cruiseSpeed = 24 + rng() * 5;
      const lungeSpeed = 58 + rng() * 11; // weighty, purposeful 60m titan lunge (~58-69 m/s)

      this.combDragons.push({
        id: i,
        species: 'comb-dragon',
        mesh,
        bodyMat,
        trailMat,
        trail,
        pos: new THREE.Vector3(cfg.pos[0], cfg.pos[1], cfg.pos[2]),
        vel: dir.clone().multiplyScalar(cruiseSpeed),
        dir,
        right: new THREE.Vector3(1, 0, 0),
        up: new THREE.Vector3(0, 1, 0),
        baseScale: cfg.length,
        cruiseSpeed,
        lungeSpeed,
        phase,
        variant: cfg.variant,
        presence: 0.0,
        state: cfg.startState,
        stateTimer: 0,
        cooldown: i === 0 ? 0.5 : 2.5 + rng() * 4.0,
        targetShoalIdx: -1,
        bankAngle: 0,
        turnCurve: 0,
        pitchCurve: 0,
        lungeFactor: 0,
        strikeFlash: 0,
        sonarExcite: 0,
        patrolCenter: new THREE.Vector3(cfg.pos[0], cfg.pos[1], cfg.pos[2]),
        patrolPhase: rng() * TWO_PI,
        edgeFade: 1.0,
      });
    }
  }

  // --------------------------------------------------------------------------
  // SPAWN 3: 6 RAZOR STORM-SHRIKES IN 2 COORDINATED PACKS OF 3 (55 -> 140 m/s!)
  // Pack 0 opens banking into an active stalk right across the forward canyon!
  // --------------------------------------------------------------------------
  _spawnStormShrikes() {
    const rng = mulberry32(77313);

    const packConfigs = [
      {
        id: 0,
        startPos: new THREE.Vector3(245, 54, -346),
        startDir: new THREE.Vector3(-0.88, -0.22, 0.38).normalize(),
        startState: STATE_STALK,
      },
      {
        id: 1,
        startPos: new THREE.Vector3(-340, -165, 290),
        startDir: new THREE.Vector3(0.75, 0.25, -0.60).normalize(),
        startState: STATE_PATROL,
      },
    ];

    // Pack V-echelon formation slots: leader + port wingman + starboard wingman
    const formationSlots = [
      { lat: 0, vert: 0, lag: 0, diveDelay: 0.0 },
      { lat: -26, vert: 10, lag: 24, diveDelay: 0.36 },
      { lat: 26, vert: -9, lag: 28, diveDelay: 0.64 },
    ];

    for (let p = 0; p < packConfigs.length; p++) {
      const pc = packConfigs[p];
      const pack = {
        id: p,
        state: pc.startState,
        stateTimer: 0,
        cooldown: p === 0 ? 0.4 : 3.0,
        targetShoalIdx: -1,
        patrolPhase: rng() * TWO_PI,
        members: [],
      };
      this.shrikePacks.push(pack);

      for (let m = 0; m < 3; m++) {
        const slot = formationSlots[m];
        const phase = rng() * TWO_PI;
        const variant = (p * 3 + m) / 6 + rng() * 0.12;
        const baseScale = m === 0 ? 11.8 : 9.6 + rng() * 1.4; // ~22–27m razor wingspan!

        const bodyMat = this._makeMaterial(
          STORM_SHRIKE_VERT,
          STORM_SHRIKE_FRAG,
          {
            uPhase: { value: phase },
            uVariant: { value: variant },
            uSpeedNorm: { value: 0.35 },
            uLungeFactor: { value: 0.0 },
            uStrikeFlash: { value: 0.0 },
            uBankAngle: { value: 0.0 },
          },
          { side: THREE.DoubleSide, depthWrite: true, transparent: false }
        );

        const mesh = new THREE.Mesh(this.geometries.stormShrike, bodyMat);
        mesh.frustumCulled = false;
        this.root.add(mesh);

        const trailMat = this._makeMaterial(
          PLASMA_TRAIL_VERT,
          PLASMA_TRAIL_FRAG,
          {
            uTrailStyle: { value: 1.0 }, // Razor wingtip ionized vapor ribbon
            uPhase: { value: phase },
            uVariant: { value: variant },
          },
          {
            side: THREE.DoubleSide,
            depthWrite: false,
            transparent: true,
            blending: THREE.AdditiveBlending,
            premultipliedAlpha: true,
          }
        );

        // Twin ionized wingtip ribbons (left + right!)
        const trailL = new PlasmaTrailRibbon(26, baseScale * 0.095, variant, trailMat);
        const trailR = new PlasmaTrailRibbon(26, baseScale * 0.095, variant + 0.17, trailMat);
        this.root.add(trailL.mesh);
        this.root.add(trailR.mesh);

        const initPos = pc.startPos
          .clone()
          .add(new THREE.Vector3(slot.lat, slot.vert, -slot.lag * 0.5));
        const cruiseSpeed = 33 + rng() * 5;
        const diveSpeed = 78 + rng() * 10; // sleek falcon-stoop pack dive (~78-88 m/s)

        const shrike = {
          id: p * 3 + m,
          species: 'storm-shrike',
          pack,
          slotIndex: m,
          slot,
          mesh,
          bodyMat,
          trailMat,
          trailL,
          trailR,
          pos: initPos,
          vel: pc.startDir.clone().multiplyScalar(cruiseSpeed),
          dir: pc.startDir.clone(),
          right: new THREE.Vector3(1, 0, 0),
          up: new THREE.Vector3(0, 1, 0),
          baseScale,
          cruiseSpeed,
          diveSpeed,
          phase,
          variant,
          presence: 1.0,
          bankAngle: 0,
          lungeFactor: 0,
          strikeFlash: 0,
          sonarExcite: 0,
          edgeFade: 1.0,
        };

        pack.members.push(shrike);
        this.stormShrikes.push(shrike);
      }
    }
  }

  // --------------------------------------------------------------------------
  // SPAWN 4: POOL OF 4 SUBTLE BIOLOGICAL BIO-STATIC SHIMMERS (Additive HDR a=0.0)
  // --------------------------------------------------------------------------
  _spawnStunFlashPool() {
    for (let i = 0; i < 4; i++) {
      const mat = this._makeMaterial(
        STUN_FLASH_VERT,
        STUN_FLASH_FRAG,
        {
          uLife: { value: 1.0 },
          uIntensity: { value: 0.0 },
          uFlashColor: { value: new THREE.Color(0x5cc8f2) },
        },
        {
          side: THREE.DoubleSide,
          depthWrite: false,
          transparent: true,
          blending: THREE.AdditiveBlending,
          premultipliedAlpha: true,
        }
      );
      const mesh = new THREE.Mesh(this.geometries.stunFlash, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 8;
      this.root.add(mesh);

      this.stunFlashes.push({
        mesh,
        mat,
        pos: new THREE.Vector3(),
        driftVel: new THREE.Vector3(),
        life: 1.0,
        duration: 0.58,
        maxRadius: 20,
        intensity: 0.0,
      });
    }
  }

  _spawnStunFlash(worldPos, intensity, biome, shoalType = 0, wakeVel = null) {
    // Pick inactive or oldest slot
    let slot = this.stunFlashes[0];
    for (let i = 0; i < this.stunFlashes.length; i++) {
      if (this.stunFlashes[i].life >= 1.0) {
        slot = this.stunFlashes[i];
        break;
      }
      if (this.stunFlashes[i].life > slot.life) {
        slot = this.stunFlashes[i];
      }
    }
    slot.pos.copy(worldPos);
    if (wakeVel) {
      slot.driftVel.copy(wakeVel).multiplyScalar(0.14);
    } else {
      slot.driftVel.set(0, 3.0, 0);
    }
    slot.life = 0.0;
    slot.duration = 0.58;
    // Refined compact biological spark puff (16m..24m final radius, subtle 0.38..0.68 intensity)
    const normInt = clamp((intensity - 0.8) / 0.8, 0.0, 1.0);
    slot.maxRadius = 16.0 + normInt * 8.0;
    slot.intensity = clamp(0.38 + normInt * 0.30, 0.38, 0.68);

    // Rich prey-species bioluminescence gently harmonized with active biome accent
    const preyHex = shoalType === 1 ? 0x2de8b8 : shoalType === 2 ? 0xeb8446 : 0x5cc8f2;
    _tmpFlashTint.set(preyHex);
    if (biome?.accentColor) {
      slot.mat.uniforms.uFlashColor.value.copy(_tmpFlashTint).lerp(biome.accentColor, 0.38);
    } else {
      slot.mat.uniforms.uFlashColor.value.copy(_tmpFlashTint);
    }

    slot.mesh.position.copy(worldPos);
    slot.mesh.rotation.set(Math.random() * TWO_PI, Math.random() * TWO_PI, Math.random() * TWO_PI);
    slot.mesh.scale.setScalar(3.5);
    slot.mesh.visible = true;
  }

  // Trigger an explosive starburst outward velocity burst on a prey shoal when struck!
  _triggerShoalStarburst(shoal, impactPos, impulseStrength = 74) {
    const boids = shoal.boids;
    for (let i = 0; i < boids.length; i++) {
      const b = boids[i];
      _tmpVecA.subVectors(b.pos, impactPos);
      const dist = _tmpVecA.length();
      if (dist > 125) continue;

      if (dist < 0.1) {
        _tmpVecA.set(Math.cos(b.phase), Math.sin(b.phase * 1.7) * 0.6, Math.sin(b.phase));
      }
      safeNormalizeVec(_tmpVecA, 1, 0, 0);

      // Blend radial burst + swirling tangential scatter so the cloud blossoms organically in 3D!
      _tmpVecB.crossVectors(_tmpVecA, _worldUp);
      if (_tmpVecB.lengthSq() < 0.01) _tmpVecB.set(0, 0, 1);
      safeNormalizeVec(_tmpVecB, 0, 0, 1);

      const falloff = 1.0 - smoothstep(14, 120, dist);
      const kick = impulseStrength * (0.45 + 0.65 * falloff);
      b.vel.addScaledVector(_tmpVecA, kick * 0.78);
      b.vel.addScaledVector(_tmpVecB, kick * 0.46 * (i % 2 === 0 ? 1 : -1));
      const postSpd = b.vel.length();
      if (postSpd > 56) b.vel.multiplyScalar(56 / postSpd);
      b.alarm = Math.max(b.alarm, 1.38 * (0.55 + 0.45 * falloff));
      b.starburstTimer = Math.max(b.starburstTimer, 2.35 + (i % 5) * 0.22);
    }
  }

  // Shift every entity cleanly when FlightController performs a 4096m floating-origin rebase
  _shiftAllWorldCoords(dx, dy, dz) {
    for (let s = 0; s < this.shoals.length; s++) {
      const sh = this.shoals[s];
      sh.anchor.x += dx;
      sh.anchor.y += dy;
      sh.anchor.z += dz;
      sh.center.x += dx;
      sh.center.y += dy;
      sh.center.z += dz;
      sh.patrolTarget.x += dx;
      sh.patrolTarget.y += dy;
      sh.patrolTarget.z += dz;
      for (let i = 0; i < sh.boids.length; i++) {
        sh.boids[i].pos.x += dx;
        sh.boids[i].pos.y += dy;
        sh.boids[i].pos.z += dz;
      }
    }
    for (let i = 0; i < this.combDragons.length; i++) {
      const d = this.combDragons[i];
      d.pos.x += dx;
      d.pos.y += dy;
      d.pos.z += dz;
      d.patrolCenter.x += dx;
      d.patrolCenter.y += dy;
      d.patrolCenter.z += dz;
      d.trail.shiftAll(dx, dy, dz);
    }
    for (let i = 0; i < this.stormShrikes.length; i++) {
      const sr = this.stormShrikes[i];
      sr.pos.x += dx;
      sr.pos.y += dy;
      sr.pos.z += dz;
      sr.trailL.shiftAll(dx, dy, dz);
      sr.trailR.shiftAll(dx, dy, dz);
    }
    for (let i = 0; i < this.stunFlashes.length; i++) {
      const sf = this.stunFlashes[i];
      sf.pos.x += dx;
      sf.pos.y += dy;
      sf.pos.z += dz;
      sf.mesh.position.copy(sf.pos);
    }
  }

  // Wrap a shoal + all 32 of its boids atomically into [-HALF_WRAP, +HALF_WRAP] around cameraPos
  _wrapShoalAroundCamera(shoal, camX, camY, camZ) {
    const rx = wrapAxis(shoal.center.x - camX);
    const ry = wrapAxis(shoal.center.y - camY);
    const rz = wrapAxis(shoal.center.z - camZ);
    const shiftX = camX + rx - shoal.center.x;
    const shiftY = camY + ry - shoal.center.y;
    const shiftZ = camZ + rz - shoal.center.z;

    if (Math.abs(shiftX) > 1.0 || Math.abs(shiftY) > 1.0 || Math.abs(shiftZ) > 1.0) {
      shoal.center.x += shiftX;
      shoal.center.y += shiftY;
      shoal.center.z += shiftZ;
      shoal.anchor.x += shiftX;
      shoal.anchor.y += shiftY;
      shoal.anchor.z += shiftZ;
      shoal.patrolTarget.x += shiftX;
      shoal.patrolTarget.y += shiftY;
      shoal.patrolTarget.z += shiftZ;
      const boids = shoal.boids;
      for (let i = 0; i < boids.length; i++) {
        boids[i].pos.x += shiftX;
        boids[i].pos.y += shiftY;
        boids[i].pos.z += shiftZ;
      }
    }
  }

  // Pick the highest-presence prey shoal currently active in the biome (or closest visible one)
  _pickBestTargetShoal(fromPos, preferForward = false, camPos = null) {
    let bestIdx = -1;
    let bestScore = -Infinity;
    for (let s = 0; s < this.shoals.length; s++) {
      const sh = this.shoals[s];
      if (sh.presence < 0.22) continue;
      const dist = fromPos.distanceTo(sh.center);
      let score = sh.presence * 240 - dist * 0.45;
      if (preferForward && camPos) {
        _tmpVecA.subVectors(sh.center, camPos);
        const cDist = _tmpVecA.length();
        if (cDist > 1) {
          const fwdDot = _tmpVecA.dot(this._camForward) / cDist;
          score += fwdDot * 180;
          if (cDist >= 150 && cDist <= 390) score += 90;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestIdx = s;
      }
    }
    return bestIdx;
  }

  // Smoothly re-stage one active hunt in the player's 160m-380m forward hemisphere on instant biome snap or drift
  _stageForwardHunt(camPos, forwardDir, immediateLaunch = false) {
    const fwd = _tmpFwdArg.copy(forwardDir);
    safeNormalizeVec(fwd, 0, 0, -1);

    const upRef = Math.abs(fwd.y) > 0.9 ? _altUp : _worldUp;
    const right = _tmpRight.crossVectors(fwd, upRef);
    safeNormalizeVec(right, 1, 0, 0);
    const up = _tmpUp.crossVectors(right, fwd);
    safeNormalizeVec(up, 0, 1, 0);

    // 1. Pick best active prey shoal for current biome
    let bestShoalIdx = 0;
    let bestShoalPres = -1;
    for (let s = 0; s < this.shoals.length; s++) {
      if (this.shoals[s].presence > bestShoalPres) {
        bestShoalPres = this.shoals[s].presence;
        bestShoalIdx = s;
      }
    }
    const shoal = this.shoals[bestShoalIdx];

    // Place or pull shoal into majestic mid-canyon chasm (220m–440m) leaving monumental sky cliffs wide open!
    const targetShoalCenter = _tmpTargetPos
      .copy(camPos)
      .addScaledVector(fwd, immediateLaunch ? 245 : 316)
      .addScaledVector(right, immediateLaunch ? 48 : 96)
      .addScaledVector(up, immediateLaunch ? 4 : -14);

    if (immediateLaunch) {
      const shiftX = targetShoalCenter.x - shoal.center.x;
      const shiftY = targetShoalCenter.y - shoal.center.y;
      const shiftZ = targetShoalCenter.z - shoal.center.z;
      shoal.center.copy(targetShoalCenter);
      // Align patrol anchor so the shoal's current patrolTarget sits smoothly across the forward showcase arc
      const pAng = shoal.patrolPhase;
      shoal.anchor.set(
        targetShoalCenter.x - (Math.cos(pAng) * shoal.patrolRx + Math.sin(pAng * 0.5) * 42) - right.x * 32,
        targetShoalCenter.y - Math.sin(pAng * 1.45) * shoal.patrolRy,
        targetShoalCenter.z - Math.sin(pAng) * shoal.patrolRz - right.z * 32
      );
      shoal.patrolTarget.copy(targetShoalCenter).addScaledVector(right, -32);
      // Tighten school neatly around target center gliding gracefully across screen
      const boids = shoal.boids;
      for (let i = 0; i < boids.length; i++) {
        const b = boids[i];
        b.pos.x += shiftX;
        b.pos.y += shiftY;
        b.pos.z += shiftZ;
        // Pull stragglers back inside a crisp 26m school radius for dramatic visual contrast
        _tmpVecA.subVectors(b.pos, shoal.center);
        if (_tmpVecA.lengthSq() > 28 * 28) {
          safeNormalizeVec(_tmpVecA, 1, 0, 0);
          b.pos.copy(shoal.center).addScaledVector(_tmpVecA, 10 + (i % 7) * 2.5);
        }
        b.vel.copy(right).multiplyScalar(-15).addScaledVector(up, Math.sin(b.phase) * 3);
        b.starburstTimer = 0;
        b.alarm = Math.max(b.alarm, 0.45);
      }
    } else {
      // ONLY relocate a shoal if it is safely OFF-SCREEN behind the camera (>110 deg) or dissolved in far mist (>640m)
      _tmpVecA.subVectors(shoal.center, camPos);
      const cDist = _tmpVecA.length();
      const fwdDot = cDist > 1 ? _tmpVecA.dot(fwd) / cDist : 0;
      const isOffscreen = fwdDot < -0.35 || cDist > 640;
      if (isOffscreen) {
        const shiftX = targetShoalCenter.x - shoal.center.x;
        const shiftY = targetShoalCenter.y - shoal.center.y;
        const shiftZ = targetShoalCenter.z - shoal.center.z;
        shoal.center.copy(targetShoalCenter);
        shoal.anchor.copy(targetShoalCenter);
        for (let i = 0; i < shoal.boids.length; i++) {
          shoal.boids[i].pos.x += shiftX;
          shoal.boids[i].pos.y += shiftY;
          shoal.boids[i].pos.z += shiftZ;
        }
      }
      shoal.patrolTarget.copy(targetShoalCenter);
    }

    // Helper: check if a world position is safely behind the player (>110 deg, ultra-wide safe!) or dissolved in far mist
    const isSafelyHidden = (pos) => {
      _tmpVecA.subVectors(pos, camPos);
      const dist = _tmpVecA.length();
      if (dist > 640) return true;
      if (dist < 1) return false;
      const dot = _tmpVecA.dot(fwd) / dist;
      return dot < -0.35;
    };

    // 2. Choose dominant active predator species for current biome (Comb-Dragon vs Storm-Shrike pack)
    const dragonPres = this.combDragons[0]?.presence ?? 0;
    const shrikePres = this.stormShrikes[0]?.presence ?? 0;
    const useDragon = dragonPres >= shrikePres && dragonPres > 0.18;

    const launchOrigin = _tmpVecB
      .copy(camPos)
      .addScaledVector(fwd, immediateLaunch ? 268 : 390)
      .addScaledVector(right, immediateLaunch ? -96 : -195)
      .addScaledVector(up, immediateLaunch ? 30 : 48);

    const attackDir = _tmpVecA.subVectors(shoal.center, launchOrigin);
    safeNormalizeVec(attackDir, right.x, right.y, right.z);

    if (useDragon) {
      // Pick an OFF-SCREEN / far Comb-Dragon first so we NEVER yank a visible predator out of view!
      let candidate = null;
      let bestHiddenScore = -Infinity;
      for (let i = 0; i < this.combDragons.length; i++) {
        const d = this.combDragons[i];
        if (isSafelyHidden(d.pos)) {
          const dist = d.pos.distanceTo(camPos);
          if (dist > bestHiddenScore) {
            bestHiddenScore = dist;
            candidate = d;
          }
        }
      }

      if (candidate) {
        candidate.pos.copy(launchOrigin);
        candidate.patrolCenter.copy(shoal.center);
        candidate.dir.copy(attackDir);
        const speed = immediateLaunch ? candidate.lungeSpeed * 0.94 : candidate.cruiseSpeed * 1.25;
        candidate.vel.copy(attackDir).multiplyScalar(speed);
        candidate.state = immediateLaunch ? STATE_LUNGE : STATE_STALK;
        candidate.stateTimer = 0;
        candidate.cooldown = 0;
        candidate.targetShoalIdx = bestShoalIdx;
        candidate.lungeFactor = immediateLaunch ? 0.95 : 0.35;
        setOrientedQuat(_tmpQuat, candidate.dir, 0.32, candidate.right, candidate.up);
        _tmpBackDir.copy(candidate.dir).negate();
        candidate.trail.resetAt(
          _tmpTrailEmitter.copy(candidate.pos).addScaledVector(_tmpBackDir, candidate.baseScale * 0.42),
          _tmpBackDir,
          candidate.right,
          candidate.up,
          immediateLaunch ? 3.8 : 2.2,
          immediateLaunch ? 1.85 : 0.72,
          immediateLaunch ? 1.55 : 1.15
        );
      } else {
        // All dragons are currently nearby/visible: NEVER teleport — smoothly steer the nearest one into a live hunt!
        let nearest = this.combDragons[0];
        let bestDist = Infinity;
        for (let i = 0; i < this.combDragons.length; i++) {
          const dist = this.combDragons[i].pos.distanceTo(shoal.center);
          if (dist < bestDist) {
            bestDist = dist;
            nearest = this.combDragons[i];
          }
        }
        nearest.targetShoalIdx = bestShoalIdx;
        nearest.cooldown = 0;
        if (immediateLaunch || nearest.state === STATE_PATROL) {
          nearest.state = immediateLaunch ? STATE_LUNGE : STATE_STALK;
          nearest.stateTimer = 0;
        }
      }
      return { hunterType: 'comb-dragon', shoalType: shoal.name, targetPos: shoal.center.clone() };
    } else {
      // Pick a Storm-Shrike pack where ALL 3 wingmen are safely off-screen/far before relocating
      let hiddenPack = null;
      for (let p = 0; p < this.shrikePacks.length; p++) {
        const pk = this.shrikePacks[p];
        if (pk.members.every((sr) => isSafelyHidden(sr.pos))) {
          hiddenPack = pk;
          break;
        }
      }

      if (hiddenPack) {
        hiddenPack.state = immediateLaunch ? STATE_LUNGE : STATE_STALK;
        hiddenPack.stateTimer = 0;
        hiddenPack.cooldown = 0;
        hiddenPack.targetShoalIdx = bestShoalIdx;

        for (let m = 0; m < hiddenPack.members.length; m++) {
          const sr = hiddenPack.members[m];
          const slot = sr.slot;
          sr.pos
            .copy(launchOrigin)
            .addScaledVector(right, -slot.lag * 0.8)
            .addScaledVector(up, slot.vert * 1.2)
            .addScaledVector(fwd, slot.lat * 0.9);
          sr.dir.copy(attackDir);
          const speed = immediateLaunch ? sr.diveSpeed * 0.94 : sr.cruiseSpeed * 1.25;
          sr.vel.copy(attackDir).multiplyScalar(speed);
          sr.lungeFactor = immediateLaunch ? 0.95 : 0.35;

          setOrientedQuat(_tmpQuat, sr.dir, 0.36, sr.right, sr.up);
          _tmpBackDir.copy(sr.dir).negate();
          const wingSpan = sr.baseScale * 1.05;
          _tmpWingTipL.copy(sr.pos).addScaledVector(sr.right, -wingSpan).addScaledVector(_tmpBackDir, sr.baseScale * 0.25);
          _tmpWingTipR.copy(sr.pos).addScaledVector(sr.right, wingSpan).addScaledVector(_tmpBackDir, sr.baseScale * 0.25);

          const energy = immediateLaunch ? 1.75 : 0.75;
          sr.trailL.resetAt(_tmpWingTipL, _tmpBackDir, sr.right, sr.up, immediateLaunch ? 3.4 : 2.0, energy, 1.3);
          sr.trailR.resetAt(_tmpWingTipR, _tmpBackDir, sr.right, sr.up, immediateLaunch ? 3.4 : 2.0, energy, 1.3);
        }
      } else {
        // Both packs are currently visible: NEVER teleport — smoothly direct Pack 0 into a hunt organically!
        const pk = this.shrikePacks[0];
        pk.targetShoalIdx = bestShoalIdx;
        pk.cooldown = 0;
        if (immediateLaunch || pk.state === STATE_PATROL) {
          pk.state = immediateLaunch ? STATE_LUNGE : STATE_STALK;
          pk.stateTimer = 0;
        }
      }
      return { hunterType: 'storm-shrike-pack', shoalType: shoal.name, targetPos: shoal.center.clone() };
    }
  }

  // --------------------------------------------------------------------------
  // PUBLIC API: Immediately launch a cinematic high-speed hunter lunge across view
  // --------------------------------------------------------------------------
  triggerHuntShowcase(cameraPos, forwardDir) {
    const camPos = cameraPos || this._lastCameraPos;
    const fwd = forwardDir || this._camForward;
    if (forwardDir && forwardDir.lengthSq() > 0.001) {
      this._camForward.copy(forwardDir).normalize();
    }
    return this._stageForwardHunt(camPos, fwd, true);
  }

  // --------------------------------------------------------------------------
  // MAIN FRAME UPDATE
  // Returns { nearbyBioCount, activeHuntCount, huntStrikeEvent }
  // --------------------------------------------------------------------------
  update(dt, elapsed, cameraPos, biome, sonar, stormIntensity, biolumMult, activeBolts, cameraForward = null) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.0005), 0.06);
    const t = elapsed || 0;
    const camX = cameraPos ? cameraPos.x : 0;
    const camY = cameraPos ? cameraPos.y : 0;
    const camZ = cameraPos ? cameraPos.z : 0;
    const camPos = _tmpCamPos.set(camX, camY, camZ);

    // Always track true camera gaze direction when provided (never stale during hover / mouselook!)
    if (cameraForward && cameraForward.lengthSq() > 0.001) {
      this._camForward.copy(cameraForward).normalize();
    }

    // 0. Detect floating-origin rebase (4096m step) & fallback forward inference
    if (!this._initialized) {
      this._lastCameraPos.set(camX, camY, camZ);
    } else {
      const cdx = camX - this._lastCameraPos.x;
      const cdy = camY - this._lastCameraPos.y;
      const cdz = camZ - this._lastCameraPos.z;
      const stepSq = cdx * cdx + cdy * cdy + cdz * cdz;
      if (stepSq > 2600 * 2600) {
        // Floating origin shift -> rebase all entities seamlessly so zero trails stretch!
        this._shiftAllWorldCoords(cdx, cdy, cdz);
      } else if (!cameraForward && stepSq > 0.001 && stepSq < 200 * 200) {
        const invLen = 1.0 / Math.sqrt(stepSq);
        _tmpVecA.set(cdx * invLen, cdy * invLen, cdz * invLen);
        this._camForward.lerp(_tmpVecA, 1.0 - Math.exp(-safeDt * 4.5));
        safeNormalizeVec(this._camForward, 0, 0, -1);
      }
      this._lastCameraPos.set(camX, camY, camZ);
    }

    // 1. Sync shared HDR atmosphere, lighting, lightning & sonar uniforms
    const storm = clamp(stormIntensity ?? 0.35, 0, 2);
    const bioMult = clamp((biolumMult ?? 1.0) * (biome?.biolumBoost ?? 1.0), 0.1, 4.5);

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
      if (typeof biome.fogBankDensity === 'number') su.uFogBankDensity.value = biome.fogBankDensity;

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
    const sonarOrigin = sonar && sonar.origin ? sonar.origin : camPos;
    const sonarRadius = sonar ? sonar.radius || 0 : 0;
    const sonarStrength = sonarActive ? sonar.strength : 0;
    su.uSonarOrigin.value.copy(sonarOrigin);
    su.uSonarRadius.value = sonarRadius;
    su.uSonarStrength.value = sonarStrength;

    // 2. Compute Biome-Endemic Species Presence from biome.weights (11-element array, graceful fallback!)
    const weights = biome?.weights;
    const dominantId = biome?.dominant?.id ?? 0;

    // Detect instant biome snap (QA scripts calling setBiome(idx, { instant: true })) vs smooth drift
    let weightJump = 0;
    if (weights && weights.length > 0) {
      const n = Math.min(weights.length, BIOME_COUNT);
      for (let i = 0; i < BIOME_COUNT; i++) {
        const w = i < n ? (weights[i] || 0) : 0;
        weightJump += Math.abs(w - this._lastWeights[i]);
        this._lastWeights[i] = w;
      }
    } else {
      for (let i = 0; i < BIOME_COUNT; i++) {
        const w = i === dominantId ? 1 : 0;
        weightJump += Math.abs(w - this._lastWeights[i]);
        this._lastWeights[i] = w;
      }
    }
    const instantSnap = !this._initialized || weightJump > 0.45;
    const presBlend = instantSnap ? 1.0 : 1.0 - Math.exp(-safeDt * 2.4);

    for (let s = 0; s < this.shoals.length; s++) {
      const sh = this.shoals[s];
      const targetP = evalBiomeAffinity(weights, dominantId, sh.affinity);
      sh.presence += (targetP - sh.presence) * presBlend;
    }

    const dragonTargetP = evalBiomeAffinity(weights, dominantId, DRAGON_AFFINITY);
    for (let i = 0; i < this.combDragons.length; i++) {
      const d = this.combDragons[i];
      d.presence += (dragonTargetP - d.presence) * presBlend;
    }

    const shrikeTargetP = evalBiomeAffinity(weights, dominantId, SHRIKE_AFFINITY);
    for (let i = 0; i < this.stormShrikes.length; i++) {
      const sr = this.stormShrikes[i];
      sr.presence += (shrikeTargetP - sr.presence) * presBlend;
    }

    if (instantSnap) {
      // Immediately stage an endemic hunter + prey shoal inside the player's forward canyon!
      this._stageForwardHunt(camPos, this._camForward, false);
      this._initialized = true;
    }

    // Collect active threat hunter positions for O(1) boid evasion queries
    const activeThreats = [];
    for (let i = 0; i < this.combDragons.length; i++) {
      const d = this.combDragons[i];
      if (d.presence > 0.14) activeThreats.push(d);
    }
    for (let i = 0; i < this.stormShrikes.length; i++) {
      const sr = this.stormShrikes[i];
      if (sr.presence > 0.14) activeThreats.push(sr);
    }

    const decaySonar = Math.exp(-safeDt * 0.42);
    const decayAlarm = Math.exp(-safeDt * 0.95);
    const decayStrike = Math.exp(-safeDt * 3.8);

    let nearbyBioCount = 0;
    let activeHuntCount = 0;
    let huntStrikeEvent = null;
    let closestStrikeDistSq = Infinity;

    // 3. UPDATE THE HUNTED — 3D Boids Flocking AI + Starburst Predator Evasion + Sonar Spiral!
    for (let s = 0; s < this.shoals.length; s++) {
      const sh = this.shoals[s];
      this._wrapShoalAroundCamera(sh, camX, camY, camZ);

      sh.sonarExcite *= decaySonar;
      sh.sonarSpiral *= Math.exp(-safeDt * 0.38);

      // Curved 3D canyon patrol waypoint orbiting smoothly around shoal.anchor
      sh.patrolPhase += sh.patrolSpeed * safeDt;
      const pAng = sh.patrolPhase;
      sh.patrolTarget.set(
        sh.anchor.x + Math.cos(pAng) * sh.patrolRx + Math.sin(pAng * 0.5) * 42,
        sh.anchor.y + Math.sin(pAng * 1.45) * sh.patrolRy,
        sh.anchor.z + Math.sin(pAng) * sh.patrolRz
      );

      // Check expanding Sonar shell intersection -> swirling luminous spiral!
      if (sonarActive) {
        const dSonar = sh.center.distanceTo(sonarOrigin);
        if (Math.abs(dSonar - sonarRadius) < 72) {
          sh.sonarExcite = Math.max(sh.sonarExcite, Math.min(1.0, sonarStrength * 1.35));
          sh.sonarSpiral = Math.max(sh.sonarSpiral, 1.0);
        }
      }

      const shoalActive = sh.presence > 0.015;
      sh.instMesh.visible = shoalActive;
      sh.mat.uniforms.uBiomePresence.value = sh.presence;
      sh.mat.uniforms.uSonarExcite.value = sh.sonarExcite;

      if (!shoalActive) {
        sh.visibleCount = 0;
        continue;
      }

      const boids = sh.boids;
      const count = boids.length;
      let sumCx = 0;
      let sumCy = 0;
      let sumCz = 0;
      let sumVx = 0;
      let sumVy = 0;
      let sumVz = 0;
      let visibleNear = 0;

      // Compute centroid edgeFade for smooth shoal mist dissolution
      const cRx = sh.center.x - camX;
      const cRy = sh.center.y - camY;
      const cRz = sh.center.z - camZ;
      const shoalEdgeFade = computeEdgeFade(cRx, cRy, cRz);
      sh.mat.uniforms.uScaleFade.value = shoalEdgeFade;

      // Boids pairwise forces (32 * 31 = 992 lightweight scalar checks per shoal)
      const sepRadiusSq = 11.5 * 11.5;
      const alignRadiusSq = 36.0 * 36.0;
      const cohRadiusSq = 54.0 * 54.0;

      for (let i = 0; i < count; i++) {
        const b = boids[i];
        b.acc.set(0, 0, 0);
        b.alarm *= decayAlarm;
        if (b.starburstTimer > 0) b.starburstTimer = Math.max(0, b.starburstTimer - safeDt);

        _tmpSep.set(0, 0, 0);
        _tmpAlign.set(0, 0, 0);
        _tmpCohesion.set(0, 0, 0);
        let sepCount = 0;
        let alignCount = 0;
        let cohCount = 0;

        for (let j = 0; j < count; j++) {
          if (i === j) continue;
          const o = boids[j];
          const dx = b.pos.x - o.pos.x;
          const dy = b.pos.y - o.pos.y;
          const dz = b.pos.z - o.pos.z;
          const dSq = dx * dx + dy * dy + dz * dz;
          if (dSq < 0.001) continue;

          if (dSq < sepRadiusSq) {
            const inv = 1.0 / (dSq + 1.5);
            _tmpSep.x += dx * inv;
            _tmpSep.y += dy * inv;
            _tmpSep.z += dz * inv;
            sepCount++;
          }
          if (dSq < alignRadiusSq) {
            _tmpAlign.x += o.vel.x;
            _tmpAlign.y += o.vel.y;
            _tmpAlign.z += o.vel.z;
            alignCount++;
          }
          if (dSq < cohRadiusSq) {
            _tmpCohesion.x += o.pos.x;
            _tmpCohesion.y += o.pos.y;
            _tmpCohesion.z += o.pos.z;
            cohCount++;
          }
        }

        const starburstSuppress = b.starburstTimer > 0 ? 0.16 : 1.0;

        // Smooth oceanic murmuration forces (zero jittery insectoid snap!)
        if (sepCount > 0) {
          b.acc.addScaledVector(_tmpSep, 84.0 / sepCount);
        }
        if (alignCount > 0) {
          _tmpAlign.multiplyScalar(1.0 / alignCount).sub(b.vel);
          b.acc.addScaledVector(_tmpAlign, 1.12 * starburstSuppress);
        }
        if (cohCount > 0) {
          _tmpCohesion.multiplyScalar(1.0 / cohCount).sub(b.pos);
          b.acc.addScaledVector(_tmpCohesion, 0.58 * starburstSuppress);
        }

        // Canyon patrol tether keeps the murmuration curving organically through the clouds
        _tmpVecA.subVectors(sh.patrolTarget, b.pos);
        const patrolDist = _tmpVecA.length();
        if (patrolDist > 18) {
          b.acc.addScaledVector(_tmpVecA, (0.25 + Math.min(0.70, patrolDist * 0.0024)) * (0.28 + 0.72 * starburstSuppress));
        }

        // Sonar spiral reaction: serene corkscrew vortex + luminous bioluminescence
        if (sh.sonarSpiral > 0.05) {
          _tmpVecA.subVectors(b.pos, sh.center);
          _tmpVecB.crossVectors(_tmpVecA, _worldUp);
          safeNormalizeVec(_tmpVecB, 1, 0, 0);
          b.acc.addScaledVector(_tmpVecB, 36.0 * sh.sonarSpiral);
          b.acc.addScaledVector(_tmpVecA, -0.50 * sh.sonarSpiral);
          b.alarm = Math.max(b.alarm, sh.sonarSpiral * (0.65 + 0.35 * Math.sin(t * 5.8 + b.phase)));
        }

        // Explosive Starburst Predator-Evasion Splitting when ANY Hunter closes within 95m!
        let maxThreat = 0;
        for (let h = 0; h < activeThreats.length; h++) {
          const pred = activeThreats[h];
          const dx = b.pos.x - pred.pos.x;
          const dy = b.pos.y - pred.pos.y;
          const dz = b.pos.z - pred.pos.z;
          const dSq = dx * dx + dy * dy + dz * dz;
          if (dSq < 95 * 95) {
            const dist = Math.sqrt(Math.max(1.0, dSq));
            const urgency = 1.0 - dist / 95.0;
            maxThreat = Math.max(maxThreat, urgency);

            _tmpVecA.set(dx / dist, dy / dist, dz / dist); // radial away
            // Perpendicular fountain-split component so the school parts cleanly around the slashing predator!
            const proj = _tmpVecA.dot(pred.dir);
            _tmpVecB.copy(_tmpVecA).addScaledVector(pred.dir, -proj);
            if (_tmpVecB.lengthSq() < 0.01) {
              _tmpVecB.set(Math.cos(b.phase), Math.sin(b.phase), 0);
            }
            safeNormalizeVec(_tmpVecB, 0, 1, 0);

            const evadeForce = (64 + 125 * urgency * urgency) * (0.6 + 0.55 * pred.lungeFactor);
            b.acc.addScaledVector(_tmpVecB, evadeForce * 0.72);
            b.acc.addScaledVector(_tmpVecA, evadeForce * 0.55);
            b.alarm = Math.max(b.alarm, clamp(0.45 + urgency * 1.15, 0, 1.5));
          }
        }

        // Integrate velocity & clamp speeds (graceful oceanic murmuration ~17-20 m/s, fluid scatter up to ~64 m/s)
        b.vel.addScaledVector(b.acc, safeDt);
        const maxSpd = sh.cruiseSpeed + maxThreat * 36 + (b.starburstTimer > 0 ? 30 : 0) + sh.sonarSpiral * 15;
        const minSpd = sh.cruiseSpeed * 0.65;
        const spd = b.vel.length();
        if (spd > maxSpd) {
          b.vel.multiplyScalar(maxSpd / spd);
        } else if (spd < minSpd) {
          safeNormalizeVec(b.vel, -1, 0, 0).multiplyScalar(minSpd);
        }

        b.pos.addScaledVector(b.vel, safeDt);

        const finalSpd = b.vel.length();
        b.speedNorm = clamp((finalSpd - 12) / 52, 0, 1);

        sumCx += b.pos.x;
        sumCy += b.pos.y;
        sumCz += b.pos.z;
        sumVx += b.vel.x;
        sumVy += b.vel.y;
        sumVz += b.vel.z;

        // Compute bank roll from lateral acceleration
        _tmpForward.copy(b.vel).multiplyScalar(1.0 / Math.max(0.001, finalSpd));
        _tmpRight.crossVectors(_tmpForward, _worldUp);
        if (_tmpRight.lengthSq() > 0.001) {
          safeNormalizeVec(_tmpRight, 1, 0, 0);
          const latAcc = b.acc.dot(_tmpRight);
          const targetBank = clamp(-latAcc * 0.015, -1.05, 1.05);
          b.bank += (targetBank - b.bank) * Math.min(1, safeDt * 3.6);
        }

        // Instance transform + smooth scale fade from biome presence & toroidal edge
        const brx = b.pos.x - camX;
        const bry = b.pos.y - camY;
        const brz = b.pos.z - camZ;
        const bEdge = computeEdgeFade(brx, bry, brz);
        const combinedFade = bEdge * sh.presence;
        const smoothPresence = smoothstep(0.0, 0.14, combinedFade);
        const renderScale = combinedFade > 0.008 ? b.baseScale * smoothPresence * (0.18 + 0.82 * combinedFade) : 0.0001;

        setOrientedQuat(_tmpQuat, _tmpForward, b.bank, _tmpRight, _tmpUp);
        _tmpScale.setScalar(renderScale);
        _tmpMat4.compose(b.pos, _tmpQuat, _tmpScale);
        sh.instMesh.setMatrixAt(i, _tmpMat4);

        sh.instMetaArray[i * 4 + 1] = b.alarm;
        sh.instMetaArray[i * 4 + 2] = b.speedNorm;

        if (combinedFade > 0.15 && brx * brx + bry * bry + brz * brz < 540 * 540) {
          visibleNear++;
        }
      }

      sh.center.set(sumCx / count, sumCy / count, sumCz / count);
      sh.avgVel.set(sumVx / count, sumVy / count, sumVz / count);
      sh.visibleCount = visibleNear;
      if (visibleNear > 0) {
        nearbyBioCount += Math.ceil(visibleNear / 4);
      }

      sh.instMesh.instanceMatrix.needsUpdate = true;
      sh.instMetaAttr.needsUpdate = true;
    }

    // 4. UPDATE SOLITARY ABYSSAL COMB-DRAGONS (46–68m, 48 m/s cruise -> 125 m/s lunge!)
    for (let i = 0; i < this.combDragons.length; i++) {
      const d = this.combDragons[i];

      // Toroidal wrap + shift trail seamlessly
      const rx = wrapAxis(d.pos.x - camX);
      const ry = wrapAxis(d.pos.y - camY);
      const rz = wrapAxis(d.pos.z - camZ);
      const wrapShiftX = camX + rx - d.pos.x;
      const wrapShiftY = camY + ry - d.pos.y;
      const wrapShiftZ = camZ + rz - d.pos.z;
      if (Math.abs(wrapShiftX) > 1.0 || Math.abs(wrapShiftY) > 1.0 || Math.abs(wrapShiftZ) > 1.0) {
        d.pos.x += wrapShiftX;
        d.pos.y += wrapShiftY;
        d.pos.z += wrapShiftZ;
        d.patrolCenter.x += wrapShiftX;
        d.patrolCenter.y += wrapShiftY;
        d.patrolCenter.z += wrapShiftZ;
        d.trail.shiftAll(wrapShiftX, wrapShiftY, wrapShiftZ);
      }

      d.edgeFade = computeEdgeFade(rx, ry, rz);
      d.sonarExcite *= decaySonar;
      d.strikeFlash *= decayStrike;

      if (sonarActive) {
        const dSonar = d.pos.distanceTo(sonarOrigin);
        if (Math.abs(dSonar - sonarRadius) < d.baseScale * 0.9 + 55) {
          d.sonarExcite = Math.max(d.sonarExcite, Math.min(1.0, sonarStrength * 1.45));
        }
      }

      const combinedFade = d.edgeFade * d.presence;
      const isVisible = combinedFade > 0.01;
      d.mesh.visible = isVisible;
      d.trail.mesh.visible = isVisible;

      // State Machine: PATROL -> STALK -> LUNGE_PURSUIT -> STRIKE_FLASH -> BANK_RECOVERY
      d.stateTimer += safeDt;
      if (d.cooldown > 0) d.cooldown -= safeDt;

      // Keep biome-absent predators calmly patrolling so they never hunt or scatter active shoals
      if (d.presence < 0.18 && d.state !== STATE_PATROL) {
        d.state = STATE_PATROL;
        d.stateTimer = 0;
      }

      let targetShoal = d.targetShoalIdx >= 0 ? this.shoals[d.targetShoalIdx] : null;
      if (!targetShoal || targetShoal.presence < 0.2) {
        d.targetShoalIdx = this._pickBestTargetShoal(d.pos, i === 0, camPos);
        targetShoal = d.targetShoalIdx >= 0 ? this.shoals[d.targetShoalIdx] : null;
      }

      let desiredSpeed = d.cruiseSpeed;
      let turnRate = 0.80;
      let targetLunge = 0.0;

      if (d.state === STATE_PATROL) {
        d.patrolPhase += 0.095 * safeDt;
        _tmpTargetPos.set(
          d.patrolCenter.x + Math.cos(d.patrolPhase) * 260,
          d.patrolCenter.y + Math.sin(d.patrolPhase * 1.2) * 90,
          d.patrolCenter.z + Math.sin(d.patrolPhase) * 240
        );
        _tmpSteer.subVectors(_tmpTargetPos, d.pos);
        if (targetShoal && d.cooldown <= 0 && d.presence > 0.22) {
          const distToShoal = d.pos.distanceTo(targetShoal.center);
          if (distToShoal < 460) {
            d.state = STATE_STALK;
            d.stateTimer = 0;
          }
        }
      } else if (d.state === STATE_STALK) {
        if (isVisible) activeHuntCount++;
        desiredSpeed = d.cruiseSpeed * 1.28;
        turnRate = 1.12;
        targetLunge = 0.35;
        if (!targetShoal) {
          d.state = STATE_PATROL;
          d.stateTimer = 0;
        } else {
          // Sweep laterally into a wide stately ambush arc alongside the prey shoal before lunging
          const dist = d.pos.distanceTo(targetShoal.center);
          const flankAng = d.phase + t * 0.38;
          _tmpTargetPos
            .copy(targetShoal.center)
            .addScaledVector(targetShoal.avgVel, 0.9)
            .add(_tmpVecA.set(Math.cos(flankAng) * 78, 26, Math.sin(flankAng) * 78));
          _tmpSteer.subVectors(_tmpTargetPos, d.pos);
          if ((dist < 245 && d.stateTimer > 1.85) || d.stateTimer > 3.8) {
            d.state = STATE_LUNGE;
            d.stateTimer = 0;
          }
        }
      } else if (d.state === STATE_LUNGE) {
        if (isVisible) activeHuntCount++;
        desiredSpeed = d.lungeSpeed;
        turnRate = 2.15;
        targetLunge = 1.0;
        if (!targetShoal) {
          d.state = STATE_RECOVER;
          d.stateTimer = 0;
        } else {
          // Predictive lead interception toward moving prey school
          const distToCenter = d.pos.distanceTo(targetShoal.center);
          const leadT = clamp(distToCenter / Math.max(30, d.lungeSpeed), 0.06, 1.05);
          _tmpTargetPos.copy(targetShoal.center).addScaledVector(targetShoal.avgVel, leadT);
          _tmpSteer.subVectors(_tmpTargetPos, d.pos);

          // Check intercept (< 24m from shoal center OR any prey boid inside mandible reach!)
          let hit = distToCenter < 24;
          if (!hit && distToCenter < 68) {
            const boids = targetShoal.boids;
            for (let bIdx = 0; bIdx < boids.length; bIdx++) {
              if (d.pos.distanceToSquared(boids[bIdx].pos) < 20 * 20) {
                hit = true;
                break;
              }
            }
          }

          if (hit) {
            d.state = STATE_STRIKE;
            d.stateTimer = 0;
            d.strikeFlash = 1.0;
            this._triggerShoalStarburst(targetShoal, d.pos, 48);
            if (d.presence > 0.22) {
              this._spawnStunFlash(d.pos, 1.25, biome, targetShoal.type, d.vel);
              const dCamSq = rx * rx + ry * ry + rz * rz;
              if (dCamSq < 680 * 680 && dCamSq < closestStrikeDistSq) {
                closestStrikeDistSq = dCamSq;
                huntStrikeEvent = { pos: d.pos.clone(), intensity: 1.0 };
              }
            }
          } else if (d.stateTimer > 5.8) {
            d.state = STATE_RECOVER;
            d.stateTimer = 0;
          }
        }
      } else if (d.state === STATE_STRIKE) {
        if (isVisible) activeHuntCount++;
        desiredSpeed = d.lungeSpeed * 0.86;
        turnRate = 0.92;
        targetLunge = 1.0;
        // Slice smoothly straight through & climb gradually out of the starburst cloud
        _tmpSteer.copy(d.dir).multiplyScalar(100).add(_tmpVecA.set(0, 26, 0));
        if (d.stateTimer > 0.62) {
          d.state = STATE_RECOVER;
          d.stateTimer = 0;
        }
      } else {
        // STATE_RECOVER: wide sweeping banked recovery climb before next stalk
        desiredSpeed = d.cruiseSpeed * (1.45 - 0.45 * clamp(d.stateTimer / 4.2, 0, 1));
        turnRate = 1.05;
        targetLunge = 0.25 * (1.0 - clamp(d.stateTimer / 3.0, 0, 1));
        const sweepSign = i % 2 === 0 ? 1 : -1;
        _tmpSteer.copy(d.dir).multiplyScalar(95).addScaledVector(d.right, sweepSign * 56).add(_tmpVecA.set(0, 24, 0));
        if (d.stateTimer > 4.2) {
          d.state = STATE_PATROL;
          d.stateTimer = 0;
          d.cooldown = 2.6 + (i % 3) * 1.4;
        }
      }

      // Solitary territorial repulsion from sibling Comb-Dragons (keeps them strictly solo roamers!)
      for (let otherIdx = 0; otherIdx < this.combDragons.length; otherIdx++) {
        if (otherIdx === i) continue;
        const other = this.combDragons[otherIdx];
        _tmpVecA.subVectors(d.pos, other.pos);
        const sepSq = _tmpVecA.lengthSq();
        if (sepSq > 1.0 && sepSq < 360 * 360) {
          const sepD = Math.sqrt(sepSq);
          _tmpSteer.addScaledVector(_tmpVecA, ((360 - sepD) / sepD) * 0.9);
        }
      }

      // Smoothly steer heading + compute signed turn & pitch curvature for serpentine spine bending!
      safeNormalizeVec(_tmpSteer, d.dir.x, d.dir.y, d.dir.z);
      const prevDirX = d.dir.x;
      const prevDirY = d.dir.y;
      const prevDirZ = d.dir.z;

      const steerAlpha = 1.0 - Math.exp(-safeDt * turnRate);
      d.dir.lerp(_tmpSteer, steerAlpha);
      safeNormalizeVec(d.dir, prevDirX, prevDirY, prevDirZ);

      const dDirX = (d.dir.x - prevDirX) / safeDt;
      const dDirY = (d.dir.y - prevDirY) / safeDt;
      const dDirZ = (d.dir.z - prevDirZ) / safeDt;
      const rawTurn = dDirX * d.right.x + dDirY * d.right.y + dDirZ * d.right.z;
      const rawPitch = dDirX * d.up.x + dDirY * d.up.y + dDirZ * d.up.z;

      d.turnCurve += (clamp(rawTurn * 0.82, -1.0, 1.0) - d.turnCurve) * Math.min(1, safeDt * 3.2);
      d.pitchCurve += (clamp(rawPitch * 0.82, -1.0, 1.0) - d.pitchCurve) * Math.min(1, safeDt * 3.2);
      d.bankAngle += (clamp(-rawTurn * 0.65, -1.05, 1.05) - d.bankAngle) * Math.min(1, safeDt * 2.8);
      d.lungeFactor += (targetLunge - d.lungeFactor) * Math.min(1, safeDt * 3.6);

      const currSpd = d.vel.length();
      const nextSpd = currSpd + (desiredSpeed - currSpd) * Math.min(1, safeDt * (d.state === STATE_LUNGE ? 2.2 : 1.4));
      d.vel.copy(d.dir).multiplyScalar(nextSpd);
      d.pos.addScaledVector(d.vel, safeDt);

      // Update mesh transform & shader uniforms
      setOrientedQuat(_tmpQuat, d.dir, d.bankAngle, d.right, d.up);
      d.mesh.position.copy(d.pos);
      d.mesh.quaternion.copy(_tmpQuat);
      const smoothPresence = smoothstep(0.0, 0.14, combinedFade);
      const renderScale = d.baseScale * smoothPresence * (0.18 + 0.82 * combinedFade);
      d.mesh.scale.setScalar(Math.max(0.0001, renderScale));

      const speedNorm = clamp((nextSpd - 20) / 52, 0, 1);
      const bu = d.bodyMat.uniforms;
      bu.uSpeedNorm.value = speedNorm;
      bu.uLungeFactor.value = d.lungeFactor;
      bu.uStrikeFlash.value = d.strikeFlash;
      bu.uTurnCurve.value = d.turnCurve;
      bu.uPitchCurve.value = d.pitchCurve;
      bu.uSonarExcite.value = d.sonarExcite;
      bu.uScaleFade.value = d.edgeFade;
      bu.uBiomePresence.value = d.presence;

      // Update blazing HDR plasma slipstream trail trailing behind the dragon's tail-spine!
      d.trailMat.uniforms.uScaleFade.value = d.edgeFade;
      d.trailMat.uniforms.uBiomePresence.value = d.presence;
      _tmpBackDir.copy(d.dir).negate();
      _tmpTrailEmitter.copy(d.pos).addScaledVector(_tmpBackDir, renderScale * 0.34);
      const trailEnergy = 0.38 + d.lungeFactor * 1.48 + d.strikeFlash * 1.35 + d.sonarExcite * 0.55;
      const trailWidthMult = 0.85 + d.lungeFactor * 0.78 + d.strikeFlash * 0.55;
      d.trail.pushSample(_tmpTrailEmitter, d.right, d.up, trailEnergy, trailWidthMult, safeDt, 0.042);

      if (isVisible && rx * rx + ry * ry + rz * rz < 580 * 580) {
        nearbyBioCount++;
      }
    }

    // 5. UPDATE RAZOR STORM-SHRIKES (2 Coordinated Packs of 3 = 6 Shrikes, 55 m/s -> 140 m/s dives!)
    for (let p = 0; p < this.shrikePacks.length; p++) {
      const pack = this.shrikePacks[p];
      const leader = pack.members[0];

      // Wrap entire pack atomically around cameraPos so the 3 wingmen stay tightly synchronized!
      const lrx = wrapAxis(leader.pos.x - camX);
      const lry = wrapAxis(leader.pos.y - camY);
      const lrz = wrapAxis(leader.pos.z - camZ);
      const pShiftX = camX + lrx - leader.pos.x;
      const pShiftY = camY + lry - leader.pos.y;
      const pShiftZ = camZ + lrz - leader.pos.z;
      if (Math.abs(pShiftX) > 1.0 || Math.abs(pShiftY) > 1.0 || Math.abs(pShiftZ) > 1.0) {
        for (let m = 0; m < pack.members.length; m++) {
          const sr = pack.members[m];
          sr.pos.x += pShiftX;
          sr.pos.y += pShiftY;
          sr.pos.z += pShiftZ;
          sr.trailL.shiftAll(pShiftX, pShiftY, pShiftZ);
          sr.trailR.shiftAll(pShiftX, pShiftY, pShiftZ);
        }
      }

      // Pack-level State Machine
      pack.stateTimer += safeDt;
      if (pack.cooldown > 0) pack.cooldown -= safeDt;

      // Keep biome-absent shrike packs calmly patrolling
      if (leader.presence < 0.18 && pack.state !== STATE_PATROL) {
        pack.state = STATE_PATROL;
        pack.stateTimer = 0;
      }

      const packPresent = leader.presence > 0.18;

      let targetShoal = pack.targetShoalIdx >= 0 ? this.shoals[pack.targetShoalIdx] : null;
      if (!targetShoal || targetShoal.presence < 0.2) {
        pack.targetShoalIdx = this._pickBestTargetShoal(leader.pos, p === 0, camPos);
        targetShoal = pack.targetShoalIdx >= 0 ? this.shoals[pack.targetShoalIdx] : null;
      }

      if (pack.state === STATE_PATROL) {
        pack.patrolPhase += 0.11 * safeDt;
        if (targetShoal && pack.cooldown <= 0 && packPresent) {
          if (leader.pos.distanceTo(targetShoal.center) < 480) {
            pack.state = STATE_STALK;
            pack.stateTimer = 0;
          }
        }
      } else if (pack.state === STATE_STALK) {
        if (packPresent) activeHuntCount += 3;
        if (!targetShoal) {
          pack.state = STATE_PATROL;
          pack.stateTimer = 0;
        } else {
          const dist = leader.pos.distanceTo(targetShoal.center);
          if ((dist < 250 && pack.stateTimer > 1.85) || pack.stateTimer > 3.6) {
            pack.state = STATE_LUNGE;
            pack.stateTimer = 0;
          }
        }
      } else if (pack.state === STATE_LUNGE) {
        if (packPresent) activeHuntCount += 3;
        if (!targetShoal) {
          pack.state = STATE_RECOVER;
          pack.stateTimer = 0;
        } else if (pack.stateTimer > 5.4) {
          pack.state = STATE_RECOVER;
          pack.stateTimer = 0;
        }
      } else if (pack.state === STATE_STRIKE) {
        if (packPresent) activeHuntCount += 3;
        if (pack.stateTimer > 0.58) {
          pack.state = STATE_RECOVER;
          pack.stateTimer = 0;
        }
      } else {
        // STATE_RECOVER
        if (pack.stateTimer > 3.8) {
          pack.state = STATE_PATROL;
          pack.stateTimer = 0;
          pack.cooldown = 2.2 + p * 1.3;
        }
      }

      // Update each of the 3 coordinated pack members
      for (let m = 0; m < pack.members.length; m++) {
        const sr = pack.members[m];
        const rx = sr.pos.x - camX;
        const ry = sr.pos.y - camY;
        const rz = sr.pos.z - camZ;

        sr.edgeFade = computeEdgeFade(rx, ry, rz);
        sr.sonarExcite *= decaySonar;
        sr.strikeFlash *= decayStrike;

        if (sonarActive) {
          const dSonar = sr.pos.distanceTo(sonarOrigin);
          if (Math.abs(dSonar - sonarRadius) < 58) {
            sr.sonarExcite = Math.max(sr.sonarExcite, Math.min(1.0, sonarStrength * 1.45));
          }
        }

        const combinedFade = sr.edgeFade * sr.presence;
        const isVisible = combinedFade > 0.01;
        sr.mesh.visible = isVisible;
        sr.trailL.mesh.visible = isVisible;
        sr.trailR.mesh.visible = isVisible;

        let desiredSpeed = sr.cruiseSpeed;
        let turnRate = 1.42;
        let targetLunge = 0.0;

        const isWingman = m > 0;
        const diveReady = pack.stateTimer >= sr.slot.diveDelay;

        if (pack.state === STATE_PATROL) {
          if (!isWingman) {
            const pa = pack.patrolPhase + p * 3.14;
            _tmpTargetPos.set(
              camX + Math.cos(pa) * 340,
              camY + Math.sin(pa * 1.25) * 110 + (p === 0 ? 40 : -70),
              camZ + Math.sin(pa) * 330 - 60
            );
          } else {
            // Tight V-echelon formation tracking behind leader!
            _tmpBackDir.copy(leader.dir).negate();
            _tmpTargetPos
              .copy(leader.pos)
              .addScaledVector(leader.right, sr.slot.lat)
              .addScaledVector(leader.up, sr.slot.vert)
              .addScaledVector(_tmpBackDir, sr.slot.lag);
          }
          _tmpSteer.subVectors(_tmpTargetPos, sr.pos);
        } else if (pack.state === STATE_STALK && targetShoal) {
          desiredSpeed = sr.cruiseSpeed * 1.28;
          turnRate = 1.78;
          targetLunge = 0.42;
          // Coordinated sweeping flanking arc around the prey shoal
          const flankAng = p * 2.1 + t * 0.52 + m * 0.35;
          _tmpTargetPos
            .copy(targetShoal.center)
            .add(_tmpVecA.set(Math.cos(flankAng) * (105 + m * 16), 42 + sr.slot.vert * 1.5, Math.sin(flankAng) * (105 + m * 16)));
          _tmpSteer.subVectors(_tmpTargetPos, sr.pos);
        } else if (pack.state === STATE_LUNGE && targetShoal) {
          desiredSpeed = diveReady ? sr.diveSpeed : sr.cruiseSpeed * 1.40;
          turnRate = 2.25;
          targetLunge = diveReady ? 1.0 : 0.6;

          const distToCenter = sr.pos.distanceTo(targetShoal.center);
          const leadT = clamp(distToCenter / Math.max(36, sr.diveSpeed), 0.05, 1.0);
          // Slight coordinated pincer offset so the 3 Shrikes slash through adjacent lanes of the shoal!
          _tmpTargetPos
            .copy(targetShoal.center)
            .addScaledVector(targetShoal.avgVel, leadT)
            .addScaledVector(leader.right, sr.slot.lat * 0.45)
            .addScaledVector(leader.up, sr.slot.vert * 0.45);
          _tmpSteer.subVectors(_tmpTargetPos, sr.pos);

          // Intercept check (< 20m)
          if (distToCenter < 20 && pack.state === STATE_LUNGE) {
            pack.state = STATE_STRIKE;
            pack.stateTimer = 0;
            for (let k = 0; k < pack.members.length; k++) {
              pack.members[k].strikeFlash = 1.0;
            }
            this._triggerShoalStarburst(targetShoal, sr.pos, 50);
            if (sr.presence > 0.22) {
              this._spawnStunFlash(sr.pos, 1.35, biome, targetShoal.type, sr.vel);
              const dCamSq = rx * rx + ry * ry + rz * rz;
              if (dCamSq < 680 * 680 && dCamSq < closestStrikeDistSq) {
                closestStrikeDistSq = dCamSq;
                huntStrikeEvent = { pos: sr.pos.clone(), intensity: 1.08 };
              }
            }
          }
        } else if (pack.state === STATE_STRIKE) {
          desiredSpeed = sr.diveSpeed * 0.90;
          turnRate = 1.52;
          targetLunge = 1.0;
          // Graceful sweeping fan-out break after slicing the shoal
          _tmpSteer
            .copy(sr.dir)
            .multiplyScalar(115)
            .addScaledVector(sr.right, (m === 0 ? 1 : m === 1 ? -1.4 : 1.4) * 35)
            .add(_tmpVecA.set(0, 32, 0));
        } else {
          // STATE_RECOVER: sweeping pull-up & reform
          desiredSpeed = sr.cruiseSpeed * (1.48 - 0.48 * clamp(pack.stateTimer / 3.4, 0, 1));
          turnRate = 1.62;
          targetLunge = 0.3 * (1.0 - clamp(pack.stateTimer / 2.6, 0, 1));
          if (!isWingman) {
            _tmpSteer.copy(sr.dir).multiplyScalar(105).addScaledVector(sr.right, (p === 0 ? 1 : -1) * 62).add(_tmpVecA.set(0, 36, 0));
          } else {
            _tmpBackDir.copy(leader.dir).negate();
            _tmpTargetPos
              .copy(leader.pos)
              .addScaledVector(leader.right, sr.slot.lat)
              .addScaledVector(leader.up, sr.slot.vert)
              .addScaledVector(_tmpBackDir, sr.slot.lag);
            _tmpSteer.subVectors(_tmpTargetPos, sr.pos);
          }
        }

        // Prevent wingman overlap within the pack
        for (let k = 0; k < pack.members.length; k++) {
          if (k === m) continue;
          const sib = pack.members[k];
          _tmpVecA.subVectors(sr.pos, sib.pos);
          const sSq = _tmpVecA.lengthSq();
          if (sSq > 0.1 && sSq < 18 * 18) {
            const sDist = Math.sqrt(sSq);
            _tmpSteer.addScaledVector(_tmpVecA, ((18 - sDist) / sDist) * 14.0);
          }
        }

        safeNormalizeVec(_tmpSteer, sr.dir.x, sr.dir.y, sr.dir.z);
        const prevX = sr.dir.x;
        const prevY = sr.dir.y;
        const prevZ = sr.dir.z;

        sr.dir.lerp(_tmpSteer, 1.0 - Math.exp(-safeDt * turnRate));
        safeNormalizeVec(sr.dir, prevX, prevY, prevZ);

        const dDirX = (sr.dir.x - prevX) / safeDt;
        const dDirY = (sr.dir.y - prevY) / safeDt;
        const dDirZ = (sr.dir.z - prevZ) / safeDt;
        const rawTurn = dDirX * sr.right.x + dDirY * sr.right.y + dDirZ * sr.right.z;

        sr.bankAngle += (clamp(-rawTurn * 0.85, -1.25, 1.25) - sr.bankAngle) * Math.min(1, safeDt * 4.0);
        sr.lungeFactor += (targetLunge - sr.lungeFactor) * Math.min(1, safeDt * 4.2);

        const currSpd = sr.vel.length();
        const nextSpd = currSpd + (desiredSpeed - currSpd) * Math.min(1, safeDt * (pack.state === STATE_LUNGE ? 2.6 : 1.6));
        sr.vel.copy(sr.dir).multiplyScalar(nextSpd);
        sr.pos.addScaledVector(sr.vel, safeDt);

        setOrientedQuat(_tmpQuat, sr.dir, sr.bankAngle, sr.right, sr.up);
        sr.mesh.position.copy(sr.pos);
        sr.mesh.quaternion.copy(_tmpQuat);
        const smoothPresence = smoothstep(0.0, 0.14, combinedFade);
        const renderScale = sr.baseScale * smoothPresence * (0.18 + 0.82 * combinedFade);
        sr.mesh.scale.setScalar(Math.max(0.0001, renderScale));

        const speedNorm = clamp((nextSpd - 28) / 62, 0, 1);
        const bu = sr.bodyMat.uniforms;
        bu.uSpeedNorm.value = speedNorm;
        bu.uLungeFactor.value = sr.lungeFactor;
        bu.uStrikeFlash.value = sr.strikeFlash;
        bu.uBankAngle.value = sr.bankAngle;
        bu.uSonarExcite.value = sr.sonarExcite;
        bu.uScaleFade.value = sr.edgeFade;
        bu.uBiomePresence.value = sr.presence;

        // Twin Razor Wingtip Ionized Vapor Ribbons attached accurately to flexed crescent wingtips!
        sr.trailMat.uniforms.uScaleFade.value = sr.edgeFade;
        sr.trailMat.uniforms.uBiomePresence.value = sr.presence;
        _tmpBackDir.copy(sr.dir).negate();
        const tipSpan = renderScale * (1.10 - sr.lungeFactor * 0.14);
        const tipAft = renderScale * (0.18 + sr.lungeFactor * 0.34);
        _tmpWingTipL.copy(sr.pos).addScaledVector(sr.right, -tipSpan).addScaledVector(_tmpBackDir, tipAft);
        _tmpWingTipR.copy(sr.pos).addScaledVector(sr.right, tipSpan).addScaledVector(_tmpBackDir, tipAft);

        const ribbonEnergy = 0.42 + sr.lungeFactor * 1.45 + sr.strikeFlash * 1.40 + sr.sonarExcite * 0.60;
        const ribbonWidth = 0.78 + sr.lungeFactor * 0.65 + sr.strikeFlash * 0.45;
        sr.trailL.pushSample(_tmpWingTipL, sr.right, sr.up, ribbonEnergy, ribbonWidth, safeDt, 0.036);
        sr.trailR.pushSample(_tmpWingTipR, sr.right, sr.up, ribbonEnergy, ribbonWidth, safeDt, 0.036);

        if (isVisible && rx * rx + ry * ry + rz * rz < 580 * 580) {
          nearbyBioCount++;
        }
      }
    }

    // 6. UPDATE ACTIVE BIOLOGICAL BIO-STATIC SHIMMERS (gentle wake drift + soft 0.58s dissolve)
    for (let i = 0; i < this.stunFlashes.length; i++) {
      const sf = this.stunFlashes[i];
      if (sf.life >= 1.0) continue;
      sf.life += safeDt / sf.duration;
      if (sf.life >= 1.0) {
        sf.life = 1.0;
        sf.mesh.visible = false;
        continue;
      }
      const easeOut = 1.0 - Math.pow(1.0 - sf.life, 2.2);
      sf.pos.addScaledVector(sf.driftVel, safeDt * (1.0 - sf.life * 0.65));
      sf.mesh.position.copy(sf.pos);
      sf.mesh.scale.setScalar(3.5 + (sf.maxRadius - 3.5) * easeOut);
      // Serene organic wake drift rotation
      sf.mesh.rotation.y += safeDt * 0.20;
      sf.mesh.rotation.z += safeDt * 0.12;
      sf.mat.uniforms.uLife.value = sf.life;
      sf.mat.uniforms.uIntensity.value = sf.intensity;
    }

    // 7. CONTINUOUS FORWARD-HEMISPHERE HUNT DIRECTOR (Strict No-Pop Guarantee!)
    // Only stages an OFF-SCREEN predator/shoal when NO visible hunter is already cruising in front of the player!
    this._stageTimer += safeDt;
    if (this._stageTimer > 6.5) {
      this._stageTimer = 0;
      let hasForwardPredator = false;

      for (let i = 0; i < this.combDragons.length; i++) {
        const d = this.combDragons[i];
        if (d.presence < 0.22) continue;
        _tmpVecA.subVectors(d.pos, camPos);
        const dist = _tmpVecA.length();
        const fwdDot = dist > 1 ? _tmpVecA.dot(this._camForward) / dist : 1;
        if (dist < 260 || (dist < 560 && fwdDot > 0.08)) {
          hasForwardPredator = true;
          break;
        }
      }
      if (!hasForwardPredator) {
        for (let i = 0; i < this.stormShrikes.length; i++) {
          const sr = this.stormShrikes[i];
          if (sr.presence < 0.22) continue;
          _tmpVecA.subVectors(sr.pos, camPos);
          const dist = _tmpVecA.length();
          const fwdDot = dist > 1 ? _tmpVecA.dot(this._camForward) / dist : 1;
          if (dist < 260 || (dist < 560 && fwdDot > 0.08)) {
            hasForwardPredator = true;
            break;
          }
        }
      }

      if (!hasForwardPredator) {
        this._stageForwardHunt(camPos, this._camForward, false);
      }
    }

    return {
      nearbyBioCount,
      activeHuntCount,
      huntStrikeEvent,
    };
  }

  dispose() {
    this._disposed = true;
    for (let s = 0; s < this.shoals.length; s++) {
      this.shoals[s].mat.dispose();
    }
    for (let i = 0; i < this.geometries.preyShoals.length; i++) {
      this.geometries.preyShoals[i].dispose();
    }
    this.geometries.combDragon.dispose();
    this.geometries.stormShrike.dispose();
    this.geometries.stunFlash.dispose();
    for (let i = 0; i < this.combDragons.length; i++) {
      this.combDragons[i].bodyMat.dispose();
      this.combDragons[i].trailMat.dispose();
      this.combDragons[i].trail.dispose();
    }
    for (let i = 0; i < this.stormShrikes.length; i++) {
      this.stormShrikes[i].bodyMat.dispose();
      this.stormShrikes[i].trailMat.dispose();
      this.stormShrikes[i].trailL.dispose();
      this.stormShrikes[i].trailR.dispose();
    }
    for (let i = 0; i < this.stunFlashes.length; i++) {
      this.stunFlashes[i].mat.dispose();
    }
    for (let i = 0; i < this._ownedTextures.length; i++) {
      this._ownedTextures[i].dispose();
    }
    this._ownedTextures.length = 0;
    this.scene.remove(this.root);
  }
}

const _tmpFlashTint = new THREE.Color();
