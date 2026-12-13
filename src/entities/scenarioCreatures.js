import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

import { helixCrown, ionLattice, fluxSpire } from './alienForms.js';
import { ColonyResponse } from './colonyResponse.js';

// Three procedural lifeforms and the Galileo descent probe share the same
// atmospheric scattering, sonar response and floating-origin coordinates.
const WRAP_SIZE = 1600;
const HALF_WRAP = WRAP_SIZE * 0.5;
const TWO_PI = Math.PI * 2;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function wrapAxis(delta) {
  return (((delta + HALF_WRAP) % WRAP_SIZE) + WRAP_SIZE) % WRAP_SIZE - HALF_WRAP;
}

function computeEdgeFade(dx, dy, dz) {
  const maxAxis = Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / HALF_WRAP;
  const radial = Math.sqrt(dx * dx + dy * dy + dz * dz) / (HALF_WRAP * 1.12);
  const axisFade = 1.0 - smoothstep(0.75, 0.985, maxAxis);
  const radFade = 1.0 - smoothstep(0.78, 0.99, radial);
  return axisFade * radFade;
}

// ============================================================================
// Local-space animation and atmospheric shading for MeshStandardMaterial.
const SC_VERT_UNIFORMS = /* glsl */ `
uniform float uScTime;
uniform float uScPhase;
uniform float uScStorm;
uniform float uScSonarExcite;
uniform vec4 uScImpulse;
uniform vec3 uScGust;
attribute vec3 aTissue;
varying vec3 vScTissue;
varying vec3 vScWorldPos;
varying vec3 vScWorldNormal;
varying vec3 vScLocalPos;
`;

const SC_VERT_WORLD_OUT = /* glsl */ `
vec4 scWorldPos = modelMatrix * vec4(transformed, 1.0);
vScWorldPos = scWorldPos.xyz;
vScWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
vScLocalPos = position;
`;

// A contraction travels around the braid rather than scaling the entire ring.
// Evaluate in rest space so pigment and filaments stay attached through a turn.
const CROWN_MOTION = /* glsl */ `
  float scCycle = uScTime * (0.78 + 0.13 * sin(uScPhase * 3.1)) + uScPhase;
  float scSpin = uScPhase + 0.036 * uScTime + 0.12 * sin(scCycle * 0.7);
  mat2 scTurn = mat2(cos(scSpin), sin(scSpin), -sin(scSpin), cos(scSpin));
  float a = atan(position.y, position.x);
  float drive = 2.0 * a - scCycle + 0.48 * sin(3.0 * a + uScPhase);
  float wave = cos(drive);
  float systole = 0.25 * (1.0 + wave) * (1.0 + wave);
  float loose = aTissue.x;
  float breath = sin(scCycle - aTissue.z - 1.7 * loose);
  float growth = 0.055 * sin(3.0 * a + uScPhase) + 0.016 * cos(7.0 * a - 2.0 * uScPhase);
  float radius = length(position.xy);
  float recoil = uScImpulse.w;
  float squeeze = (0.092 + 0.052 * uScSonarExcite) * systole;
  vec3 scP = position;
  scP.xy *= 1.0 + growth - squeeze - recoil * (0.055 + 0.15 * loose)
    + 0.05 * loose * breath + 0.027 * sin(scCycle * 0.77);
  scP.z += radius * (0.091 * sin(a + scCycle * 0.68) + 0.054 * wave)
    + loose * (0.033 * breath + 0.009 * sin(5.0 * a + scCycle * 2.2 - loose));
  objectNormal.xy -= objectNormal.z * (position.xy / max(radius, 0.01))
    * (0.11 * wave + loose * 0.33 * breath);
  scP.xy = scTurn * scP.xy;
  objectNormal.xy = scTurn * objectNormal.xy;
  vScTissue = vec3(loose, aTissue.y, smoothstep(0.35, 1.0, cos(drive + 0.63)));
`;

// The suspended sac beats before the shell. Only the lip of each valve
// puckers, leaving the common boundaries of the twenty chambers watertight.
const LATTICE_MOTION = /* glsl */ `
  float cycle = uScTime * (1.42 + 0.21 * cos(uScPhase)) + uScPhase;
  vec3 offset = position - vec3(-0.035, 0.034, 0.018);
  float radius = length(offset);
  float sac = 1.0 - smoothstep(0.11, 0.24, radius);
  float beat = smoothstep(-0.34, 1.0, sin(cycle - 6.0 * radius));
  float valve = sin(0.74 * cycle - aTissue.z + 3.2 * position.y);
  float strain = (0.09 * valve - 0.14 * uScImpulse.w) * aTissue.x;
  float swell = 0.14 * sac * beat + 0.038 * sin(cycle - radius * 9.0)
    + 0.076 * sin(dot(position, vec3(6.0, 4.0, -5.0)) + uScPhase);
  vec3 scP = position + offset * (swell + strain);
  scP.y -= offset.y * (sac * 0.19 * beat + strain * 0.66);
  float twist = 0.21 * sin(0.37 * cycle) + position.y * 0.45 * sin(0.68 * cycle) + strain;
  mat2 turn = mat2(cos(twist), sin(twist), -sin(twist), cos(twist));
  scP.xz = turn * scP.xz;
  objectNormal.xz = turn * objectNormal.xz;
  objectNormal.y *= 1.0 + sac * 0.19 * beat + strain * 0.66;
  vScTissue = vec3(aTissue.x, aTissue.y, beat * (0.76 + 0.24 * valve));
`;

// Each spiral unfurls at its own rate. The wave takes time to reach the
// unsupported fringe, while the central column stays in compression.
const SPIRE_MOTION = /* glsl */ `
  float cycle = uScTime * (1.03 + 0.12 * sin(uScPhase)) + uScPhase;
  float edge = aTissue.x;
  float wave = 8.4 * position.y - cycle;
  float lift = sin(wave + aTissue.z - 1.6 * edge);
  float flare = 1.0 + 0.068 * sin(wave) + edge * (0.18 * lift - 0.28 * uScImpulse.w);
  float roll = uScPhase + 0.17 * uScTime + 0.27 * sin(wave * 0.52) + 0.24 * edge * lift;
  mat2 turn = mat2(cos(roll), sin(roll), -sin(roll), cos(roll));
  vec3 scP = position;
  scP.xz = turn * position.xz * flare + vec2(sin(cycle), cos(0.63 * cycle)) * position.y * position.y * 0.23;
  scP.y += 0.044 * edge * lift - 0.045 * position.y * cos(cycle);
  objectNormal.xz = turn * objectNormal.xz / flare;
  objectNormal.y -= dot(objectNormal.xz, scP.xz) * (0.57 * cos(wave) + edge * 1.51 * cos(wave + aTissue.z - 1.6 * edge));
  mat2 lean = mat2(0.92866, -0.37092, 0.37092, 0.92866);
  scP.xy = lean * scP.xy;
  objectNormal.xy = lean * objectNormal.xy;
  vScTissue = vec3(edge, aTissue.y, smoothstep(0.12, 1.0, sin(wave + 0.65)));
`;

const COLONY_DRAG = /* glsl */ `
  // Convert a world-space gust to the rotated, uniformly scaled body's frame.
  vec3 drag = (uScGust + uScImpulse.xyz) * mat3(modelMatrix) / max(0.001, length(modelMatrix[0].xyz));
  transformed = scP + drag * (0.046 * aTissue.x + 0.09 * dot(scP, scP));
`;

const SC_FRAG_HEADER = /* glsl */ `
uniform float uScTime;
uniform float uScPhase;
uniform float uScStorm;
uniform float uScBiolumMult;
uniform float uScSonarExcite;
uniform float uScEdgeFade;
uniform float uScBeaconPulse;
uniform float uScSignal;
uniform vec4 uScImpulse;
varying vec3 vScTissue;
uniform vec3 uScSunDir;
uniform vec3 uScSunColor;
uniform vec3 uScSkyZenith;
uniform vec3 uScSkyHorizon;
uniform vec3 uScAmbientBottom;
uniform vec3 uScFogColor;
uniform float uScHazeAmount;
uniform float uScFogBankDensity;
uniform vec3 uScAccentColor;
uniform vec3 uScAuroraColorA;
uniform float uScAuroraStrength;
uniform vec3 uScSonarOrigin;
uniform float uScSonarRadius;
uniform float uScSonarStrength;

varying vec3 vScWorldPos;
varying vec3 vScWorldNormal;
varying vec3 vScLocalPos;

float scHash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float scNoise3D(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float n000 = scHash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = scHash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = scHash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = scHash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = scHash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = scHash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = scHash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = scHash31(i + vec3(1.0, 1.0, 1.0));
  float nx00 = mix(n000, n100, u.x);
  float nx10 = mix(n010, n110, u.x);
  float nx01 = mix(n001, n101, u.x);
  float nx11 = mix(n011, n111, u.x);
  return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
}

float scSafePow(float base, float expVal) {
  return pow(max(1e-5, base), expVal);
}

vec3 scThinFilm(float ph) {
  return 0.52 + 0.48 * cos(6.28318 * (ph + vec3(0.0, 0.33, 0.67)));
}

float scEvalSonar(vec3 wp) {
  if (uScSonarStrength <= 0.004) return 0.0;
  float d = length(wp - uScSonarOrigin);
  float diff = (d - uScSonarRadius) / 38.0;
  float shell = exp(-(diff * diff));
  float trail = exp(-max(0.0, uScSonarRadius - d) * 0.014) * smoothstep(uScSonarRadius + 18.0, uScSonarRadius - 10.0, d);
  return (shell * 1.15 + trail * 0.30) * uScSonarStrength;
}
`;

function buildScFragPost(archetype) {
  let archetypeFx = '';

  if (archetype !== 'probe') {
    const emission = {
      crown: 'vec3(0.016, 1.12, 1.75)',
      lattice: 'vec3(2.05, 0.74, 0.08)',
      spire: 'vec3(1.9, 0.042, 0.54)',
    }[archetype];
    archetypeFx = /* glsl */ `
    // Pigment stays fixed to the tissue. Only a narrow pulse of light travels
    // through it, following the contraction from one end of the colony to the other.
    vec3 tissue = vScLocalPos;
    float pigment = scNoise3D(tissue * vec3(5.6, 3.4, 5.6) + uScPhase);
    float cells = scNoise3D(tissue * 18.0 + pigment * 1.7);
    float fine = scNoise3D(tissue * 84.0 + cells);
    float veil = vScTissue.y;
    float flush = vScTissue.z;
    float path = abs(cells + 0.11 * fine - 0.56);
    float network = 1.0 - smoothstep(0.002, 0.033 + min(0.05, fwidth(path)), path);
    float pore = smoothstep(0.66, 0.91, fine) * smoothstep(0.4, 0.74, pigment);
    float pulse = 0.12 + 0.88 * flush;
    float response = min(1.0, max(scSonarWave, 0.54 * uScSonarExcite) + uScSignal * (0.26 + 0.74 * flush));
    vec3 lumens = mix(${emission}, vec3(0.22, 1.8, 2.35), response);
    float core = ${archetype === 'lattice' ? '1.0 - smoothstep(0.08, 0.23, length(tissue - vec3(-0.035, 0.034, 0.018)))'
      : archetype === 'spire' ? '1.0 - smoothstep(0.015, 0.10, length(tissue.xz))' : '0.0'};
    vec3 film = scThinFilm(0.68 * cells + 0.14 * fine + scNdotV * 0.68 + 0.4);
    float striation = sin(165.0 * tissue.y + 41.0 * tissue.z + 9.0 * cells + 2.0 * fine);
    scCol *= mix(vec3(0.46, 0.52, 0.65), vec3(1.38, 1.07, 0.74), pigment)
      * (0.48 + cells * 0.64 + fine * 0.29 + striation * 0.11);
    scCol += film * scFresnel * (0.04 + 0.15 * fine);
    scCol += uScSkyHorizon * (0.014 + 0.038 * fine) * (1.0 + 0.4 * striation) * pigment;
    float shade = 1.0 - 0.65 * smoothstep(0.0, 2.4, dot(scN, scL) * uScSunColor.r);
    float activity = mix(0.14 + pulse * shade, 0.36 + 0.98 * pulse, response) + 0.44 * uScImpulse.w;
    float capillaries = network * (0.058 + 0.27 * core + 0.15 * veil * flush) + pore * (0.47 + 0.61 * flush);
    float organ = core * (0.18 + 0.68 * cells * cells) * (0.36 + 0.64 * scNdotV);
    scCol += lumens * (capillaries * activity + organ * (0.5 + pulse)
      + veil * (0.02 + 0.19 * vScTissue.x * pulse) * (0.42 + pigment)) * uScBiolumMult;
    // Backscatter through pleats, attenuated by the dense vascular channels.
    float through = smoothstep(-0.18, 0.94, dot(-scV, scL));
    float scatter = (0.014 + 0.48 * veil * veil) * (0.4 + 0.6 * fine) * (1.0 - 0.46 * network);
    scCol += (uScSunColor * vec3(0.85, 0.5, 0.29) * through * scStormDim
      + uScSkyHorizon * 0.22 + lumens * 0.035) * scatter;
    // Sunlight transmitted through the thin ridges on the far side of a fold.
    float edgeLight = scSafePow(1.0 - abs(dot(scN, scV)), 1.55) * smoothstep(-0.1, 0.8, dot(-scV, scL));
    scCol += uScSunColor * vec3(1.2, 0.54, 0.22) * edgeLight * (0.05 + 0.32 * cells) * scStormDim;
    scCol += uScSunColor * scStormDim * scFresnel * (0.04 + 0.27 * cells)
      * smoothstep(-0.6, 0.75, dot(scN, scL));
    `;
  } else {
    // Galileo Descent Probe: analytical Jovian sky/sun metallic reflection + beacon bounce + transponder Sonar shimmer
    archetypeFx = /* glsl */ `
    vec3 scR = reflect(-scV, scN);
    float scReflUp = clamp(scR.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 scEnvRefl = mix(uScAmbientBottom * 0.55, mix(uScSkyHorizon * 0.72, uScSkyZenith * 0.78, smoothstep(0.45, 0.92, scReflUp)), scReflUp);
    vec3 scH = normalize(scL + scV);
    float scMetalGlint = scSafePow(max(dot(scN, scH), 0.0), 72.0) * 0.85;
    // Warm amber / cyan reflection from upper antenna strobe beacon onto top deck
    float scTopDeck = smoothstep(0.05, 0.48, vScLocalPos.y) * smoothstep(-0.1, 0.7, scN.y);
    vec3 scBeaconTint = mix(vec3(1.85, 1.05, 0.28), vec3(0.35, 1.75, 2.15), clamp(uScSonarExcite * 0.9, 0.0, 1.0));
    vec3 scBeaconBounce = scBeaconTint * scTopDeck * uScBeaconPulse * 0.55;
    vec3 scSonarPing = vec3(0.32, 1.65, 2.05) * scFresnel * clamp(scSonarWave * 1.4 + uScSonarExcite * 0.55, 0.0, 1.4) * 0.65;
    scCol += scEnvRefl * (0.14 + 0.48 * scFresnel) + uScSunColor * scMetalGlint * (0.28 + 0.72 * scFresnel) * scStormDim + scBeaconBounce + scSonarPing;
    `;
  }

  return /* glsl */ `
  // Smooth wispy edge dissolution near toroidal 1600m wrap boundary (zero pop-in!)
  if (uScEdgeFade < 0.34) {
    float scDiss = scNoise3D(vScWorldPos * 0.022 + vec3(uScTime * 0.20, -uScTime * 0.10, uScPhase));
    float scThresh = clamp(uScEdgeFade / 0.34, 0.0, 1.0);
    if (scDiss > scThresh * 1.06 - 0.03) discard;
  }

  vec3 scCol = gl_FragColor.rgb;
  vec3 scV = normalize(cameraPosition - vScWorldPos);
  vec3 scN = normalize(vScWorldNormal);
  if (!gl_FrontFacing) scN = -scN;
  vec3 scL = normalize(uScSunDir);
  float scNdotV = max(dot(scN, scV), 0.001);
  float scFresnel = scSafePow(1.0 - scNdotV, 3.2);
  float scSharpEdge = scSafePow(1.0 - scNdotV, 5.0);
  float scStormDim = 1.0 - uScStorm * 0.34;
  float scSonarWave = scEvalSonar(vScWorldPos);

  // Subtle Cosmos chiaroscuro sunlit rim matching volumetric clouds & native fauna
  float scRimDrive = (smoothstep(-0.32, 0.92, dot(-scV, scL)) * 0.72 + smoothstep(-0.18, 0.72, dot(scN, scL)) * 0.52) * scStormDim;
  scCol += uScSunColor * (scFresnel * 0.12 + scSharpEdge * 0.24) * scRimDrive;
  scCol += uScSkyHorizon * scFresnel * 0.09 * smoothstep(-0.3, 0.7, scN.y);
  if (uScAuroraStrength > 0.01) {
    scCol += uScAuroraColorA * (smoothstep(-0.15, 0.85, scN.y) * 0.22 + scFresnel * 0.35) * uScAuroraStrength * 0.42;
  }

  ${archetypeFx}

  // Wavelength-tinted Jovian aerial perspective matching V7 volumetric clouds
  float scDist = length(vScWorldPos - cameraPosition);
  float scFogScale = (0.00028 + uScHazeAmount * 0.00036 + max(0.0, uScFogBankDensity - 0.8) * 0.00016) * ${archetype === 'probe' ? '0.68' : '0.80'};
  vec3 scAerialTrans = exp(-vec3(0.84, 0.98, 1.24) * scFogScale * scDist);
  float scWrapFade = 1.0 - smoothstep(0.10, 0.72, uScEdgeFade);
  float scSunAlign = scSafePow(max(dot(-scV, scL), 0.0), 5.0);
  vec3 scHazeCol = mix(uScFogColor * 0.60, uScSkyHorizon * 0.56, 0.44)
                 + uScSunColor * scSunAlign * 0.07
                 + uScAuroraColorA * uScAuroraStrength * 0.035;
  vec3 scVeiled = scCol * scAerialTrans + scHazeCol * (vec3(1.0) - scAerialTrans);
  scCol = mix(scVeiled, scHazeCol, clamp(scWrapFade * 0.90, 0.0, 0.92));

  gl_FragColor.rgb = clamp(max(scCol, vec3(0.0)), vec3(0.0), vec3(24.0));
  `;
}

// ============================================================================
// PROCEDURAL GALILEO PROBE RIGGING SHADERS (PARACHUTE, RISERS, HDR BEACON)
// ============================================================================

const PROBE_CHUTE_VERT = /* glsl */ `
precision highp float;

uniform float uScTime;
uniform float uScPhase;
uniform float uScStorm;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec2 vUv;
out vec3 vLocalPos;

void main() {
  vUv = uv;
  vec3 pos = position;
  vec3 norm = normal;

  // uv.y: 0 at tattered lower skirt rim -> 1 at apex vent ring
  float skirtFlex = 1.0 - uv.y;
  float skirtSq = skirtFlex * skirtFlex;
  float ang = atan(pos.z, pos.x);
  float gust = 0.35 + uScStorm * 0.75;

  // Aerodynamic billowing canopy inflation pulse + fluttering tattered lower skirt
  float billow = sin(uScTime * 1.15 + uScPhase + ang * 3.0) * 0.028 * sin(uv.y * 3.14159265);
  float flutter = (sin(uScTime * 4.4 + uScPhase + ang * 7.0 - uv.y * 8.0) * 0.024
                + cos(uScTime * 6.8 + ang * 11.0) * 0.012) * skirtSq * gust;

  pos.xz *= 1.0 + billow + flutter;
  pos.y += sin(uScTime * 1.55 + uScPhase + ang * 4.0) * 0.022 * skirtSq;
  // Gentle downwind shear lean above the pinned skirt hem so risers stay locked inside the rim
  pos.x += (0.032 + uScStorm * 0.045) * smoothstep(0.10, 0.95, uv.y) * uv.y;

  vLocalPos = pos;
  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * norm);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const PROBE_CHUTE_FRAG = /* glsl */ `
precision highp float;

uniform float uScTime;
uniform float uScPhase;
uniform float uScStorm;
uniform float uScEdgeFade;
uniform float uScSonarExcite;
uniform vec3 uScSunDir;
uniform vec3 uScSunColor;
uniform vec3 uScSkyHorizon;
uniform vec3 uScAmbientTop;
uniform vec3 uScAmbientBottom;
uniform vec3 uScFogColor;
uniform float uScHazeAmount;
uniform float uScFogBankDensity;
uniform vec3 uScAuroraColorA;
uniform float uScAuroraStrength;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec2 vUv;
in vec3 vLocalPos;

layout(location = 0) out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm2D(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise2D(p);
    p = p * 2.07 + vec2(7.3, 13.1);
    a *= 0.5;
  }
  return v;
}

float safePow(float b, float e) {
  return pow(max(1e-5, b), e);
}

void main() {
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 L = normalize(uScSunDir);

  // Seamless periodic angle for tattered skirt & 16 Dacron radial gores (8 aligned directly with riser tapes!)
  float ang = atan(vLocalPos.z, vLocalPos.x);
  vec2 seamCoord = vec2(cos(ang), sin(ang)) * 3.2;

  // Preserve intact Kevlar load-bearing gore tabs at the 8 riser attachment angles (ang = k * PI / 4),
  // while carving unmistakable scalloped wind-torn notches & shredded ribbons between risers!
  float panelMid = abs(sin(ang * 4.0)); // 0.0 at all 8 riser seams -> 1.0 mid-panel between risers
  float scallop = safePow(panelMid, 1.35);
  float tatterNoise = fbm2D(seamCoord * 1.9 + vec2(0.0, vUv.y * 5.2));
  float frayFine = noise2D(seamCoord * 7.8 + vec2(vUv.y * 18.0, 2.3));
  float notchDepth = 0.015 + scallop * (0.14 + tatterNoise * 0.24) + frayFine * (0.025 + scallop * 0.065);
  float skirtCut = smoothstep(notchDepth, notchDepth + 0.045, vUv.y);
  // Secondary storm-ripped wind tears & jagged holes across the thin mid-panel Dacron
  float stormTear = smoothstep(0.71, 0.80, fbm2D(seamCoord * 2.8 + vec2(4.2, vUv.y * 7.8)))
                  * smoothstep(0.78, 0.16, vUv.y)
                  * smoothstep(0.18, 0.65, panelMid);
  float clothMask = skirtCut * (1.0 - stormTear * 0.95);
  if (clothMask < 0.04) discard;

  // Weathered vintage NASA Galileo Dacron gore striping (16 panels aligned with the 8 radial riser seams!)
  float gorePhase = fract((ang + 3.14159265) / 6.2831853 * 16.0);
  float goreIdx = floor(fract((ang + 3.14159265) / 6.2831853) * 16.0);
  float goreEdge = abs(gorePhase - 0.5) * 2.0;
  float seamTape = smoothstep(0.84, 0.96, goreEdge);
  float isOrangeGore = mod(goreIdx, 2.0);

  vec3 ivoryCloth = vec3(0.68, 0.62, 0.52);
  vec3 nasaOrange = vec3(0.62, 0.24, 0.09);
  vec3 baseCloth = mix(ivoryCloth, nasaOrange, isOrangeGore * 0.72);
  // Subtle storm soot weathering & dark structural radial Kevlar seam tapes
  float weatherStain = fbm2D(seamCoord * 2.1 + vec2(vUv.y * 4.5, 1.2));
  baseCloth *= (0.74 + 0.34 * weatherStain);
  baseCloth = mix(baseCloth, vec3(0.18, 0.14, 0.11), seamTape * 0.58);

  float stormDim = 1.0 - uScStorm * 0.32;
  float wrapDiff = clamp((dot(N, L) + 0.32) / 1.32, 0.0, 1.0);
  vec3 amb = mix(uScAmbientBottom * 0.48, uScAmbientTop * 0.56, N.y * 0.5 + 0.5);

  // Luminous backlit translucent Dacron transmission when sunlight passes through the tattered canopy
  float backLight = safePow(clamp(dot(V, -normalize(L + N * 0.35)), 0.0, 1.0), 2.4);
  vec3 transGlow = mix(vec3(1.15, 0.78, 0.42), vec3(1.25, 0.52, 0.22), isOrangeGore * 0.6)
                 * uScSunColor * (0.14 + backLight * 0.46) * (1.0 - seamTape * 0.7) * stormDim;

  vec3 col = baseCloth * (uScSunColor * wrapDiff * 0.28 * stormDim + amb) + transGlow;
  col += vec3(0.28, 1.45, 1.85) * uScSonarExcite * 0.22;

  // Wavelength-tinted aerial perspective
  float dist = length(vWorldPos - cameraPosition);
  float fogScale = (0.00028 + uScHazeAmount * 0.00036 + max(0.0, uScFogBankDensity - 0.8) * 0.00016) * 0.72;
  vec3 trans = exp(-vec3(0.84, 0.98, 1.24) * fogScale * dist);
  vec3 hazeCol = mix(uScFogColor * 0.60, uScSkyHorizon * 0.56, 0.44) + uScAuroraColorA * uScAuroraStrength * 0.035;
  col = col * trans + hazeCol * (vec3(1.0) - trans);

  // Translucent weathered Dacron alpha (seam tapes slightly denser, frayed edges feather softly)
  float baseAlpha = mix(0.68, 0.88, seamTape) * clothMask * clamp(uScEdgeFade, 0.0, 1.0);
  float alpha = clamp(baseAlpha, 0.0, 0.92);
  if (alpha < 0.01) discard;

  vec3 safeCol = clamp(max(col, vec3(0.0)), vec3(0.0), vec3(24.0));
  fragColor = vec4(safeCol * alpha, alpha);
}
`;

const PROBE_RISER_VERT = /* glsl */ `
precision highp float;

in float aRiserT; // 0 at probe lug -> 1 at canopy skirt

uniform float uScTime;
uniform float uScPhase;
uniform float uScStorm;

out vec3 vWorldPos;
out vec3 vWorldNormal;

void main() {
  vec3 pos = position;
  // Taut mid-span wind bow (strictly pinned at aRiserT=0 and aRiserT=1 so lines stay locked!)
  float midEnv = sin(clamp(aRiserT, 0.0, 1.0) * 3.14159265);
  float hum = sin(uScTime * 3.2 + uScPhase + aRiserT * 6.0) * 0.005 * (0.5 + uScStorm);
  pos.x += hum * midEnv;
  pos.z += cos(uScTime * 2.7 + uScPhase + aRiserT * 5.0) * 0.004 * midEnv;

  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const PROBE_RISER_FRAG = /* glsl */ `
precision highp float;

uniform float uScStorm;
uniform vec3 uScSunDir;
uniform vec3 uScSunColor;
uniform vec3 uScSkyHorizon;
uniform vec3 uScAmbientTop;
uniform vec3 uScFogColor;
uniform float uScHazeAmount;

in vec3 vWorldPos;
in vec3 vWorldNormal;

layout(location = 0) out vec4 fragColor;

void main() {
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uScSunDir);
  vec3 H = normalize(L + V);
  float diff = clamp((dot(N, L) + 0.35) / 1.35, 0.0, 1.0);
  float spec = pow(max(1e-5, max(dot(N, H), 0.0)), 36.0) * 0.55;
  vec3 col = vec3(0.32, 0.29, 0.25) * (uScSunColor * diff * 0.30 * (1.0 - uScStorm * 0.3) + uScAmbientTop * 0.55)
           + uScSunColor * spec * 0.35;

  float dist = length(vWorldPos - cameraPosition);
  vec3 trans = exp(-vec3(0.84, 0.98, 1.24) * (0.00028 + uScHazeAmount * 0.00036) * 0.72 * dist);
  vec3 hazeCol = mix(uScFogColor * 0.60, uScSkyHorizon * 0.56, 0.44);
  col = col * trans + hazeCol * (vec3(1.0) - trans);
  fragColor = vec4(clamp(max(col, vec3(0.0)), vec3(0.0), vec3(24.0)), 1.0);
}
`;

const PROBE_BEACON_VERT = /* glsl */ `
precision highp float;

uniform float uScBeaconPulse;
uniform float uScEdgeFade;

out vec2 vQuadUv;

void main() {
  vQuadUv = uv * 2.0 - 1.0;
  // Camera-facing HDR telemetry strobe billboard anchored directly at the antenna tip
  vec4 centerWorld = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float objScale = length(vec3(modelMatrix[0][0], modelMatrix[0][1], modelMatrix[0][2]));
  float pulseScale = (0.34 + 0.42 * clamp(uScBeaconPulse, 0.0, 1.4)) * clamp(uScEdgeFade, 0.0, 1.0);
  vec4 mvCenter = viewMatrix * centerWorld;
  mvCenter.xy += position.xy * objScale * pulseScale;
  gl_Position = projectionMatrix * mvCenter;
}
`;

const PROBE_BEACON_FRAG = /* glsl */ `
precision highp float;

uniform float uScBeaconPulse;
uniform float uScSonarExcite;
uniform float uScEdgeFade;

in vec2 vQuadUv;

layout(location = 0) out vec4 fragColor;

void main() {
  float r2 = dot(vQuadUv, vQuadUv);
  if (r2 > 1.0) discard;

  float pulse = clamp(uScBeaconPulse, 0.0, 1.4) * clamp(uScEdgeFade, 0.0, 1.0);
  if (pulse < 0.01) discard;

  float core = exp(-r2 * 26.0);
  float halo = exp(-r2 * 5.4) * 0.42;
  // Subtle horizontal anamorphic telemetry lens glint
  float anamorphic = exp(-abs(vQuadUv.y) * 20.0) * exp(-abs(vQuadUv.x) * 3.0) * 0.34;
  float edgeMask = smoothstep(1.0, 0.15, sqrt(max(0.0, r2)));

  // Rhythmic NASA amber-gold strobe shifting into crisp cyan-amber when answering Sonar
  float replyMix = clamp(uScSonarExcite * 0.95, 0.0, 1.0);
  vec3 outerCol = mix(vec3(2.4, 1.08, 0.22), vec3(0.32, 2.05, 2.45), replyMix);
  vec3 coreCol = mix(vec3(3.6, 2.8, 1.9), vec3(2.2, 3.2, 3.6), replyMix);

  vec3 hdr = (coreCol * core * 2.8 + outerCol * (halo + anamorphic) * 1.45) * edgeMask * pulse;
  // Additive HDR output with alpha = 0.0 for HDRPipeline bilateral composite
  fragColor = vec4(clamp(max(hdr, vec3(0.0)), vec3(0.0), vec3(24.0)), 0.0);
}
`;

// ============================================================================
// PROCEDURAL GEOMETRY BUILDERS FOR PROBE PARACHUTE & SUSPENSION RISERS
// ============================================================================

// Shared Galileo drogue canopy dimensions (in normalized 1.0-unit probe local space)
const CHUTE_Y_SKIRT = 1.38;
const CHUTE_Y_APEX = 1.98;
const CHUTE_R_SKIRT = 0.86;
const CHUTE_R_VENT = 0.14;

function createParachuteCanopyGeometry() {
  const radSegs = 64;
  const ringSegs = 16;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let j = 0; j <= ringSegs; j++) {
    const v = j / ringSegs; // 0 skirt -> 1 apex vent
    const domeT = v * Math.PI * 0.5;
    // Slightly flared conical-hemispherical drogue canopy profile
    const rBase = CHUTE_R_VENT + (CHUTE_R_SKIRT - CHUTE_R_VENT) * Math.pow(Math.cos(domeT * 0.88), 0.72);
    const yBase = CHUTE_Y_SKIRT + (CHUTE_Y_APEX - CHUTE_Y_SKIRT) * Math.sin(domeT);

    for (let i = 0; i <= radSegs; i++) {
      const u = i / radSegs;
      const phi = u * TWO_PI;
      // 8 billowed Dacron gore lobes tucked neatly between the 8 radial riser load tapes (phi = k * PI / 4)
      const gorePuff = Math.abs(Math.sin(phi * 4.0)) * 0.038 * Math.sin(v * Math.PI);
      const r = rBase + gorePuff;
      const y = yBase + gorePuff * 0.35;
      positions.push(Math.cos(phi) * r, y, Math.sin(phi) * r);
      uvs.push(u, v);
    }
  }

  const stride = radSegs + 1;
  for (let j = 0; j < ringSegs; j++) {
    for (let i = 0; i < radSegs; i++) {
      const a = j * stride + i;
      indices.push(a, a + 1, a + stride, a + 1, a + stride + 1, a + stride);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  if (geo.boundingSphere) geo.boundingSphere.radius *= 2.2;
  return geo;
}

function createSuspensionRisersGeometry() {
  const positions = [];
  const riserTs = [];
  const indices = [];
  let vCount = 0;

  const addCable = (p0, p1, radius) => {
    const segs = 10;
    const radialSegs = 5;
    const dir = new THREE.Vector3().subVectors(p1, p0).normalize();
    const refUp = Math.abs(dir.x) > 0.85 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    const uVec = new THREE.Vector3().crossVectors(refUp, dir).normalize();
    const vVec = new THREE.Vector3().crossVectors(dir, uVec).normalize();

    const base = vCount;
    for (let j = 0; j <= segs; j++) {
      const t = j / segs;
      const cx = p0.x + (p1.x - p0.x) * t;
      const cy = p0.y + (p1.y - p0.y) * t;
      const cz = p0.z + (p1.z - p0.z) * t;
      for (let i = 0; i <= radialSegs; i++) {
        const ang = (i / radialSegs) * TWO_PI;
        const cs = Math.cos(ang);
        const sn = Math.sin(ang);
        positions.push(
          cx + (uVec.x * cs + vVec.x * sn) * radius,
          cy + (uVec.y * cs + vVec.y * sn) * radius,
          cz + (uVec.z * cs + vVec.z * sn) * radius
        );
        riserTs.push(t);
        vCount++;
      }
    }
    const stride = radialSegs + 1;
    for (let j = 0; j < segs; j++) {
      for (let i = 0; i < radialSegs; i++) {
        const a = base + j * stride + i;
        indices.push(a, a + 1, a + stride, a + 1, a + stride + 1, a + stride);
      }
    }
  };

  // All 8 risers attach strictly INSIDE the canopy's lower skirt hem (topRadius = 0.89 * rSkirt, topY = ySkirt + 0.05)
  // directly onto the 8 intact Kevlar radial gore seam tapes (ang = k * PI / 4) so zero poles ever protrude!
  const rBot = 0.20;
  const yBot = 0.35;
  const rTop = CHUTE_R_SKIRT * 0.89;
  const yTop = CHUTE_Y_SKIRT + 0.05;

  // 4 primary taut Kevlar/titanium suspension risers (45°, 135°, 225°, 315°)
  for (let k = 0; k < 4; k++) {
    const ang = (k / 4) * TWO_PI + Math.PI * 0.25;
    const p0 = new THREE.Vector3(Math.cos(ang) * rBot, yBot, Math.sin(ang) * rBot);
    const p1 = new THREE.Vector3(Math.cos(ang) * rTop, yTop, Math.sin(ang) * rTop);
    addCable(p0, p1, 0.0075);
  }

  // 4 secondary diagonal shroud lines fanning from the 4 probe lugs to the intermediate inner-rim seams (0°, 90°, 180°, 270°)
  for (let k = 0; k < 4; k++) {
    const angBot = (k / 4) * TWO_PI + Math.PI * 0.25;
    const angTop = angBot + Math.PI * 0.25;
    const p0 = new THREE.Vector3(Math.cos(angBot) * rBot, yBot, Math.sin(angBot) * rBot);
    const p1 = new THREE.Vector3(Math.cos(angTop) * rTop, yTop, Math.sin(angTop) * rTop);
    addCable(p0, p1, 0.0050);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aRiserT', new THREE.Float32BufferAttribute(riserTs, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  if (geo.boundingSphere) geo.boundingSphere.radius *= 2.2;
  return geo;
}

// ============================================================================
// NORMALIZATION & MATERIAL PATCHING HELPERS
// ============================================================================

function buildNormalizedTemplate(gltfScene, orientRotX = 0, orientRotY = 0) {
  const pivot = new THREE.Group();
  pivot.add(gltfScene);
  if (orientRotX !== 0) {
    pivot.rotation.x = orientRotX;
  }
  if (orientRotY !== 0) {
    pivot.rotation.y = orientRotY;
  }
  pivot.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(pivot);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 1e-4);
  const invScale = 1.0 / maxDim;

  pivot.position.set(-center.x, -center.y, -center.z);
  const holder = new THREE.Group();
  holder.add(pivot);
  holder.scale.setScalar(invScale);
  holder.updateMatrixWorld(true);

  // Enable frustum culling with generously inflated 2.2x bounding spheres so GPU swimming waves never clip
  // while off-screen 24k-tri GLB meshes behind the camera incur zero GPU shading cost!
  holder.traverse((obj) => {
    if (obj.isMesh && obj.geometry) {
      obj.frustumCulled = true;
      obj.geometry.computeBoundingSphere();
      if (obj.geometry.boundingSphere) {
        obj.geometry.boundingSphere.radius *= 2.2;
      }
    }
  });

  const normBox = new THREE.Box3().setFromObject(holder);
  return { holder, normBox };
}

function patchArchetypeMaterial(baseMat, archetype, sharedUniforms, instanceUniforms) {
  const mat = baseMat.clone();
  mat.depthWrite = true;
  mat.depthTest = true;
  mat.transparent = false;

  if (archetype === 'probe') {
    mat.metalness = 0.52;
    mat.roughness = clamp(mat.roughness ?? 0.44, 0.30, 0.62);
  }

  const fragPost = buildScFragPost(archetype);
  const normAnim = { crown: CROWN_MOTION, lattice: LATTICE_MOTION, spire: SPIRE_MOTION, probe: '' }[archetype];
  const vertAnim = archetype === 'probe' ? '' : COLONY_DRAG;

  mat.customProgramCacheKey = () => `jovian_colony_${archetype}`;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, sharedUniforms, instanceUniforms);

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${SC_VERT_UNIFORMS}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${normAnim}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertAnim}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${SC_VERT_WORLD_OUT}`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SC_FRAG_HEADER}`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${fragPost}`);
  };
  mat.needsUpdate = true;
  return mat;
}

// ============================================================================
// MAIN SCENARIO MENAGERIE CONTROLLER
// ============================================================================

export class ScenarioMenagerieSystem {
  constructor(scene) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.name = 'ScenarioMenagerieSystem';
    this.scene.add(this.root);

    this._disposed = false;
    this._loadedCount = 0;
    this._lastSonarActive = false;
    this.response = new ColonyResponse();

    // Shared global HDR atmosphere / biome / sonar uniforms (O(1) per-frame update)
    this.sharedUniforms = {
      uScTime: { value: 0 },
      uScGust: { value: new THREE.Vector3() },
      uScStorm: { value: 0.35 },
      uScBiolumMult: { value: 1.0 },
      uScSunDir: { value: new THREE.Vector3(0.36, 0.34, -0.87).normalize() },
      uScSunColor: { value: new THREE.Color(0xffe9c2).multiplyScalar(4.05) },
      uScSkyZenith: { value: new THREE.Color(0x0c3d82).multiplyScalar(1.24) },
      uScSkyHorizon: { value: new THREE.Color(0xdec096).multiplyScalar(0.96) },
      uScAmbientTop: { value: new THREE.Color(0x528ed4).multiplyScalar(0.82) },
      uScAmbientBottom: { value: new THREE.Color(0x663a1e).multiplyScalar(0.64) },
      uScFogColor: { value: new THREE.Color(0x7c634b).multiplyScalar(0.58) },
      uScHazeAmount: { value: 0.20 },
      uScFogBankDensity: { value: 0.72 },
      uScAccentColor: { value: new THREE.Color(0xe8c48e) },
      uScAuroraColorA: { value: new THREE.Color(0x4eb8b4) },
      uScAuroraStrength: { value: 0.0 },
      uScSonarOrigin: { value: new THREE.Vector3() },
      uScSonarRadius: { value: 0 },
      uScSonarStrength: { value: 0 },
    };

    // Living colonies and probe
    this.crowns = [];
    this.lattices = [];
    this.spireFormation = {
      anchor: new THREE.Vector3(-316, -180, -490),
      wrappedAnchor: new THREE.Vector3(-316, -180, -490),
      drift: new THREE.Vector3(-0.78, 0.14, -0.58),
      orbitRx: 185,
      orbitRy: 32,
      orbitRz: 155,
      orbitSpeed: 0.052,
      startAngle: 0.65,
      members: [],
    };
    this.probe = null;

    // Track loaded templates & cloned materials for clean disposal
    this._templates = [];
    this._ownedMaterials = [];
    this._ownedGeometries = [];

    // Pending vista request while the descent probe loads
    this._pendingProbeStage = null;

    // Reusable scratch vectors (zero per-frame allocations)
    this._tmpPos = new THREE.Vector3();
    this._tmpNext = new THREE.Vector3();
    this._tmpDir = new THREE.Vector3();
    this._tmpRight = new THREE.Vector3();
    this._tmpUp = new THREE.Vector3();
    this._worldUp = new THREE.Vector3(0, 1, 0);
    this._lookMat = new THREE.Matrix4();
    this._targetQuat = new THREE.Quaternion();
    this._bankQuat = new THREE.Quaternion();
    this._probeWorldPos = new THREE.Vector3();

    this._loadAllModels();
  }

  _loadAllModels() {
    if (typeof window === 'undefined' || typeof fetch === 'undefined') {
      // Headless Node smoke-test guard: build probe procedural rigging even if GLB HTTP loader is unavailable
      return;
    }

    const loader = new GLTFLoader();

    // Build the living forms locally so the first flight and the field guide
    // share a silhouette, even before the probe finishes loading.
    const specimen = (geometry, color) => {
      const material = new THREE.MeshStandardMaterial({
        color, side: THREE.DoubleSide, roughness: 0.72, metalness: 0.0,
      });
      const holder = new THREE.Mesh(geometry, material);
      this._templates.push(holder);
      this._loadedCount++;
      return holder;
    };
    this._spawnCrowns(specimen(helixCrown(), 0x194873));
    this._spawnLattices(specimen(ionLattice(), 0x54355a));
    this._spawnSpires(specimen(fluxSpire(), 0x50225c));
    for (const actor of [...this.crowns, ...this.lattices, ...this.spireFormation.members]) {
      this.response.add(actor);
    }

    // 4. Derelict Deep-Atmosphere Descent Probe (upright +Y, dish/masts at +0.50, heatshield at -0.50)
    loader.load(
      '/assets/models/galileo-probe.glb',
      (gltf) => {
        if (this._disposed) return;
        const { holder, normBox } = buildNormalizedTemplate(gltf.scene, 0);
        this._templates.push(holder);
        this._spawnGalileoProbe(holder, normBox);
        this._loadedCount++;
      },
      undefined,
      (err) => {
        console.warn('[ScenarioMenagerie] Failed loading galileo-probe.glb:', err);
      }
    );
  }

  _instantiateHolder(templateHolder, archetype, phase) {
    const instanceUniforms = {
      uScPhase: { value: phase },
      uScSignal: { value: 0 },
      uScImpulse: { value: new THREE.Vector4(0, 0, 0, 0) },
      uScSonarExcite: { value: 0 },
      uScEdgeFade: { value: 1 },
      uScBeaconPulse: { value: 0 },
    };
    const clone = templateHolder.clone(true);
    clone.traverse((obj) => {
      if (obj.isMesh && obj.material) {
        obj.frustumCulled = true;
        const patched = patchArchetypeMaterial(
          obj.material,
          archetype,
          this.sharedUniforms,
          instanceUniforms
        );
        obj.material = patched;
        this._ownedMaterials.push(patched);
      }
    });
    return { clone, instanceUniforms };
  }

  // --------------------------------------------------------------------------
  // 1. 2 COLOSSAL JOVIAN HELIX CROWNS (108–126m solitary grand patrols)
  // --------------------------------------------------------------------------
  _spawnCrowns(templateHolder) {
    const configs = [
      // Solitary mid-upper canyon sovereign sweeping gracefully across the right-forward sky
      {
        anchor: new THREE.Vector3(-34, -12, -411),
        orbitRx: 215,
        orbitRy: 36,
        orbitRz: 190,
        orbitSpeed: 0.024,
        drift: new THREE.Vector3(-0.65, 0.08, -0.45),
        scale: 118,
        startAngle: 0.85,
        phase: 0.4,
      },
      // Ancient 126m high-strata / twilight patrol leviathan
      {
        anchor: new THREE.Vector3(-390, 260, 230),
        orbitRx: 245,
        orbitRy: 44,
        orbitRz: 215,
        orbitSpeed: -0.021,
        drift: new THREE.Vector3(0.72, -0.06, -0.52),
        scale: 126,
        startAngle: 3.1,
        phase: 3.55,
      },
    ];

    for (let i = 0; i < configs.length; i++) {
      const cfg = configs[i];
      const group = new THREE.Group();
      const { clone, instanceUniforms } = this._instantiateHolder(templateHolder, 'crown', cfg.phase);
      group.add(clone);
      this.root.add(group);

      this.crowns.push({
        group,
        uniforms: instanceUniforms,
        anchor: cfg.anchor.clone(),
        wrappedAnchor: cfg.anchor.clone(),
        drift: cfg.drift.clone(),
        orbitRx: cfg.orbitRx,
        orbitRy: cfg.orbitRy,
        orbitRz: cfg.orbitRz,
        orbitSpeed: cfg.orbitSpeed,
        startAngle: cfg.startAngle,
        baseScale: cfg.scale,
        phase: cfg.phase,
        worldPos: new THREE.Vector3(),
        sonarExcite: 0,
        edgeFade: 1,
      });
    }
  }

  // --------------------------------------------------------------------------
  // 2. 3 STRATOSPHERIC ION LATTICES (48–60m buoyant aerostats)
  // --------------------------------------------------------------------------
  _spawnLattices(templateHolder) {
    const configs = [
      { pos: [-76, 62, -318], scale: 58, drift: [0.46, 0.08, -0.32], yawSpeed: 0.028, phase: 0.9 },
      { pos: [330, 235, -175], scale: 60, drift: [-0.52, 0.10, 0.36], yawSpeed: -0.024, phase: 2.7 },
      { pos: [-175, -285, 345], scale: 48, drift: [0.58, -0.07, -0.44], yawSpeed: 0.032, phase: 4.8 },
    ];

    for (let i = 0; i < configs.length; i++) {
      const cfg = configs[i];
      const group = new THREE.Group();
      const { clone, instanceUniforms } = this._instantiateHolder(templateHolder, 'lattice', cfg.phase);
      group.add(clone);
      this.root.add(group);

      this.lattices.push({
        group,
        uniforms: instanceUniforms,
        basePos: new THREE.Vector3(cfg.pos[0], cfg.pos[1], cfg.pos[2]),
        drift: new THREE.Vector3(cfg.drift[0], cfg.drift[1], cfg.drift[2]),
        worldPos: new THREE.Vector3(),
        baseScale: cfg.scale,
        phase: cfg.phase,
        bobFreq: 0.095 + i * 0.018,
        bobAmp: 4.4 + i * 1.1,
        yawBase: cfg.phase * 1.3,
        yawSpeed: cfg.yawSpeed,
        sonarExcite: 0,
        edgeFade: 1,
      });
    }
  }

  // --------------------------------------------------------------------------
  // 3. 3 FLUX SPIRES (37–46m loose sculptural formation)
  // --------------------------------------------------------------------------
  _spawnSpires(templateHolder) {
    const memberConfigs = [
      { lag: 0.0, lat: 0, vert: 12, scale: 46, phase: 0.35 },
      { lag: 0.34, lat: 58, vert: -16, scale: 40, phase: 2.15 },
      { lag: 0.44, lat: -58, vert: 24, scale: 37, phase: 4.30 },
    ];

    for (let i = 0; i < memberConfigs.length; i++) {
      const mc = memberConfigs[i];
      const group = new THREE.Group();
      const { clone, instanceUniforms } = this._instantiateHolder(templateHolder, 'spire', mc.phase);
      group.add(clone);
      this.root.add(group);

      this.spireFormation.members.push({
        group,
        uniforms: instanceUniforms,
        baseScale: mc.scale,
        arcLag: mc.lag,
        lateralOff: mc.lat,
        vertOff: mc.vert,
        phase: mc.phase,
        worldPos: new THREE.Vector3(),
        sonarExcite: 0,
        edgeFade: 1,
      });
    }
  }

  // --------------------------------------------------------------------------
  // 4. DERELICT DEEP-ATMOSPHERE DESCENT PROBE (galileo-probe.glb + parachute + HDR beacon)
  // --------------------------------------------------------------------------
  _spawnGalileoProbe(templateHolder, normBox) {
    const group = new THREE.Group();
    const pendulumGroup = new THREE.Group();
    group.add(pendulumGroup);

    const { clone, instanceUniforms } = this._instantiateHolder(templateHolder, 'probe', 1.25);
    pendulumGroup.add(clone);

    // Top of normalized probe antenna dish/spire
    const beaconY = normBox ? Math.min(0.56, Math.max(0.46, normBox.max.y + 0.025)) : 0.52;

    // A. Procedural tattered translucent NASA drogue parachute canopy
    const chuteGeo = createParachuteCanopyGeometry();
    this._ownedGeometries.push(chuteGeo);
    const chuteMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: PROBE_CHUTE_VERT,
      fragmentShader: PROBE_CHUTE_FRAG,
      uniforms: {
        ...this.sharedUniforms,
        ...instanceUniforms,
      },
      side: THREE.DoubleSide,
      depthWrite: false,
      depthTest: true,
      transparent: true,
      blending: THREE.NormalBlending,
      premultipliedAlpha: true,
    });
    this._ownedMaterials.push(chuteMat);
    const chuteMesh = new THREE.Mesh(chuteGeo, chuteMat);
    chuteMesh.frustumCulled = true;
    chuteMesh.renderOrder = 3;
    pendulumGroup.add(chuteMesh);

    // B. 4 primary + 4 secondary taut Kevlar/titanium suspension risers
    const riserGeo = createSuspensionRisersGeometry();
    this._ownedGeometries.push(riserGeo);
    const riserMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: PROBE_RISER_VERT,
      fragmentShader: PROBE_RISER_FRAG,
      uniforms: {
        ...this.sharedUniforms,
        ...instanceUniforms,
      },
      side: THREE.FrontSide,
      depthWrite: true,
      depthTest: true,
    });
    this._ownedMaterials.push(riserMat);
    const riserMesh = new THREE.Mesh(riserGeo, riserMat);
    riserMesh.frustumCulled = true;
    pendulumGroup.add(riserMesh);

    // C. Physical emitter strobe dome + Additive HDR Telemetry Strobe Halo
    const lensGeo = new THREE.SphereGeometry(0.034, 12, 10);
    lensGeo.computeBoundingSphere();
    if (lensGeo.boundingSphere) lensGeo.boundingSphere.radius *= 2.2;
    this._ownedGeometries.push(lensGeo);
    const lensMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(2.2, 1.35, 0.38),
      toneMapped: false,
    });
    this._ownedMaterials.push(lensMat);
    const lensMesh = new THREE.Mesh(lensGeo, lensMat);
    lensMesh.frustumCulled = true;
    lensMesh.position.set(0, beaconY, 0);
    pendulumGroup.add(lensMesh);

    const haloGeo = new THREE.PlaneGeometry(1.0, 1.0);
    haloGeo.computeBoundingSphere();
    if (haloGeo.boundingSphere) haloGeo.boundingSphere.radius *= 2.2;
    this._ownedGeometries.push(haloGeo);
    const haloMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: PROBE_BEACON_VERT,
      fragmentShader: PROBE_BEACON_FRAG,
      uniforms: {
        uScBeaconPulse: instanceUniforms.uScBeaconPulse,
        uScSonarExcite: instanceUniforms.uScSonarExcite,
        uScEdgeFade: instanceUniforms.uScEdgeFade,
      },
      depthWrite: false,
      depthTest: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      premultipliedAlpha: true,
    });
    this._ownedMaterials.push(haloMat);
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    haloMesh.frustumCulled = true;
    haloMesh.position.set(0, beaconY, 0);
    haloMesh.renderOrder = 5;
    pendulumGroup.add(haloMesh);

    this.root.add(group);

    this.probe = {
      group,
      pendulumGroup,
      lensMat,
      uniforms: instanceUniforms,
      basePos: new THREE.Vector3(-98, 51, -304),
      drift: new THREE.Vector3(0.45, -0.14, 0.22),
      worldPos: new THREE.Vector3(-98, 51, -304),
      baseScale: 15.5,
      yaw: 0.65,
      sonarExcite: 0,
      sonarHitId: 0,
      edgeFade: 1,
      stagedTimer: 0,
    };

    // Apply deferred probe vista staging if called before GLB load finished
    if (this._pendingProbeStage) {
      const { camPos, fwdDir } = this._pendingProbeStage;
      this._pendingProbeStage = null;
      this.stageProbeVista(camPos, fwdDir);
    }
  }

  /**
   * Stages the Derelict Deep-Atmosphere Descent Probe majestically ~78m ahead-right of camera.
   * Used ONLY by the curated "Derelict Descent Probe" Scenic Vista!
   */
  stageProbeVista(cameraPos, forwardDir) {
    if (!cameraPos) return null;

    const fwd = this._tmpDir
      .set(forwardDir?.x ?? 0, forwardDir?.y ?? 0, forwardDir?.z ?? -1);
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
    fwd.normalize();

    const right = this._tmpRight.crossVectors(fwd, this._worldUp);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    else right.normalize();

    const up = this._tmpUp.crossVectors(right, fwd).normalize();

    // Place ~78m ahead-right (76m forward, +14m right, +3.5m up so canopy billows dramatically in frame!)
    const targetX = cameraPos.x + fwd.x * 76 + right.x * 14 + up.x * 3.5;
    const targetY = cameraPos.y + fwd.y * 76 + right.y * 14 + up.y * 3.5;
    const targetZ = cameraPos.z + fwd.z * 76 + right.z * 14 + up.z * 3.5;

    if (!this.probe) {
      this._pendingProbeStage = {
        camPos: new THREE.Vector3(cameraPos.x, cameraPos.y, cameraPos.z),
        fwdDir: fwd.clone(),
      };
      return this._probeWorldPos.set(targetX, targetY, targetZ);
    }

    this.probe.basePos.set(targetX, targetY, targetZ);
    this.probe.worldPos.set(targetX, targetY, targetZ);
    // Dramatic three-quarter angle catching Jovian sunlight across heatshield & Kapton deck
    this.probe.yaw = Math.atan2(cameraPos.x - targetX, cameraPos.z - targetZ) + 0.42;
    this.probe.sonarExcite = Math.max(this.probe.sonarExcite, 0.85);
    this.probe.stagedTimer = 18.0;
    this.probe.edgeFade = 1.0;

    // Sync transform immediately so instant-snap vista captures frame 0 accurately
    this.probe.group.visible = true;
    this.probe.group.position.copy(this.probe.worldPos);
    this.probe.group.scale.setScalar(this.probe.baseScale);
    this.probe.pendulumGroup.rotation.set(0.04, this.probe.yaw, -0.03);
    this.probe.uniforms.uScEdgeFade.value = 1.0;
    this.probe.uniforms.uScSonarExcite.value = this.probe.sonarExcite;
    this.probe.uniforms.uScBeaconPulse.value = 1.15;

    return this._probeWorldPos.copy(this.probe.worldPos);
  }

  // Translate an orbit as a whole, preserving its instantaneous phase, velocity
  // and group spacing. The guide only relocates a colony on a new selection.
  stageFeatured(kind, camera) {
    const choices = {
      crown: [this.crowns[0], this.crowns[0].anchor],
      lattice: [this.lattices[0], this.lattices[0].basePos],
      spire: [this.spireFormation.members[0], this.spireFormation.anchor],
    };
    const [entity, origin] = choices[kind];
    const aspect = camera.aspect;
    const depth = entity.baseScale * (kind === 'spire' ? 2.85 : 2.25) / Math.min(1, aspect * 1.48);
    const horizontal = Math.min(0.43, Math.max(0.035, (aspect - 0.55) * 0.39));
    const move = (anchor, member, x, y, z) => {
      this._tmpPos.set(x, y, -z).applyQuaternion(camera.quaternion).add(camera.position);
      anchor.add(this._tmpPos.sub(member.worldPos));
    };
    if (kind !== 'crown') move(this.crowns[0].anchor, this.crowns[0], -430, 260, 230);
    if (kind !== 'lattice') move(this.lattices[0].basePos, this.lattices[0], -445, 212, 280);
    if (kind !== 'spire') move(this.spireFormation.anchor, this.spireFormation.members[0], -340, -315, 225);
    move(origin, entity, depth * horizontal, depth * 0.095, depth);
    return entity;
  }

  /**
   * Stages all 3 alien 3D species (Helix Crown, Ion Lattice, Flux Spires)
   * gracefully along the vista sightline for the curated "Alien Menagerie Overlook" vista.
   */
  stageAlienVista(cameraPos, forwardDir, aspect = 16 / 9) {
    if (!cameraPos) return;
    const fwd = new THREE.Vector3(forwardDir?.x ?? 0, forwardDir?.y ?? 0, forwardDir?.z ?? -1);
    if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, -1);
    fwd.normalize();
    const right = new THREE.Vector3().crossVectors(fwd, this._worldUp);
    if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
    else right.normalize();
    const up = new THREE.Vector3().crossVectors(right, fwd);
    const time = this.sharedUniforms.uScTime.value;

    // Give each silhouette a different depth and a clear sightline. Pull
    // the trio further back on narrow screens instead of shrinking it.
    const pullback = 1 / clamp(aspect / 1.35, 0.38, 1);
    const place = (anchor, x, y, depth) => anchor.copy(cameraPos)
      .addScaledVector(fwd, depth * pullback).addScaledVector(right, x).addScaledVector(up, y * pullback);
    const crown = this.crowns[0];
    const lattice = this.lattices[0];
    const formation = this.spireFormation;
    const lead = formation.members[0];
    if (crown) {
      const a = crown.startAngle + time * crown.orbitSpeed;
      place(crown.anchor, 106, 35, 236);
      this._evalOrbitPoint(crown, a, 0, 0, this._tmpPos);
      crown.anchor.sub(this._tmpPos.sub(crown.wrappedAnchor));
    }
    if (lattice) {
      place(lattice.basePos, -97, 44, 181);
      lattice.basePos.y -= Math.sin(time * lattice.bobFreq + lattice.phase) * lattice.bobAmp;
    }
    if (lead) {
      const a = formation.startAngle + time * formation.orbitSpeed - lead.arcLag;
      place(formation.anchor, -27, -58, 211);
      this._evalOrbitPoint(formation, a, lead.lateralOff, lead.vertOff, this._tmpPos);
      formation.anchor.sub(this._tmpPos.sub(formation.wrappedAnchor));
    }
  }

  getLoadedCount() {
    return this._loadedCount;
  }

  getSpecimen(kind = 'crown') {
    const key = String(kind || 'crown').toLowerCase();
    let entity = null;
    if (key === 'leviathan' || key === 'crown' || key === 'whale') entity = this.crowns[0] || null;
    else if (key === 'drifter' || key === 'lattice' || key === 'nautilus') entity = this.lattices[0] || null;
    else if (key === 'glider' || key === 'spire' || key === 'manta') entity = this.spireFormation.members[0] || null;
    else if (key === 'probe') entity = this.probe || null;
    return entity;
  }

  getSpecimenPose(kind = 'crown') {
    const entity = this.getSpecimen(kind);
    if (!entity?.group) return null;

    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(entity.group.quaternion).normalize();
    return {
      kind: String(kind || 'crown').toLowerCase(),
      pos: [entity.worldPos.x, entity.worldPos.y, entity.worldPos.z],
      forward: [fwd.x, fwd.y, fwd.z],
      scale: entity.baseScale,
    };
  }

  _evalOrbitPoint(entity, angle, latOff, vertOff, outVec) {
    const x = Math.cos(angle) * entity.orbitRx + Math.sin(angle * 0.5) * 22.0 + latOff * Math.sin(angle);
    const y = Math.sin(angle * 1.45) * entity.orbitRy + vertOff;
    const z = Math.sin(angle) * entity.orbitRz - latOff * Math.cos(angle);
    outVec.set(entity.wrappedAnchor.x + x, entity.wrappedAnchor.y + y, entity.wrappedAnchor.z + z);
    return outVec;
  }

  // --------------------------------------------------------------------------
  // FRAME UPDATE
  // Returns { nearbyBioCount, probeDistance, probePos, probeSonarReply, probeBeaconPulse }
  // --------------------------------------------------------------------------
  update(dt, elapsed, cameraPos, biome, sonar, stormIntensity, biolumMult, activeBolts, altitudeY, weather) {
    const safeDt = Math.min(Math.max(dt || 0.016, 0.0001), 0.1);
    const t = elapsed || 0;
    const camX = cameraPos ? cameraPos.x : 0;
    const camY = cameraPos ? cameraPos.y : 0;
    const camZ = cameraPos ? cameraPos.z : 0;
    const altY = typeof altitudeY === 'number' && Number.isFinite(altitudeY) ? altitudeY : camY;

    const storm = clamp(stormIntensity ?? 0.35, 0, 2);
    const bioMult = clamp((biolumMult ?? 1.0) * (biome?.biolumBoost ?? 1.0), 0.1, 4.5);

    // Subtle organic attenuation only in deep vacuum exosphere above +900m
    const altBioFade = 1.0 - smoothstep(820, 1180, altY);

    // 1. Sync shared HDR uniforms once per frame
    const su = this.sharedUniforms;
    su.uScTime.value = t;
    su.uScStorm.value = storm;
    su.uScBiolumMult.value = bioMult;

    if (biome) {
      if (biome.sunDir) su.uScSunDir.value.copy(biome.sunDir).normalize();
      if (biome.sunColor) su.uScSunColor.value.copy(biome.sunColor);
      if (biome.skyZenith) su.uScSkyZenith.value.copy(biome.skyZenith);
      if (biome.skyHorizon) su.uScSkyHorizon.value.copy(biome.skyHorizon);
      if (biome.ambientTop) su.uScAmbientTop.value.copy(biome.ambientTop);
      if (biome.ambientBottom) su.uScAmbientBottom.value.copy(biome.ambientBottom);
      if (biome.fogColor) su.uScFogColor.value.copy(biome.fogColor);
      if (typeof biome.hazeAmount === 'number') su.uScHazeAmount.value = biome.hazeAmount;
      if (typeof biome.fogBankDensity === 'number') su.uScFogBankDensity.value = biome.fogBankDensity;
      if (biome.accentColor) su.uScAccentColor.value.copy(biome.accentColor);
      if (biome.auroraColorA) su.uScAuroraColorA.value.copy(biome.auroraColorA);
      su.uScAuroraStrength.value = typeof biome.auroraStrength === 'number' ? biome.auroraStrength : 0.0;
    }

    const sonarActive = Boolean(sonar && sonar.active && sonar.strength > 0.005);
    if (sonarActive && !this._lastSonarActive && this.probe) {
      this.probe.sonarHitId = 0;
    }
    this._lastSonarActive = sonarActive;

    const sonarOrigin = sonar && sonar.origin ? sonar.origin : this._tmpPos.set(camX, camY, camZ);
    const sonarRadius = sonar ? sonar.radius || 0 : 0;
    const sonarStrength = sonarActive ? sonar.strength : 0;
    su.uScSonarOrigin.value.copy(sonarOrigin);
    su.uScSonarRadius.value = sonarRadius;
    su.uScSonarStrength.value = sonarStrength;

    const decaySonar = Math.exp(-safeDt * 0.36);
    let nearbyBioCount = 0;

    // Advect the anchors, not the rendered meshes. The loose spires entrain
    // faster than a massive crown, and retain their spacing as the wind turns.
    const gust = weather?.gust;
    if (gust) su.uScGust.value.copy(gust).multiplyScalar(1 / 30);
    else su.uScGust.value.setScalar(0);
    // 2. Update 2 Colossal Jovian Helix Crowns (solitary grand patrols)
    for (let i = 0; i < this.crowns.length; i++) {
      const w = this.crowns[i];
      w.anchor.addScaledVector(w.drift, safeDt);
      if (gust) w.anchor.addScaledVector(gust, 0.22 * safeDt);
      w.wrappedAnchor.set(
        camX + wrapAxis(w.anchor.x - camX),
        camY + wrapAxis(w.anchor.y - camY),
        camZ + wrapAxis(w.anchor.z - camZ)
      );

      const ang = w.startAngle + t * w.orbitSpeed;
      this._evalOrbitPoint(w, ang, 0, 0, this._tmpPos);
      this._evalOrbitPoint(w, ang + 0.05 * Math.sign(w.orbitSpeed || 1), 0, 0, this._tmpNext);

      const rx = wrapAxis(this._tmpPos.x - camX);
      const ry = wrapAxis(this._tmpPos.y - camY);
      const rz = wrapAxis(this._tmpPos.z - camZ);
      w.worldPos.set(camX + rx, camY + ry, camZ + rz);

      const edgeFade = computeEdgeFade(rx, ry, rz) * altBioFade;
      w.edgeFade = edgeFade;

      if (edgeFade < 0.01) {
        w.group.visible = false;
        continue;
      }

      w.group.visible = true;
      w.group.position.copy(w.worldPos);

      // Smooth tangent orientation (-Z forward) with gentle banking roll into turns
      this._tmpDir.subVectors(this._tmpNext, this._tmpPos);
      if (this._tmpDir.lengthSq() > 1e-6) {
        this._tmpDir.normalize();
        this._lookMat.lookAt(w.worldPos, this._tmpNext.copy(w.worldPos).add(this._tmpDir), this._worldUp);
        this._targetQuat.setFromRotationMatrix(this._lookMat);
        const bank = Math.sin(ang * 0.5 + w.phase) * 0.14 * Math.sign(w.orbitSpeed || 1);
        this._bankQuat.setFromAxisAngle(this._tmpDir.set(0, 0, 1), bank);
        this._targetQuat.multiply(this._bankQuat);
        w.group.quaternion.copy(this._targetQuat);
      }

      const scaleFade = smoothstep(0.0, 0.30, edgeFade);
      w.group.scale.setScalar(w.baseScale * (0.38 + 0.62 * scaleFade));

      if (sonarActive) {
        const dSonar = w.worldPos.distanceTo(sonarOrigin);
        if (Math.abs(dSonar - sonarRadius) < 68) {
          w.sonarExcite = Math.max(w.sonarExcite, sonarStrength * 1.15);
        }
      }
      w.sonarExcite *= decaySonar;
      w.uniforms.uScSonarExcite.value = w.sonarExcite;
      w.uniforms.uScEdgeFade.value = edgeFade;

      if (rx * rx + ry * ry + rz * rz < 640 * 640) nearbyBioCount++;
    }

    // 3. Update 3 Ion Lattices
    for (let i = 0; i < this.lattices.length; i++) {
      const n = this.lattices[i];
      n.basePos.addScaledVector(n.drift, safeDt);
      if (gust) n.basePos.addScaledVector(gust, 0.46 * safeDt);
      const rx = wrapAxis(n.basePos.x - camX);
      const ry = wrapAxis(n.basePos.y - camY) + Math.sin(t * n.bobFreq + n.phase) * n.bobAmp;
      const rz = wrapAxis(n.basePos.z - camZ);
      n.worldPos.set(camX + rx, camY + ry, camZ + rz);

      const edgeFade = computeEdgeFade(rx, ry, rz) * altBioFade;
      n.edgeFade = edgeFade;

      if (edgeFade < 0.01) {
        n.group.visible = false;
        continue;
      }

      n.group.visible = true;
      n.group.position.copy(n.worldPos);
      n.group.rotation.set(
        Math.sin(t * 0.14 + n.phase) * 0.06,
        n.yawBase + t * n.yawSpeed,
        Math.cos(t * 0.11 + n.phase) * 0.06
      );

      const scaleFade = smoothstep(0.0, 0.30, edgeFade);
      n.group.scale.setScalar(n.baseScale * (0.38 + 0.62 * scaleFade));

      if (sonarActive) {
        const dSonar = n.worldPos.distanceTo(sonarOrigin);
        if (Math.abs(dSonar - sonarRadius) < 55) {
          n.sonarExcite = Math.max(n.sonarExcite, sonarStrength * 1.15);
        }
      }
      n.sonarExcite *= decaySonar;
      n.uniforms.uScSonarExcite.value = n.sonarExcite;
      n.uniforms.uScEdgeFade.value = edgeFade;

      if (rx * rx + ry * ry + rz * rz < 600 * 600) nearbyBioCount++;
    }

    // 4. Flux spires rotate as they drift together.
    const mf = this.spireFormation;
    if (mf.members.length > 0) {
      mf.anchor.addScaledVector(mf.drift, safeDt);
      if (gust) mf.anchor.addScaledVector(gust, 0.64 * safeDt);
      mf.wrappedAnchor.set(
        camX + wrapAxis(mf.anchor.x - camX),
        camY + wrapAxis(mf.anchor.y - camY),
        camZ + wrapAxis(mf.anchor.z - camZ)
      );

      for (let i = 0; i < mf.members.length; i++) {
        const ray = mf.members[i];
        const ang = mf.startAngle + t * mf.orbitSpeed - ray.arcLag;
        this._evalOrbitPoint(mf, ang, ray.lateralOff, ray.vertOff, this._tmpPos);
        this._evalOrbitPoint(mf, ang + 0.06, ray.lateralOff, ray.vertOff, this._tmpNext);

        const rx = wrapAxis(this._tmpPos.x - camX);
        const ry = wrapAxis(this._tmpPos.y - camY);
        const rz = wrapAxis(this._tmpPos.z - camZ);
        ray.worldPos.set(camX + rx, camY + ry, camZ + rz);

        const edgeFade = computeEdgeFade(rx, ry, rz) * altBioFade;
        ray.edgeFade = edgeFade;

        if (edgeFade < 0.01) {
          ray.group.visible = false;
          continue;
        }

        ray.group.visible = true;
        ray.group.position.copy(ray.worldPos);

        // Smooth aerodynamic heading (-Z forward) + expressive banking roll into the curved turn
        this._tmpDir.subVectors(this._tmpNext, this._tmpPos);
        if (this._tmpDir.lengthSq() > 1e-6) {
          this._tmpDir.normalize();
          this._lookMat.lookAt(ray.worldPos, this._tmpNext.copy(ray.worldPos).add(this._tmpDir), this._worldUp);
          this._targetQuat.setFromRotationMatrix(this._lookMat);
          const bankRoll = 0.28 + Math.sin(ang * 1.5 + ray.phase) * 0.16;
          this._bankQuat.setFromAxisAngle(this._tmpDir.set(0, 0, 1), -bankRoll);
          this._targetQuat.multiply(this._bankQuat);
          ray.group.quaternion.copy(this._targetQuat);
        }

        const scaleFade = smoothstep(0.0, 0.28, edgeFade);
        ray.group.scale.setScalar(ray.baseScale * (0.40 + 0.60 * scaleFade));

        if (sonarActive) {
          const dSonar = ray.worldPos.distanceTo(sonarOrigin);
          if (Math.abs(dSonar - sonarRadius) < 52) {
            ray.sonarExcite = Math.max(ray.sonarExcite, sonarStrength * 1.25);
          }
        }
        ray.sonarExcite *= decaySonar;
        ray.uniforms.uScSonarExcite.value = ray.sonarExcite;
        ray.uniforms.uScEdgeFade.value = edgeFade;

        if (rx * rx + ry * ry + rz * rz < 600 * 600) nearbyBioCount++;
      }
    }

    // 5. Update Derelict Deep-Atmosphere Descent Probe (pendulum sway, parachute, pulsing HDR strobe)
    let probeDistance = 9999;
    let probePos = null;
    let probeSonarReply = false;
    let probeBeaconPulse = 0;

    if (this.probe) {
      const p = this.probe;
      if (p.stagedTimer > 0) {
        p.stagedTimer = Math.max(0, p.stagedTimer - safeDt);
      }

      // Gentle atmospheric crosswind drift (slowed subtly during close vista inspection)
      const driftMult = p.stagedTimer > 0 ? 0.28 : 1.0;
      p.basePos.addScaledVector(p.drift, safeDt * driftMult);

      const rx = wrapAxis(p.basePos.x - camX);
      const ry = wrapAxis(p.basePos.y - camY);
      const rz = wrapAxis(p.basePos.z - camZ);
      p.worldPos.set(camX + rx, camY + ry, camZ + rz);

      const edgeFade = computeEdgeFade(rx, ry, rz);
      p.edgeFade = edgeFade;

      // Rhythmic double-blink vintage NASA telemetry strobe cadence (~2.4s period)
      const cycle = (t * 0.42) % 1.0;
      const blink1 = Math.exp(-Math.pow((cycle - 0.10) / 0.036, 2));
      const blink2 = Math.exp(-Math.pow((cycle - 0.22) / 0.044, 2)) * 0.78;
      const idleStrobe = 0.08 + Math.max(blink1, blink2) * 0.92;

      if (edgeFade < 0.01) {
        p.group.visible = false;
      } else {
        p.group.visible = true;
        probeDistance = Math.sqrt(rx * rx + ry * ry + rz * rz);
        probePos = this._probeWorldPos.copy(p.worldPos);

        // Slow spin + realistic suspended pendulum sway in Jovian wind gusts
        p.yaw += safeDt * (p.stagedTimer > 0 ? 0.075 : 0.14);
        const swayMult = (0.72 + storm * 0.45) * (p.stagedTimer > 0 ? 0.65 : 1.0);
        const swayX = Math.sin(t * 0.44 + 0.5) * 0.085 * swayMult;
        const swayZ = Math.cos(t * 0.36 + 1.4) * 0.075 * swayMult;

        p.group.position.copy(p.worldPos);
        p.pendulumGroup.rotation.set(swayX, p.yaw, swayZ);

        const scaleFade = smoothstep(0.0, 0.28, edgeFade);
        p.group.scale.setScalar(p.baseScale * (0.42 + 0.58 * scaleFade));

        // Detect expanding Sonar ping sweeping across the probe -> fire radio transponder reply!
        if (sonarActive) {
          const dSonar = p.worldPos.distanceTo(sonarOrigin);
          if (Math.abs(dSonar - sonarRadius) < 42) {
            p.sonarExcite = Math.max(p.sonarExcite, sonarStrength * 1.35);
            if (p.sonarHitId === 0) {
              p.sonarHitId = 1;
              probeSonarReply = true;
            }
          }
        }
      }

      p.sonarExcite *= Math.exp(-safeDt * 0.42);
      probeBeaconPulse = clamp(idleStrobe + p.sonarExcite * 0.65, 0, 1.35);
      p.uniforms.uScSonarExcite.value = p.sonarExcite;
      p.uniforms.uScEdgeFade.value = edgeFade;
      p.uniforms.uScBeaconPulse.value = probeBeaconPulse;

      // Sync physical emitter dome color smoothly between amber strobe & cyan-amber Sonar reply
      const rMix = clamp(p.sonarExcite * 0.9, 0, 1);
      const lensLum = 0.45 + probeBeaconPulse * 1.95;
      p.lensMat.color.setRGB(
        THREE.MathUtils.lerp(1.45, 0.38, rMix) * lensLum,
        THREE.MathUtils.lerp(0.82, 1.38, rMix) * lensLum,
        THREE.MathUtils.lerp(0.18, 1.55, rMix) * lensLum
      );
    }

    this.response.update(safeDt, t, probePos, activeBolts);
    return {
      nearbyBioCount,
      probeDistance,
      probePos,
      probeSonarReply,
      probeBeaconPulse,
    };
  }

  dispose() {
    this._disposed = true;
    this.scene.remove(this.root);

    for (let i = 0; i < this._ownedMaterials.length; i++) {
      this._ownedMaterials[i].dispose();
    }
    this._ownedMaterials.length = 0;

    for (let i = 0; i < this._ownedGeometries.length; i++) {
      this._ownedGeometries[i].dispose();
    }
    this._ownedGeometries.length = 0;

    // Dispose loaded GLB template geometries, base materials & embedded textures
    const disposedGeos = new Set();
    const disposedMats = new Set();
    const disposedTex = new Set();
    for (let i = 0; i < this._templates.length; i++) {
      this._templates[i].traverse((obj) => {
        if (obj.isMesh) {
          if (obj.geometry && !disposedGeos.has(obj.geometry)) {
            disposedGeos.add(obj.geometry);
            obj.geometry.dispose();
          }
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (!m || disposedMats.has(m)) continue;
            disposedMats.add(m);
            for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap']) {
              if (m[key] && !disposedTex.has(m[key])) {
                disposedTex.add(m[key]);
                m[key].dispose();
              }
            }
            m.dispose();
          }
        }
      });
    }
    this._templates.length = 0;
  }
}
