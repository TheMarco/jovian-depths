import * as THREE from 'three';

/**
 * Colossal Jovian Mesocyclone Tornado / Vortex Funnel System (`src/world/vortexStorms.js`)
 * - 4 monumental bent-spine Jovian tornado funnels (640m–920m tall) bridging infinite cloud decks
 *   inside a seamless 1600m 3D toroidal space (NO top, NO bottom).
 * - Each funnel uses 3 nested concentric translucent curl-smoke shells (inner brooding core, mid
 *   spiraling sheared smoke sheath, outer tattered suction-vortex mist tendrils + sweeping top anvil
 *   collar & churning lower inflow skirt) with strong grazing view-normal fade, curl-eroded tattered
 *   silhouettes, and irregular top/bottom cloud-finger dissolution -> ZERO geometric cone/tube edges!
 * - 1,440 GPU-instanced swirling vortex vapor clumps whipping rapidly upward along each funnel's exact
 *   curved logarithmic spiral in a single draw call.
 * - Real Rankine-vortex cyclonic swirl + vertical updraft turbulence via `sampleWindForce(worldPos, outForce)`.
 * - 10-biome adaptive appearance & internal supercell sheet-lightning flashes, calibrated for the
 *   HalfFloat WebGL2 HDR pipeline + Apple Metal NaN safety.
 */

const TORUS_SIZE = 1600.0;
const HALF_TORUS = TORUS_SIZE * 0.5;
const VORTEX_COUNT = 4;
const CLUMPS_PER_VORTEX = 360;
const TOTAL_CLUMPS = VORTEX_COUNT * CLUMPS_PER_VORTEX;

// 11-biome affinity weights for vortex storm presence (0..10)
// Colossal in Great Red Cyclone (1), Obsidian Supercell (6), Crimson Squall (8);
// Iconic distant Jupiter scale anchor in Ammonia Citadels (0), Amber Abyss (5), & Cosmos Twilight Canyon (10);
// Fades gently away in serene Turquoise Ice Stratosphere (3) & Sulfur Aurora Belt (4).
const BIOME_VORTEX_AFFINITY = new Float32Array([
  0.64, // 0 Ammonia Citadels
  1.22, // 1 Great Red Cyclone
  0.42, // 2 Rose-Gold Alpenglow
  0.07, // 3 Turquoise Ice Stratosphere
  0.10, // 4 Sulfur Aurora Belt
  0.86, // 5 Amber Abyssal Soup
  1.30, // 6 Obsidian Supercell
  0.58, // 7 Emerald Phosphine Depths
  1.26, // 8 Crimson Plasma Squall
  0.54, // 9 Crystal Diamond Rain
  0.60, // 10 Cosmos Twilight Canyon
]);

// Initial configurations for the 4 infinite-torus Jovian mesocyclone funnels.
// Vortex 0 is framed ~555m off-center right in the opening Ammonia Citadels vista (never blocking hero Floaters!).
const VORTEX_SPECS = [
  {
    initPos: [175, 18, -530],
    height: 780,
    waistRadius: 27,
    topFlare: 165,
    bottomFlare: 118,
    swayAmp: 36,
    spinDir: 1.0,
    spinSpeed: 1.05,
    seed: 0.17,
    driftVel: [9.5, 0.4, -3.2],
  },
  {
    initPos: [-540, -55, -720],
    height: 920,
    waistRadius: 37,
    topFlare: 215,
    bottomFlare: 158,
    swayAmp: 48,
    spinDir: -1.0,
    spinSpeed: 0.92,
    seed: 0.43,
    driftVel: [-7.5, -0.6, 5.4],
  },
  {
    initPos: [610, 115, 430],
    height: 660,
    waistRadius: 21,
    topFlare: 138,
    bottomFlare: 96,
    swayAmp: 42,
    spinDir: 1.0,
    spinSpeed: 1.24,
    seed: 0.71,
    driftVel: [11.0, 0.8, 4.1],
  },
  {
    initPos: [-470, 210, 580],
    height: 840,
    waistRadius: 32,
    topFlare: 188,
    bottomFlare: 136,
    swayAmp: 44,
    spinDir: -1.0,
    spinSpeed: 1.0,
    seed: 0.89,
    driftVel: [-8.8, -0.5, -6.2],
  },
];

// Deterministic PRNG for instanced spiral vapor clumps
function mulberry32(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wrapCoord(val, camVal) {
  let d = val - camVal;
  d = ((((d + HALF_TORUS) % TORUS_SIZE) + TORUS_SIZE) % TORUS_SIZE) - HALF_TORUS;
  return camVal + d;
}

// Shared CPU/GLSL S-curve spine offset (exact match with VORTEX_SHELL_VERT & CLUMP_VERT!)
function evalSpineOffsetCPU(v, elapsed, seed, spinSpeed, swayAmp, outX, outZ) {
  const sPhase = v * 4.2 - elapsed * 0.36 * spinSpeed + seed * 6.283185;
  const midEnv = 0.28 + 0.72 * Math.sin(v * Math.PI);
  const sx =
    (Math.sin(sPhase) * midEnv + 0.42 * Math.cos(v * 2.3 + elapsed * 0.21 + seed * 4.1)) * swayAmp;
  const sz =
    (Math.cos(sPhase * 0.86 + 1.15) * midEnv +
      0.42 * Math.sin(v * 2.05 - elapsed * 0.19 + seed * 3.7)) *
    swayAmp;
  outX[0] = sx;
  outZ[0] = sz;
}

function evalFunnelRadiusCPU(v, waistR, topFlare, bottomFlare) {
  const tTop = Math.min(1, Math.max(0, (v - 0.56) / 0.44));
  const topCurve = tTop * tTop * (3 - 2 * tTop);
  const tBot = 1.0 - Math.min(1, Math.max(0, v / 0.30));
  const botCurve = tBot * tBot * (3 - 2 * tBot);
  const waistWave = 1.0 + 0.14 * Math.sin(v * 9.4);
  return waistR * waistWave + topFlare * topCurve * topCurve + bottomFlare * botCurve * botCurve;
}

// Builds unit parametric open-ended cylinder: position = (cos(theta), v in [0..1], sin(theta))
function createUnitFunnelGeometry(radialSegs = 44, heightSegs = 42) {
  const vertCount = (radialSegs + 1) * (heightSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = [];

  let pPtr = 0;
  let uPtr = 0;
  for (let iy = 0; iy <= heightSegs; iy++) {
    const v = iy / heightSegs;
    for (let ix = 0; ix <= radialSegs; ix++) {
      const u = ix / radialSegs;
      const theta = u * Math.PI * 2.0;
      positions[pPtr++] = Math.cos(theta);
      positions[pPtr++] = v;
      positions[pPtr++] = Math.sin(theta);
      uvs[uPtr++] = u;
      uvs[uPtr++] = v;
    }
  }

  const stride = radialSegs + 1;
  for (let iy = 0; iy < heightSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      // Counter-clockwise outward-facing winding (+X at theta = 0) for FrontSide nested shells
      indices.push(a, d, b);
      indices.push(a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

// ============================================================================
// GLSL3 Shaders — 1. 3-Shell Concentric Turbulent Curl-Smoke Tornado Funnels
// ============================================================================
const VORTEX_SHELL_VERT = /* glsl */ `
precision highp float;
precision highp sampler3D;

uniform sampler3D uCurlTex;
uniform sampler3D uDetailTex;

uniform float uTime;
uniform float uHeight;
uniform float uWaistRadius;
uniform float uTopFlare;
uniform float uBottomFlare;
uniform float uSwayAmp;
uniform float uSpinDir;
uniform float uSpinSpeed;
uniform float uSeed;
uniform float uShellLayer;   // 0.0 = inner core, 1.0 = mid sheath, 2.0 = outer ragged tendrils
uniform float uRadiusMult;   // 0.56 / 1.0 / 1.46
uniform float uTurbulence;
uniform vec3 uVortexCenter;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec2 vUv;
out float vRadiusNorm;
out float vBulgeCue;

const float PI = 3.14159265359;

vec2 evalSpine(float v) {
  float sPhase = v * 4.2 - uTime * (0.36 * uSpinSpeed) + uSeed * 6.283185;
  float midEnv = 0.28 + 0.72 * sin(v * PI);
  float sx = (sin(sPhase) * midEnv + 0.42 * cos(v * 2.3 + uTime * 0.21 + uSeed * 4.1)) * uSwayAmp;
  float sz = (cos(sPhase * 0.86 + 1.15) * midEnv + 0.42 * sin(v * 2.05 - uTime * 0.19 + uSeed * 3.7)) * uSwayAmp;
  return vec2(sx, sz);
}

float evalRadius(float v) {
  float topT = smoothstep(0.56, 1.0, v);
  float botT = 1.0 - smoothstep(0.0, 0.30, v);
  float waistWave = 1.0 + 0.14 * sin(v * 9.4 - uTime * 0.9 * uSpinSpeed + uSeed * 8.0);
  // Outer mist shell flares even wider at upper anvil & lower inflow skirt!
  float collarBoost = 1.0 + uShellLayer * 0.16 * (topT + botT);
  float r = uWaistRadius * waistWave
          + uTopFlare * (topT * topT)
          + uBottomFlare * (botT * botT);
  return r * uRadiusMult * collarBoost;
}

void main() {
  float v = clamp(uv.y, 0.0, 1.0);
  float theta = uv.x * 6.2831853;

  // Twist geometry smoothly along height & time so smoke ridges spiral dynamically upward
  float twist = theta + v * 3.2 * uSpinDir;
  vec3 radial = vec3(cos(twist), 0.0, sin(twist));

  vec2 spine = evalSpine(v);
  vec2 spineUp = evalSpine(min(1.0, v + 0.015));
  vec2 spineDn = evalSpine(max(0.0, v - 0.015));
  float dv = max(0.005, min(1.0, v + 0.015) - max(0.0, v - 0.015));

  float r = evalRadius(v);
  float rUp = evalRadius(min(1.0, v + 0.015));
  float rDn = evalRadius(max(0.0, v - 0.015));
  float drDy = (rUp - rDn) / (dv * uHeight);

  // Local un-displaced point on curved trumpet surface
  float localY = (v - 0.5) * uHeight;
  vec3 basePos = vec3(spine.x, localY, spine.y) + radial * r;

  // True 3D curl-smoke vertex bulging breaks up any circular tube silhouette!
  float swirlPhase = uTime * (0.48 * uSpinSpeed);
  vec3 sampleCoord = (basePos + uVortexCenter) * 0.0046
                   + vec3(swirlPhase * 0.25 * uSpinDir, -swirlPhase * 0.62, -swirlPhase * 0.18 * uSpinDir);
  vec3 curlVec = (textureLod(uCurlTex, sampleCoord, 0.0).rgb - 0.5) * 2.0;
  float ridgeBulge = textureLod(uDetailTex, sampleCoord * 1.45, 0.0).a;

  float dispScale = r * (0.20 + 0.14 * uShellLayer) * clamp(uTurbulence, 0.5, 1.8);
  vec3 displacedLocal = basePos
                      + radial * ((ridgeBulge - 0.42) * dispScale * 1.15)
                      + curlVec * (dispScale * 0.52);

  // Tangent-aligned smooth surface normal (captures trumpet flare + S-curve bend accurately for grazing fade!)
  vec3 spineTangent = normalize(vec3(
    (spineUp.x - spineDn.x),
    dv * uHeight,
    (spineUp.y - spineDn.y)
  ));
  vec3 ringTangent = vec3(-radial.z, 0.0, radial.x);
  vec3 surfaceTangentY = normalize(spineTangent + radial * drDy);
  vec3 surfNormal = normalize(cross(surfaceTangentY, ringTangent));
  // Ensure outward-facing normal
  if (dot(surfNormal, radial) < 0.0) surfNormal = -surfNormal;

  vec3 worldPos = uVortexCenter + displacedLocal;
  vWorldPos = worldPos;
  vWorldNormal = normalize(surfNormal + curlVec * 0.22);
  vUv = uv;
  vRadiusNorm = clamp(r / max(1.0, uWaistRadius + uTopFlare), 0.0, 1.0);
  vBulgeCue = ridgeBulge;

  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

const VORTEX_SHELL_FRAG = /* glsl */ `
precision highp float;
precision highp sampler3D;

uniform sampler3D uShapeTex;
uniform sampler3D uDetailTex;
uniform sampler3D uCurlTex;
uniform sampler2D uVaporAlbedo;
uniform sampler2D uVaporNormal;

uniform float uTime;
uniform float uSpinDir;
uniform float uSpinSpeed;
uniform float uSeed;
uniform float uShellLayer; // 0 = inner core, 1 = mid sheath, 2 = outer wispy tendrils
uniform float uVisibility;
uniform float uStormIntensity;
uniform float uTurbulence;
uniform float uInternalFlash;
uniform vec3 uVortexCenter;
uniform float uHeight;

uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uCloudLit;
uniform vec3 uCloudMid;
uniform vec3 uCloudShadow;
uniform vec3 uAmbientTop;
uniform vec3 uAmbientBottom;
uniform vec3 uFogColor;
uniform vec3 uSkyHorizon;
uniform vec3 uAuroraColorA;
uniform float uAuroraStrength;
uniform vec3 uAccentColor;
uniform vec3 uLightningColor;

uniform vec4 uLightningPos[4];
uniform vec3 uLightningCol[4];

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec2 vUv;
in float vRadiusNorm;
in float vBulgeCue;

layout(location = 0) out vec4 fragColor;

void main() {
  if (uVisibility <= 0.004) discard;

  vec3 toCam = cameraPosition - vWorldPos;
  float camDist = max(length(toCam), 1.0);
  vec3 viewDir = toCam / camDist;

  // Smooth dissolution when flying directly inside/through the funnel wall (no hard clipping!)
  float nearFade = smoothstep(26.0, 92.0, camDist);
  float farFade = 1.0 - smoothstep(690.0, 880.0, camDist);
  if (nearFade * farFade <= 0.002) discard;

  // 1. MANDATORY Strong Grazing View-Normal Edge Fade (eliminates any cylinder/cone silhouette line!)
  vec3 N = normalize(vWorldNormal);
  float ndotv = abs(dot(N, viewDir));
  float edgeExp = mix(1.75, 2.35, uShellLayer * 0.5);
  float grazingFade = pow(max(1e-5, ndotv), edgeExp);

  // 2. Violent Upward-Spiraling Curl-Advected 3D Smoke Coordinates (pure 3D world-wrapped — zero UV seam!)
  float v = vUv.y;
  vec3 rel = vWorldPos - uVortexCenter;
  float swirlAngle = v * (6.8 + uShellLayer * 2.2) * uSpinDir - uTime * (1.15 * uSpinSpeed) * uSpinDir;
  float cs = cos(swirlAngle);
  float sn = sin(swirlAngle);
  vec3 rotRel = vec3(
    rel.x * cs - rel.z * sn,
    rel.y - uTime * (46.0 + 18.0 * uShellLayer) * uSpinSpeed,
    rel.x * sn + rel.z * cs
  );

  float turbScale = clamp(uTurbulence, 0.5, 1.9);
  vec3 curlUvw = rotRel * (0.0072 * turbScale) + vec3(uSeed * 3.1, -uTime * 0.18, uSeed * 5.7);
  vec4 curlSample = texture(uCurlTex, curlUvw);
  vec3 curlVec = (curlSample.rgb - 0.5) * 2.0;
  float vort = curlSample.a;

  // Sheared upward spiral smoke bands (shapeTex.g = ridged smoke, detailTex.g/b/a = wisps + creases!)
  vec3 pSmoke1 = rotRel + curlVec * (22.0 + 14.0 * uShellLayer) * turbScale;
  vec4 sh = texture(uShapeTex, vec3(pSmoke1.x * 0.0052, pSmoke1.y * 0.0034, pSmoke1.z * 0.0052));
  vec4 det1 = texture(uDetailTex, pSmoke1 * (0.0145 * turbScale) + vec3(0.0, -uTime * 0.34, 0.0));
  vec4 det2 = texture(uDetailTex, (pSmoke1 + curlVec * 10.0) * (0.032 * turbScale) + vec3(0.0, -uTime * 0.58, 0.0));

  // Combine turbulent billowing smoke body + diagonal sheared streaks + fine shredded wisps
  float billowSmoke = sh.g * 0.44 + det1.g * 0.28 + det1.a * 0.28;
  float wispThreads = det2.b * 0.52 + det2.g * 0.30 + det2.a * 0.18;
  float rawSmoke = mix(billowSmoke, wispThreads * 0.58 + billowSmoke * 0.42, clamp(uShellLayer * 0.48 + (1.0 - ndotv) * 0.45, 0.0, 0.92));

  // Diagonal vortex striations wrapping tightly around the funnel waist + subtle Scenario silky vapor filaments!
  float spiralBand = 0.5 + 0.5 * sin(v * 26.0 + (sh.a - 0.5) * 6.5 - uTime * (2.6 * uSpinSpeed));
  vec2 vaporUv = vec2(
    vUv.x * 3.0 + v * 1.4 * uSpinDir - uTime * (0.14 * uSpinSpeed) * uSpinDir,
    v * 4.5 - uTime * (0.22 * uSpinSpeed)
  ) + curlVec.xz * 0.14;
  float vaporFibers = texture(uVaporAlbedo, vaporUv).r;
  vec3 vaporN = texture(uVaporNormal, vaporUv).xyz * 2.0 - 1.0;
  rawSmoke = clamp(rawSmoke * (0.76 + 0.34 * spiralBand + 0.14 * vort) * mix(1.0, 0.74 + 0.54 * vaporFibers, 0.30), 0.0, 1.15);

  // 3. Irregular Cloud-Finger Top & Bottom Dissolution (seamless merge into infinite cloud decks!)
  float vPerturbed = v + (sh.g - 0.5) * 0.13 + (det1.g - 0.5) * 0.07;
  float vertFade = smoothstep(0.02, 0.22, vPerturbed) * (1.0 - smoothstep(0.76, 0.98, vPerturbed));

  // 4. Curl-Eroded Tattered Silhouette Alpha (zero smooth grey tube — pure swirling smoke!)
  float threshold = mix(0.20, 0.42, uShellLayer * 0.5) + (1.0 - grazingFade) * 0.36;
  float smokeMask = smoothstep(threshold, threshold + 0.40, rawSmoke);
  float layerDensity = uShellLayer < 0.5 ? 0.86 : (uShellLayer < 1.5 ? 0.66 : 0.42);
  float alpha = smokeMask * grazingFade * vertFade * layerDensity * nearFade * farFade * uVisibility;
  alpha = clamp(alpha, 0.0, 0.90);
  if (alpha <= 0.004) discard;

  // 5. Photoreal Volumetric Smoke Lighting:
  //    - 1-tap directional micro-smoke relief + subtle silky vapor-normal perturbation carves wind-combed ridges!
  vec3 sunOffRel = pSmoke1 + uSunDir * 14.0;
  float dSunTap = texture(uDetailTex, sunOffRel * (0.0145 * turbScale) + vec3(0.0, -uTime * 0.34, 0.0)).g;
  float microSlope = clamp((rawSmoke - dSunTap) * 2.4 + (vaporFibers - 0.55) * 0.42, -0.35, 1.0);

  vec3 tangXRaw = cross(vec3(0.0, 1.0, 0.0), N);
  float tangLenSq = dot(tangXRaw, tangXRaw);
  vec3 tangX = tangLenSq > 1e-5 ? tangXRaw * inversesqrt(tangLenSq) : vec3(1.0, 0.0, 0.0);
  vec3 tangY = normalize(cross(N, tangX));
  vec3 Nsilky = normalize(N + (tangX * vaporN.x + tangY * vaporN.y) * 0.32);

  float sunWrap = clamp(dot(Nsilky, uSunDir) * 0.58 + 0.42, 0.0, 1.0);
  float litFactor = clamp(sunWrap * (0.68 + 0.52 * max(0.0, microSlope)) * (1.0 - 0.28 * (1.0 - uShellLayer * 0.5)), 0.0, 1.25);

  // Backlit silver-lining scatter along thin wispy tornado rims facing the sun!
  float cosSun = dot(-viewDir, uSunDir);
  float silverRim = (1.0 - ndotv) * smoothstep(0.05, 0.45, rawSmoke) * pow(max(1e-5, cosSun), 6.0) * (0.55 + 0.55 * uShellLayer);

  // Rich saturated Jovian cloud shading (inner core broods darker, outer wisps catch warm/icy light!)
  vec3 coreDark = mix(uCloudShadow * 1.15, uCloudMid * 0.52, 0.34);
  vec3 midTone = mix(uCloudMid, uCloudLit, clamp(litFactor * 0.72 + v * 0.22 + vBulgeCue * 0.14, 0.0, 1.0));
  vec3 smokeAlbedo = mix(coreDark, midTone, clamp(litFactor * 0.82 + uShellLayer * 0.16, 0.0, 1.0));

  vec3 directSun = uSunColor * (litFactor * 0.58 + silverRim * 0.95) * (1.0 - uStormIntensity * 0.32);
  vec3 ambient = mix(uAmbientBottom, uAmbientTop, clamp(v * 0.75 + 0.18, 0.0, 1.0)) * (0.52 + 0.48 * det1.a);
  if (uAuroraStrength > 0.02) {
    ambient += uAuroraColorA * (0.20 * uAuroraStrength * v);
  }

  vec3 color = smokeAlbedo * (directSun + ambient);

  // 6. Internal Supercell Sheet-Lightning Glow + Active Superbolt Illumination!
  //    Lights the inner tornado core & crevices dramatically from within!
  if (uInternalFlash > 0.005) {
    float coreMask = (1.0 - uShellLayer * 0.35) * smoothstep(0.15, 0.82, v) * (1.0 - smoothstep(0.65, 0.95, v));
    float creaseGlow = 0.35 + 0.95 * (1.0 - det1.a);
    color += uLightningColor * (uInternalFlash * coreMask * creaseGlow * 2.1);
  }
  for (int l = 0; l < 4; l++) {
    float lInt = uLightningPos[l].w;
    if (lInt > 0.02) {
      vec3 toBolt = uLightningPos[l].xyz - vWorldPos;
      float d2 = dot(toBolt, toBolt);
      float atten = min(lInt, 22.0) * 0.06 / (1.0 + d2 * 0.000018);
      color += uLightningCol[l] * atten * (0.45 + 0.55 * smokeAlbedo);
    }
  }

  // 7. Smooth Atmospheric Aerial Perspective Integration into Distant Jovian Sky/Fog
  float aerialMix = 1.0 - exp(-camDist * 0.00145);
  vec3 aerialCol = mix(uFogColor * 0.82, uSkyHorizon * 0.78, 0.38);
  color = mix(color, aerialCol, clamp(aerialMix * 0.68, 0.0, 0.72));

  // Metal HalfFloat NaN/Inf protection
  if (any(isnan(color)) || any(isinf(color))) color = uFogColor * 0.5;
  color = clamp(color, vec3(0.0), vec3(28.0));

  fragColor = vec4(color, alpha);
}
`;

// ============================================================================
// GLSL3 Shaders — 2. 1,440 GPU-Instanced Swirling Vortex Vapor Clumps / Tendrils
// Single draw call — whips vapor clouds rapidly upward along each curved spiral!
// ============================================================================
const CLUMP_VERT = /* glsl */ `
precision highp float;

in vec4 aVortexData;  // x: vortexIdx (0..3), y: heightPhase (0..1), z: anglePhase (0..2PI), w: radialOffset (0.75..1.65)
in vec4 aClumpStyle;  // x: baseSize, y: speedMult, z: stretch, w: seed

uniform float uTime;
uniform vec4 uVortexPosHeight[4];  // xyz: center, w: height
uniform vec4 uVortexRadii[4];      // x: waist, y: topFlare, z: bottomFlare, w: swayAmp
uniform vec4 uVortexMotion[4];     // x: spinDir, y: spinSpeed, z: seed, w: visibility

out vec2 vUv;
out float vAlpha;
out float vSeed;
out float vHeightNorm;
out float vCamDist;
out float vVortexIdx;
out vec3 vWorldPos;

const float PI = 3.14159265359;

void main() {
  int idx = int(clamp(aVortexData.x + 0.5, 0.0, 3.0));
  vec4 posH = idx == 0 ? uVortexPosHeight[0] : (idx == 1 ? uVortexPosHeight[1] : (idx == 2 ? uVortexPosHeight[2] : uVortexPosHeight[3]));
  vec4 radS = idx == 0 ? uVortexRadii[0] : (idx == 1 ? uVortexRadii[1] : (idx == 2 ? uVortexRadii[2] : uVortexRadii[3]));
  vec4 motV = idx == 0 ? uVortexMotion[0] : (idx == 1 ? uVortexMotion[1] : (idx == 2 ? uVortexMotion[2] : uVortexMotion[3]));

  float vis = motV.w;
  if (vis <= 0.005) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vAlpha = 0.0;
    return;
  }

  float height = posH.w;
  float waistR = radS.x;
  float topFlare = radS.y;
  float botFlare = radS.z;
  float swayAmp = radS.w;
  float spinDir = motV.x;
  float spinSpeed = motV.y;
  float vSeed = motV.z;

  // Continuous upward spiral recycling along [0..1] height
  float v = fract(aVortexData.y + uTime * (0.068 * spinSpeed * aClumpStyle.y));
  float topT = smoothstep(0.56, 1.0, v);
  float botT = 1.0 - smoothstep(0.0, 0.30, v);

  // Exact matching S-curve spine at altitude v
  float sPhase = v * 4.2 - uTime * (0.36 * spinSpeed) + vSeed * 6.283185;
  float midEnv = 0.28 + 0.72 * sin(v * PI);
  float sx = (sin(sPhase) * midEnv + 0.42 * cos(v * 2.3 + uTime * 0.21 + vSeed * 4.1)) * swayAmp;
  float sz = (cos(sPhase * 0.86 + 1.15) * midEnv + 0.42 * sin(v * 2.05 - uTime * 0.19 + vSeed * 3.7)) * swayAmp;

  // Tightening logarithmic spiral: spins much faster at the tight waist than in the wide anvil collar!
  float rBase = waistR * (1.0 + 0.14 * sin(v * 9.4)) + topFlare * (topT * topT) + botFlare * (botT * botT);
  float orbitR = rBase * aVortexData.w;
  float angSpeed = (1.65 + 1.45 / max(0.35, orbitR / max(10.0, waistR))) * spinSpeed * aClumpStyle.y;
  float theta = aVortexData.z + (uTime * angSpeed + v * 5.8) * spinDir;

  vec3 centerPos = posH.xyz + vec3(
    sx + cos(theta) * orbitR,
    (v - 0.5) * height,
    sz + sin(theta) * orbitR
  );

  vec3 toCam = cameraPosition - centerPos;
  float camDist = max(length(toCam), 1.0);
  vec3 viewDir = toCam / camDist;

  // Vertex-cull behind-camera vortex vapor clumps before Retina rasterization
  float viewZ = (viewMatrix * vec4(centerPos, 1.0)).z;
  if (viewZ > 42.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vAlpha = 0.0;
    return;
  }

  // Tangential spiral motion vector stretches clumps into whipping curved smoke wisps!
  vec3 tangentDir = normalize(vec3(-sin(theta) * spinDir, 0.28, cos(theta) * spinDir));
  vec3 sideRaw = cross(tangentDir, viewDir);
  float sLen2 = dot(sideRaw, sideRaw);
  vec3 sideDir = sLen2 > 1e-5
    ? sideRaw * inversesqrt(sLen2)
    : normalize(cross(abs(viewDir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), viewDir));
  vec3 billTangent = normalize(cross(viewDir, sideDir));

  float collarScale = 1.0 + 1.35 * (topT + botT);
  float halfH = aClumpStyle.x * collarScale;
  float halfW = halfH * aClumpStyle.z;

  vec3 worldPos = centerPos
    + billTangent * (position.x * 2.0 * halfW)
    + sideDir * (position.y * 2.0 * halfH);

  float vertEnv = smoothstep(0.0, 0.14, v) * (1.0 - smoothstep(0.84, 1.0, v));
  float nearFade = smoothstep(16.0, 62.0, camDist);
  float farFade = 1.0 - smoothstep(660.0, 860.0, camDist);

  vUv = position.xy * 2.0; // [-1..1]
  vAlpha = vis * vertEnv * nearFade * farFade;
  vSeed = aClumpStyle.w;
  vHeightNorm = v;
  vCamDist = camDist;
  vVortexIdx = aVortexData.x;
  vWorldPos = worldPos;

  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

const CLUMP_FRAG = /* glsl */ `
precision highp float;
precision highp sampler3D;

uniform sampler3D uDetailTex;
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uCloudLit;
uniform vec3 uCloudMid;
uniform vec3 uCloudShadow;
uniform vec3 uAmbientTop;
uniform vec3 uAmbientBottom;
uniform vec3 uFogColor;
uniform vec3 uSkyHorizon;
uniform vec3 uLightningColor;
uniform float uStormIntensity;
uniform vec4 uInternalFlashes; // x,y,z,w = per-vortex core flash

in vec2 vUv;
in float vAlpha;
in float vSeed;
in float vHeightNorm;
in float vCamDist;
in float vVortexIdx;
in vec3 vWorldPos;

layout(location = 0) out vec4 fragColor;

void main() {
  if (vAlpha <= 0.004) discard;

  // Curl-warped tattered smoke silhouette (ZERO oval/quad card border!)
  vec3 nCoord = vec3(vUv.x * 0.42 + vSeed * 4.3, vUv.y * 0.42 - uTime * 0.24, vSeed * 7.1 + uTime * 0.09);
  vec4 det = texture(uDetailTex, nCoord);
  vec2 warpUv = vUv + (det.gb - 0.5) * 0.52;
  float r = length(warpUv);
  if (r >= 1.0) discard;

  float radialMask = 1.0 - smoothstep(0.18, 0.96, r);
  float smokeTex = det.g * 0.46 + det.b * 0.34 + det.a * 0.20;
  float wispShape = radialMask * smoothstep(0.24, 0.82, smokeTex + radialMask * 0.28);
  float alpha = clamp(wispShape * vAlpha * 0.34, 0.0, 0.58);
  if (alpha <= 0.004) discard;

  // Sun-relief lighting + backlit wispy silver edge
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float cosSun = dot(-viewDir, uSunDir);
  float forwardScatter = pow(max(1e-5, cosSun), 5.0) * 0.65;
  float sunCue = clamp(0.42 + 0.38 * smokeTex + 0.20 * vHeightNorm, 0.0, 1.0);

  vec3 albedo = mix(uCloudShadow * 1.35, mix(uCloudMid, uCloudLit, sunCue), 0.52 + 0.48 * det.a);
  vec3 sunLit = uSunColor * (0.28 + 0.32 * sunCue + forwardScatter) * (1.0 - uStormIntensity * 0.35);
  vec3 ambLit = mix(uAmbientBottom, uAmbientTop, vHeightNorm) * 0.62;
  vec3 col = albedo * (sunLit + ambLit);

  // Subtle internal vortex core lightning glow on nearby clumps
  int idx = int(clamp(vVortexIdx + 0.5, 0.0, 3.0));
  float flash = idx == 0 ? uInternalFlashes.x : (idx == 1 ? uInternalFlashes.y : (idx == 2 ? uInternalFlashes.z : uInternalFlashes.w));
  if (flash > 0.01) {
    col += uLightningColor * (flash * 0.95 * (0.4 + 0.6 * smokeTex));
  }

  // Smooth aerial perspective blend
  float aerialMix = 1.0 - exp(-vCamDist * 0.00145);
  col = mix(col, mix(uFogColor * 0.82, uSkyHorizon * 0.78, 0.38), clamp(aerialMix * 0.68, 0.0, 0.72));

  if (any(isnan(col)) || any(isinf(col))) col = uFogColor * 0.5;
  col = clamp(col, vec3(0.0), vec3(24.0));

  fragColor = vec4(col, alpha);
}
`;

function createNeutralVaporTex(r, g, b, a, colorSpace) {
  const data = new Uint8Array([r, g, b, a]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.colorSpace = colorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class VortexStormSystem {
  constructor(scene, cloudTextures = {}, textureLoader = null) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'JovianVortexStorms';
    this.scene.add(this.group);

    this._shapeTex = cloudTextures.shapeTex || null;
    this._detailTex = cloudTextures.detailTex || null;
    this._curlTex = cloudTextures.curlTex || null;
    this._vaporFallbackAlbedo = createNeutralVaporTex(186, 184, 180, 255, THREE.SRGBColorSpace);
    this._vaporFallbackNormal = createNeutralVaporTex(128, 128, 255, 255, THREE.NoColorSpace);
    this._vaporAlbedoTex = this._vaporFallbackAlbedo;
    this._vaporNormalTex = this._vaporFallbackNormal;
    this._ownedVaporTex = [];
    this._lastElapsed = 0;

    this._spineX = [0];
    this._spineZ = [0];
    this._tmpRight = new THREE.Vector3();
    this._tmpUp = new THREE.Vector3();
    this._tmpFwd = new THREE.Vector3();
    this._worldUp = new THREE.Vector3(0, 1, 0);

    this.funnelGeo = createUnitFunnelGeometry(44, 42);
    this.shellMaterials = [];
    this.vortices = [];

    const shellDefs = [
      { layer: 0.0, radiusMult: 0.56, renderOrder: 8 }, // Inner brooding core
      { layer: 1.0, radiusMult: 1.00, renderOrder: 8 }, // Mid spiraling smoke sheath
      { layer: 2.0, radiusMult: 1.46, renderOrder: 9 }, // Outer ragged tendrils & anvil collars
    ];

    for (let i = 0; i < VORTEX_COUNT; i++) {
      const spec = VORTEX_SPECS[i];
      const vObj = {
        id: i,
        pos: new THREE.Vector3(spec.initPos[0], spec.initPos[1], spec.initPos[2]),
        height: spec.height,
        waistRadius: spec.waistRadius,
        topFlare: spec.topFlare,
        bottomFlare: spec.bottomFlare,
        swayAmp: spec.swayAmp,
        spinDir: spec.spinDir,
        spinSpeed: spec.spinSpeed,
        seed: spec.seed,
        driftVel: new THREE.Vector3(spec.driftVel[0], spec.driftVel[1], spec.driftVel[2]),
        visibility: 0.0,
        showcaseBoost: 0.0,
        internalFlash: 0.0,
        nextFlashTime: 2.5 + i * 2.1,
        meshes: [],
        materials: [],
      };

      for (const sDef of shellDefs) {
        const mat = new THREE.ShaderMaterial({
          glslVersion: THREE.GLSL3,
          vertexShader: VORTEX_SHELL_VERT,
          fragmentShader: VORTEX_SHELL_FRAG,
          transparent: true,
          depthWrite: false,
          depthTest: true,
          side: THREE.FrontSide,
          blending: THREE.NormalBlending,
          uniforms: {
            uShapeTex: { value: this._shapeTex },
            uDetailTex: { value: this._detailTex },
            uCurlTex: { value: this._curlTex },
            uVaporAlbedo: { value: this._vaporAlbedoTex },
            uVaporNormal: { value: this._vaporNormalTex },

            uTime: { value: 0 },
            uHeight: { value: spec.height },
            uWaistRadius: { value: spec.waistRadius },
            uTopFlare: { value: spec.topFlare },
            uBottomFlare: { value: spec.bottomFlare },
            uSwayAmp: { value: spec.swayAmp },
            uSpinDir: { value: spec.spinDir },
            uSpinSpeed: { value: spec.spinSpeed },
            uSeed: { value: spec.seed },
            uShellLayer: { value: sDef.layer },
            uRadiusMult: { value: sDef.radiusMult },
            uTurbulence: { value: 1.0 },
            uVisibility: { value: 0.0 },
            uStormIntensity: { value: 0.45 },
            uInternalFlash: { value: 0.0 },
            uVortexCenter: { value: vObj.pos.clone() },

            uSunDir: { value: new THREE.Vector3(0.36, 0.42, -0.83) },
            uSunColor: { value: new THREE.Color(1, 0.9, 0.7) },
            uCloudLit: { value: new THREE.Color(0xfbedd4) },
            uCloudMid: { value: new THREE.Color(0xb06c3e) },
            uCloudShadow: { value: new THREE.Color(0x36241c) },
            uAmbientTop: { value: new THREE.Color(0x64aaf0) },
            uAmbientBottom: { value: new THREE.Color(0x6c3a1d) },
            uFogColor: { value: new THREE.Color(0x8d6c4d) },
            uSkyHorizon: { value: new THREE.Color(0xe3bd88) },
            uAuroraColorA: { value: new THREE.Color(0x12ffb8) },
            uAuroraStrength: { value: 0.0 },
            uAccentColor: { value: new THREE.Color(0xffd28c) },
            uLightningColor: { value: new THREE.Color(0x9ce0ff) },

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
          },
        });

        const mesh = new THREE.Mesh(this.funnelGeo, mat);
        mesh.frustumCulled = false;
        mesh.renderOrder = sDef.renderOrder;
        this.group.add(mesh);

        vObj.meshes.push(mesh);
        vObj.materials.push(mat);
        this.shellMaterials.push(mat);
      }

      this.vortices.push(vObj);
    }

    // 1,440 GPU-Instanced Swirling Vortex Vapor Clumps (single draw call!)
    this._initSwirlingClumps();

    // Non-blocking async load of subtle Scenario silky vapor micro-textures (1x1 neutral fallback until ready)
    this._loadVaporMicroTextures(textureLoader);
  }

  _loadVaporMicroTextures(textureLoader) {
    if (typeof Image === 'undefined') return;
    const loader = textureLoader || new THREE.TextureLoader();

    const applyTex = (uniformKey, tex, colorSpace) => {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.colorSpace = colorSpace;
      tex.needsUpdate = true;
      this._ownedVaporTex.push(tex);
      if (uniformKey === 'uVaporAlbedo') this._vaporAlbedoTex = tex;
      else this._vaporNormalTex = tex;
      for (const mat of this.shellMaterials) {
        mat.uniforms[uniformKey].value = tex;
      }
    };

    loader.load(
      '/assets/textures/vapor-albedo.webp',
      (tex) => applyTex('uVaporAlbedo', tex, THREE.SRGBColorSpace),
      undefined,
      () => {}
    );
    loader.load(
      '/assets/textures/vapor-normal.avif',
      (tex) => applyTex('uVaporNormal', tex, THREE.NoColorSpace),
      undefined,
      () => {}
    );
  }

  _initSwirlingClumps() {
    const baseQuad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = baseQuad.index;
    geo.attributes.position = baseQuad.attributes.position;
    geo.attributes.uv = baseQuad.attributes.uv;
    baseQuad.dispose();

    const aVortexData = new Float32Array(TOTAL_CLUMPS * 4);
    const aClumpStyle = new Float32Array(TOTAL_CLUMPS * 4);
    const rng = mulberry32(42197);

    let p = 0;
    for (let vIdx = 0; vIdx < VORTEX_COUNT; vIdx++) {
      for (let k = 0; k < CLUMPS_PER_VORTEX; k++) {
        const hPhase = rng();
        const aPhase = rng() * Math.PI * 2.0;
        // Concentrate vapor clumps tightly around waist sheath + wide billowing scatter in anvil/inflow skirts
        const rOff = 0.72 + Math.pow(rng(), 1.35) * 1.12;
        const size = 14.0 + rng() * 26.0;
        const speedMult = 0.72 + rng() * 0.68;
        const stretch = 1.45 + rng() * 1.35;
        const seed = rng();

        aVortexData[p] = vIdx;
        aVortexData[p + 1] = hPhase;
        aVortexData[p + 2] = aPhase;
        aVortexData[p + 3] = rOff;

        aClumpStyle[p] = size;
        aClumpStyle[p + 1] = speedMult;
        aClumpStyle[p + 2] = stretch;
        aClumpStyle[p + 3] = seed;
        p += 4;
      }
    }

    geo.setAttribute('aVortexData', new THREE.InstancedBufferAttribute(aVortexData, 4));
    geo.setAttribute('aClumpStyle', new THREE.InstancedBufferAttribute(aClumpStyle, 4));
    geo.instanceCount = TOTAL_CLUMPS;

    this.clumpGeo = geo;
    this.clumpMaterial = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: CLUMP_VERT,
      fragmentShader: CLUMP_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      uniforms: {
        uDetailTex: { value: this._detailTex },
        uTime: { value: 0 },
        uVortexPosHeight: {
          value: this.vortices.map((v) => new THREE.Vector4(v.pos.x, v.pos.y, v.pos.z, v.height)),
        },
        uVortexRadii: {
          value: this.vortices.map(
            (v) => new THREE.Vector4(v.waistRadius, v.topFlare, v.bottomFlare, v.swayAmp)
          ),
        },
        uVortexMotion: {
          value: this.vortices.map(
            (v) => new THREE.Vector4(v.spinDir, v.spinSpeed, v.seed, 0.0)
          ),
        },
        uSunDir: { value: new THREE.Vector3(0.36, 0.42, -0.83) },
        uSunColor: { value: new THREE.Color(1, 0.9, 0.7) },
        uCloudLit: { value: new THREE.Color(0xfbedd4) },
        uCloudMid: { value: new THREE.Color(0xb06c3e) },
        uCloudShadow: { value: new THREE.Color(0x36241c) },
        uAmbientTop: { value: new THREE.Color(0x64aaf0) },
        uAmbientBottom: { value: new THREE.Color(0x6c3a1d) },
        uFogColor: { value: new THREE.Color(0x8d6c4d) },
        uSkyHorizon: { value: new THREE.Color(0xe3bd88) },
        uLightningColor: { value: new THREE.Color(0x9ce0ff) },
        uStormIntensity: { value: 0.45 },
        uInternalFlashes: { value: new THREE.Vector4(0, 0, 0, 0) },
      },
    });

    this.clumpMesh = new THREE.Mesh(this.clumpGeo, this.clumpMaterial);
    this.clumpMesh.frustumCulled = false;
    this.clumpMesh.renderOrder = 9;
    this.group.add(this.clumpMesh);
  }

  _computeBiomeAffinity(biome) {
    if (biome && biome.weights && biome.weights.length >= BIOME_VORTEX_AFFINITY.length) {
      let sum = 0;
      for (let i = 0; i < BIOME_VORTEX_AFFINITY.length; i++) {
        sum += biome.weights[i] * BIOME_VORTEX_AFFINITY[i];
      }
      return sum;
    }
    const domId = biome?.dominant?.id ?? 0;
    return BIOME_VORTEX_AFFINITY[domId] ?? 0.65;
  }

  /**
   * Stages a towering mesocyclone funnel dramatically ~400m–450m ahead of the camera
   * (slightly off-center for monumental framing and immediate QA / Director showcase!).
   */
  spawnShowcaseVortex(cameraPos, forwardDir) {
    this._tmpFwd.copy(forwardDir || { x: 0, y: 0, z: -1 });
    if (this._tmpFwd.lengthSq() < 1e-5) this._tmpFwd.set(0, 0, -1);
    this._tmpFwd.normalize();

    this._tmpRight.crossVectors(this._tmpFwd, this._worldUp);
    if (this._tmpRight.lengthSq() < 1e-4) this._tmpRight.set(1, 0, 0);
    this._tmpRight.normalize();
    this._tmpUp.crossVectors(this._tmpRight, this._tmpFwd).normalize();

    // Pick vortex 0 so showcase funnel is crisp, tall, and dramatic
    const v = this.vortices[0];
    const dist = 415.0;
    const sideOffset = 58.0;
    v.pos
      .copy(cameraPos)
      .addScaledVector(this._tmpFwd, dist)
      .addScaledVector(this._tmpRight, sideOffset)
      .addScaledVector(this._tmpUp, 12.0);
    v.showcaseBoost = 1.0;
    v.internalFlash = 1.15;
    v.nextFlashTime = this._lastElapsed + 1.8;
    return v.pos.clone();
  }

  // Hold each funnel in place when the flight origin wraps.
  shiftOrigin(delta) {
    for (const vortex of this.vortices) vortex.pos.add(delta);
  }

  update(
    dt,
    elapsed,
    cameraPos,
    biome,
    stormIntensity = 0.45,
    windMultiplier = 1.0,
    fxMultiplier = 1.0,
    activeBolts = [],
    frontNear = () => 1
  ) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.0005), 0.08);
    this._lastElapsed = elapsed;

    const fxScale = Math.min(2.0, Math.max(0.0, fxMultiplier ?? 1.0));
    const windScale = Math.min(2.5, Math.max(0.2, windMultiplier ?? 1.0));
    const biomeAff = this._computeBiomeAffinity(biome);
    const stormBoost = 0.62 + 0.55 * Math.min(1.0, Math.max(0.0, stormIntensity));
    const baseVis = Math.min(1.15, biomeAff * stormBoost * (0.45 + 0.55 * fxScale));
    const turbVal = Math.min(2.0, Math.max(0.45, (biome?.wispCurl ?? 1.0) * (0.75 + 0.35 * stormIntensity)));

    let nearestDist = 9999.0;
    let peakIntensity = 0.0;
    let activeCount = 0;

    const cu = this.clumpMaterial.uniforms;
    cu.uTime.value = elapsed;
    cu.uSunDir.value.copy(biome.sunDir);
    cu.uSunColor.value.copy(biome.sunColor);
    cu.uCloudLit.value.copy(biome.cloudLit);
    cu.uCloudMid.value.copy(biome.cloudMid);
    cu.uCloudShadow.value.copy(biome.cloudShadow);
    cu.uAmbientTop.value.copy(biome.ambientTop);
    cu.uAmbientBottom.value.copy(biome.ambientBottom);
    cu.uFogColor.value.copy(biome.fogColor);
    cu.uSkyHorizon.value.copy(biome.skyHorizon);
    if (biome.lightningColor) cu.uLightningColor.value.copy(biome.lightningColor);
    cu.uStormIntensity.value = stormIntensity;

    const flashVec = cu.uInternalFlashes.value;

    for (let i = 0; i < VORTEX_COUNT; i++) {
      const v = this.vortices[i];

      // Slow organic atmospheric drift + seamless 1600m 3D toroidal wrapping around player
      v.pos.x += v.driftVel.x * windScale * safeDt;
      v.pos.y += v.driftVel.y * windScale * safeDt;
      v.pos.z += v.driftVel.z * windScale * safeDt;

      v.pos.x = wrapCoord(v.pos.x, cameraPos.x);
      v.pos.y = wrapCoord(v.pos.y, cameraPos.y);
      v.pos.z = wrapCoord(v.pos.z, cameraPos.z);

      // Gentle decay of manual showcase boost (keeps showcase funnel vivid for ~18s)
      if (v.showcaseBoost > 0.001) {
        v.showcaseBoost = Math.max(0, v.showcaseBoost - safeDt * 0.045);
      }

      // Smooth fade near 1600m wrap box boundaries so toroidal respawn is invisible
      const dx = v.pos.x - cameraPos.x;
      const dy = v.pos.y - cameraPos.y;
      const dz = v.pos.z - cameraPos.z;
      const maxAxis = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz));
      const boxFade = 1.0 - THREE.MathUtils.smoothstep(maxAxis, HALF_TORUS * 0.78, HALF_TORUS * 0.98);

      // Secondary vortices thin out gently in calmer biomes while Vortex 0 remains the dramatic anchor
      const slotWeight = i === 0 ? 1.0 : i === 1 ? 0.92 : 0.78;
      const targetVis =
        fxScale <= 0.01
          ? 0.0
          // A funnel hangs from a front. Out in the open only a summoned one stands.
          : Math.min(1.0, Math.max(baseVis * slotWeight * frontNear(v.pos), v.showcaseBoost * 0.95)) * boxFade;

      v.visibility += (targetVis - v.visibility) * (1.0 - Math.exp(-safeDt * 1.8));

      // Periodic subtle internal sheet-lightning pulses inside supercell & cyclone funnel cores
      v.internalFlash *= Math.exp(-safeDt * 5.2);
      if (elapsed >= v.nextFlashTime && v.visibility > 0.25 && (stormIntensity > 0.35 || v.showcaseBoost > 0.2)) {
        v.internalFlash = (0.55 + Math.random() * 0.85) * (0.45 + 0.55 * stormIntensity);
        const interval = Math.max(1.4, 7.5 - stormIntensity * 4.8);
        v.nextFlashTime = elapsed + interval * (0.55 + Math.random() * 0.9);
      }

      const horizDist = Math.hypot(dx, dz);
      if (v.visibility > 0.06) {
        activeCount++;
        const approxDist = Math.hypot(dx, dy * 0.45, dz);
        if (approxDist < nearestDist) nearestDist = approxDist;
        const prox = Math.max(0, 1.0 - horizDist / 360.0);
        peakIntensity = Math.max(peakIntensity, prox * v.visibility * (0.65 + 0.35 * stormIntensity));
      }

      // Sync instanced clump uniforms
      cu.uVortexPosHeight.value[i].set(v.pos.x, v.pos.y, v.pos.z, v.height);
      cu.uVortexMotion.value[i].set(v.spinDir, v.spinSpeed * (0.65 + 0.35 * windScale), v.seed, v.visibility);
      if (i === 0) flashVec.x = v.internalFlash;
      else if (i === 1) flashVec.y = v.internalFlash;
      else if (i === 2) flashVec.z = v.internalFlash;
      else flashVec.w = v.internalFlash;

      // Sync all 3 nested shell materials for this vortex
      const showMesh = v.visibility > 0.008;
      for (let s = 0; s < v.meshes.length; s++) {
        v.meshes[s].visible = showMesh;
        if (!showMesh) continue;

        const u = v.materials[s].uniforms;
        u.uTime.value = elapsed;
        u.uSpinSpeed.value = v.spinSpeed * (0.65 + 0.35 * windScale);
        u.uTurbulence.value = turbVal;
        u.uVisibility.value = v.visibility;
        u.uStormIntensity.value = stormIntensity;
        u.uInternalFlash.value = v.internalFlash;
        u.uVortexCenter.value.copy(v.pos);

        u.uSunDir.value.copy(biome.sunDir);
        u.uSunColor.value.copy(biome.sunColor);
        u.uCloudLit.value.copy(biome.cloudLit);
        u.uCloudMid.value.copy(biome.cloudMid);
        u.uCloudShadow.value.copy(biome.cloudShadow);
        u.uAmbientTop.value.copy(biome.ambientTop);
        u.uAmbientBottom.value.copy(biome.ambientBottom);
        u.uFogColor.value.copy(biome.fogColor);
        u.uSkyHorizon.value.copy(biome.skyHorizon);
        if (biome.auroraColorA) u.uAuroraColorA.value.copy(biome.auroraColorA);
        u.uAuroraStrength.value = biome.auroraStrength ?? 0.0;
        if (biome.accentColor) u.uAccentColor.value.copy(biome.accentColor);
        if (biome.lightningColor) u.uLightningColor.value.copy(biome.lightningColor);

        for (let l = 0; l < 4; l++) {
          const bolt = activeBolts?.[l];
          if (bolt && bolt.intensity > 0.02) {
            u.uLightningPos.value[l].set(bolt.pos.x, bolt.pos.y, bolt.pos.z, bolt.intensity);
            u.uLightningCol.value[l].copy(bolt.color);
          } else {
            u.uLightningPos.value[l].set(0, 0, 0, 0);
          }
        }
      }
    }

    this.clumpMesh.visible = activeCount > 0 && fxScale > 0.01;

    return {
      nearestVortexDist: nearestDist,
      vortexIntensity: peakIntensity,
      activeVortexCount: activeCount,
    };
  }

  /**
   * Computes tangible Rankine-vortex tangential cyclonic swirl + vertical updraft +
   * subtle turbulent buffeting force on the player probe when flying within ~280m of a funnel.
   */
  sampleWindForce(worldPos, outForce = new THREE.Vector3()) {
    outForce.set(0, 0, 0);
    const elapsed = this._lastElapsed;
    const maxRadius = 290.0;

    for (let i = 0; i < VORTEX_COUNT; i++) {
      const v = this.vortices[i];
      if (v.visibility < 0.06) continue;

      const halfH = v.height * 0.5;
      const dy = worldPos.y - v.pos.y;
      if (Math.abs(dy) > halfH * 1.15) continue;

      const vNorm = Math.min(1, Math.max(0, (dy + halfH) / v.height));
      evalSpineOffsetCPU(vNorm, elapsed, v.seed, v.spinSpeed, v.swayAmp, this._spineX, this._spineZ);

      const cx = v.pos.x + this._spineX[0];
      const cz = v.pos.z + this._spineZ[0];
      const dx = worldPos.x - cx;
      const dz = worldPos.z - cz;
      const rSq = dx * dx + dz * dz;
      if (rSq >= maxRadius * maxRadius) continue;

      const r = Math.sqrt(Math.max(rSq, 1.0));
      const invR = 1.0 / r;
      const rx = dx * invR;
      const rz = dz * invR;

      // Local funnel wall radius at player's altitude
      const wallR = evalFunnelRadiusCPU(vNorm, v.waistRadius, v.topFlare, v.bottomFlare);
      const peakR = Math.max(48.0, wallR * 1.35);

      // Smooth Rankine radial velocity profile: rises smoothly from calm eye to fierce eyewall, tapers to 0 at 290m
      const outerFalloff = 1.0 - THREE.MathUtils.smoothstep(r, peakR * 0.8, maxRadius);
      const innerRamp = THREE.MathUtils.smoothstep(r, 8.0, peakR);
      const vertFade =
        THREE.MathUtils.smoothstep(vNorm, 0.0, 0.14) *
        (1.0 - THREE.MathUtils.smoothstep(vNorm, 0.86, 1.0));
      const strength = outerFalloff * (0.28 + 0.72 * innerRamp) * vertFade * v.visibility;

      // Tangential cyclonic swirl around the funnel
      const tangMag = 52.0 * strength * v.spinSpeed;
      const tx = -rz * v.spinDir;
      const tz = rx * v.spinDir;

      // Subtle inward suction outside eyewall, gentle outward push near core so player never gets stuck!
      const radialPull = r > wallR * 1.1 ? -10.5 * strength : 8.5 * strength;

      // Thrilling vertical updraft + turbulent eddy gusts
      const updraft = (22.0 + 9.0 * Math.sin(elapsed * 2.7 + v.seed * 11.0)) * strength;

      outForce.x += tx * tangMag + rx * radialPull;
      outForce.y += updraft;
      outForce.z += tz * tangMag + rz * radialPull;
    }

    // Clamp total cyclonic force safely so flight remains exhilarating & fully controllable
    const lenSq = outForce.lengthSq();
    const maxForce = 72.0;
    if (lenSq > maxForce * maxForce) {
      outForce.multiplyScalar(maxForce / Math.sqrt(lenSq));
    }
    return outForce;
  }

  dispose() {
    this.funnelGeo.dispose();
    this.clumpGeo.dispose();
    this.clumpMaterial.dispose();
    for (const mat of this.shellMaterials) {
      mat.dispose();
    }
    this._vaporFallbackAlbedo.dispose();
    this._vaporFallbackNormal.dispose();
    for (const tex of this._ownedVaporTex) {
      tex.dispose();
    }
    this.scene.remove(this.group);
  }
}
