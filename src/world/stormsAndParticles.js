import * as THREE from 'three';

/**
 * V2 Jovian Atmospheric Storms, HDR Multi-Branch Lightning Superbolts,
 * NASA-Juno Red Sprites & Blue Jets, Interactive 3D Bioluminescent Sonar Shell,
 * Glittering Prismatic Diamond Rain Cascades, Diagonal Ammonia Virga Curtains,
 * Close-Range Curl-Smoke Vapor Wisps, and Infinite 3D GPU Micro-Ecology.
 *
 * Designed for the HalfFloat WebGL2 HDR pipeline (TAA + Dual-Kawase HDR Bloom + Rec2020 AgX):
 * - All additive HDR VFX materials use `premultipliedAlpha: true` and output `alpha = 0.0` so
 *   they composite purely additively over clouds & sky without darkening background radiance.
 * - Translucent atmospheric veils (foreground smoke wisps & virga rain curtains) use standard
 *   `NormalBlending` (`depthWrite: false`) at lower renderOrders (10 & 12) so additive HDR FX
 *   (renderOrders 14–21) blaze cleanly on top of them.
 * - Zero top, zero bottom: all GPU particles, diamond shards, virga curtains, and smoke wisps
 *   wrap seamlessly in 3D toroidal volumes around `cameraPos` using exact divisors of 4096m.
 */

const MAX_BOLTS = 4;
const MAX_SEGMENTS_PER_BOLT = 1600;
const VERTS_PER_SEG = 4;
const INDICES_PER_SEG = 6;

const MAX_TLES = 2; // Red Sprites & Blue Jets transient luminous events
const MAX_SEGMENTS_PER_TLE = 1100;

const BOLIDE_WAKE_SEGS = 96; // High-res curled ablation wake ribbon behind grazing stratospheric bolide

const SPORE_COUNT = 4400;
const SPORE_BOX_SIZE = 256.0; // Exact divisor of 4096 (16x)

// 780 rising helical bioluminescent spore thermals in 6 widely spaced 45m-wide rising helices
const HELIX_SPORE_COUNT = 780;
const HELIX_COUNT = 6;
const HELIX_BOX_SIZE = 512.0; // Exact divisor of 4096 (8x)

const STREAK_COUNT = 5200;
const STREAK_BOX_SIZE = 4096.0 / 24.0; // 170.6667m, exact divisor of 4096 (24x)

const DIAMOND_COUNT = 3200;
const DIAMOND_BOX_SIZE = 4096.0 / 24.0; // 170.6667m, exact divisor of 4096 (24x)

const VIRGA_COUNT = 48;
const VIRGA_BOX_SIZE = 512.0; // Exact divisor of 4096 (8x)

// 112 multi-scale silky layered rolling smoke plumes & translucent canyon fog banks (64 + 48, behind-camera culled!)
const WISP_COUNT = 64;
const WISP_BOX_SIZE = 256.0; // Exact divisor of 4096 (16x) — fast 28m–82m cockpit/creature smoke wisps

const FOGBANK_COUNT = 48;
const FOGBANK_BOX_SIZE = 512.0; // Exact divisor of 4096 (8x) — colossal 115m–280m rolling canyon fog banks

// 20 distant, delicate rising backlit chasm vapor vents emerging below camera (r > 125m clearance, <= 0.20 opacity!)
const THERMAL_PLUME_COUNT = 20;
const THERMAL_BOX_SIZE = 4096.0 / 6.0; // ~682.67m wide horizontal wrap (exact divisor of 4096)
const THERMAL_Y_SPAN = 185.0;          // Wraps strictly below camera in y ∈ [-235m, -50m]

const SONAR_DURATION = 4.2;
const SONAR_MAX_RADIUS = 950.0;

// ---------------------------------------------------------------------------
// Fast Math Helpers
// ---------------------------------------------------------------------------

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}

function posMod(v, m) {
  return ((v % m) + m) % m;
}

// Fast pseudo-Gaussian in [-1, 1] range (sum of 3 uniforms)
function randGauss() {
  return (Math.random() + Math.random() + Math.random() - 1.5) * 0.82;
}

function randRange(lo, hi) {
  return lo + Math.random() * (hi - lo);
}

// ---------------------------------------------------------------------------
// GLSL3 Shaders — 1. Photoreal Dielectric-Breakdown Lichtenberg Lightning
// ---------------------------------------------------------------------------

// Treat atmospheric discharges as background light sources. World positions
// still drive perspective, lighting, timing and distance falloff. With LEQUAL
// and no depth writes, only pixels untouched by opaque geometry can glow.
const SKY_DISCHARGE_POSITION = /* glsl */ `
  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  gl_Position.z = gl_Position.w;
`;

const LIGHTNING_VERT = /* glsl */ `
in vec3 aOther;
in vec4 aRibbon; // x: sideSign (-1/+1), y: endSign (0/1), z: halfWidth, w: branchTier (0..1)
in vec4 aMeta;   // x: boltProgress (0..1), y: tipTaper (0..1), z: segLength, w: segSeed

uniform float uSheetMode; // 0 = crisp open superbolt, 1 = veiled in-cloud sheet lightning

out vec2 vCapsuleUv;
out float vSegRatio;
out float vBoltProgress;
out float vTipTaper;
out float vBranchTier;
out float vSeed;
out float vDist;

void main() {
  float sideSign = aRibbon.x;
  float endSign = aRibbon.y;
  float baseHalfWidth = aRibbon.z;
  float branchTier = aRibbon.w;
  float segLen = max(aMeta.z, 0.001);

  vec3 p0 = endSign < 0.5 ? position : aOther;
  vec3 p1 = endSign < 0.5 ? aOther : position;
  vec3 segDir = normalize(p1 - p0 + vec3(0.0, 1e-6, 0.0));

  vec3 midPt = 0.5 * (p0 + p1);
  vec3 toCam = cameraPosition - midPt;
  float camDist = max(length(toCam), 1.0);
  vec3 viewDir = toCam / camDist;

  vec3 sideRaw = cross(segDir, viewDir);
  float sideLenSq = dot(sideRaw, sideRaw);
  vec3 sideDir;
  if (sideLenSq > 1e-5) {
    sideDir = sideRaw * inversesqrt(sideLenSq);
  } else {
    vec3 refAxis = abs(viewDir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    sideDir = normalize(cross(refAxis, viewDir));
  }

  // Extreme authentic trunk-vs-branch angular contrast (Photos 1, 2, 4):
  // Blazing main return-stroke trunk (~3x wider glow envelope) vs razor-fine 0.8–1.6px silver-violet spider threads!
  float branchCurve = pow(max(1e-5, branchTier), 0.55);
  float minAngularWidth = camDist * mix(0.0054, 0.00088, branchCurve);
  float halfWidth = max(baseHalfWidth, minAngularWidth) * mix(1.0, 1.9, uSheetMode);

  float capPad = 0.44;
  float endOffset = (endSign * 2.0 - 1.0) * halfWidth * capPad;
  vec3 worldPos = position + segDir * endOffset + sideDir * (sideSign * halfWidth);

  float segRatio = segLen / max(halfWidth, 0.001);
  vCapsuleUv = vec2(sideSign, endSign < 0.5 ? -capPad : segRatio + capPad);
  vSegRatio = segRatio;
  vBoltProgress = aMeta.x;
  vTipTaper = aMeta.y;
  vBranchTier = branchTier;
  vSeed = aMeta.w;
  vDist = length(cameraPosition - worldPos);

  ${SKY_DISCHARGE_POSITION}
}
`;

const LIGHTNING_FRAG = /* glsl */ `
precision highp float;

in vec2 vCapsuleUv;
in float vSegRatio;
in float vBoltProgress;
in float vTipTaper;
in float vBranchTier;
in float vSeed;
in float vDist;

uniform float uTime;
uniform float uTrunkEnv;
uniform float uBranchEnv;
uniform float uReturnStroke;
uniform float uCoolingPhase;
uniform float uPeakPower;
uniform float uLeaderHead;
uniform float uSheetMode;
uniform vec3 uBoltColor;

layout(location = 0) out vec4 fragColor;

void main() {
  // Primary trunk vs cooling dendritic branches have distinct electrical physics
  float branchMix = smoothstep(0.0, 0.52, vBranchTier);
  float channelEnv = mix(uTrunkEnv, uBranchEnv, branchMix);
  if (channelEnv <= 0.002) discard;

  // Stepped-leader propagation mask along the dielectric tree
  float leaderMask = smoothstep(uLeaderHead + 0.035, uLeaderHead - 0.075, vBoltProgress);
  if (leaderMask <= 0.002) discard;

  // Sub-pixel organic micro-crinkle pinned to exact zero at both joints (enhances 160-200 seg dielectric walk!)
  float segFrac = clamp(vCapsuleUv.y / max(vSegRatio, 0.01), 0.0, 1.0);
  float jointPin = sin(segFrac * 3.14159265);
  float wiggle = (
    sin(vCapsuleUv.y * 6.4 + vSeed * 37.0) * 0.075 +
    sin(vCapsuleUv.y * 15.8 - vSeed * 19.0) * 0.038 +
    sin(vCapsuleUv.y * 29.2 + vSeed * 61.0) * 0.016
  ) * jointPin;

  float latX = vCapsuleUv.x + wiggle;
  float clampedY = clamp(vCapsuleUv.y, 0.0, vSegRatio);
  float d = length(vec2(latX, vCapsuleUv.y - clampedY));
  if (d >= 1.0) discard;

  // Soft cloud-emergence end-taper at BOTH ends of main trunk; seamless root -> vanishing gossamer tip on forks
  float endTaper = vBranchTier < 0.05
    ? smoothstep(0.0, 0.09, vTipTaper) * smoothstep(1.0, 0.89, vTipTaper)
    : (1.0 - smoothstep(0.46, 1.0, vTipTaper) * 0.96);
  if (endTaper <= 0.002) discard;

  // Natural kink undulation + pearl-lightning beaded plasma cooling knots along the channel
  float beadWave = 0.5 + 0.5 * sin(vBoltProgress * 185.0 + vSeed * 43.7) * cos(vBoltProgress * 79.0 - vSeed * 17.3);
  float beadKnot = pow(max(1e-5, beadWave), 2.5);
  float kinkUndulate = 0.78 + 0.42 * beadWave + 0.16 * sin(vBoltProgress * 92.0 - uTime * 64.0 + vSeed * 29.1);
  float beadMod = mix(kinkUndulate, 0.16 + 1.58 * beadKnot, clamp(uCoolingPhase * 0.92, 0.0, 1.0));

  // EXTREME Trunk-vs-Branch Brightness Contrast (3.5x–6x brighter main return stroke vs spidery silver-violet forks!)
  float isSub = smoothstep(0.0, 0.25, vBranchTier);
  float tierPower = mix(1.0, mix(0.24, 0.058, smoothstep(0.28, 0.96, vBranchTier)), isSub);
  float edgeSoft = smoothstep(1.0, 0.04, d);

  // Main trunk: blazing wide incandescent white-core wrapped in lush lavender/cyan atmospheric halo.
  // Spidery sub-branches: razor-sharp hairline silver-violet threads with minimal fuzzy halo!
  float coreExp = mix(mix(56.0, 128.0, isSub), 24.0, uSheetMode);
  float sheathExp = mix(mix(14.5, 34.0, isSub), 7.2, uSheetMode);
  float coronaExp = mix(3.1, 7.5, isSub);
  float core = exp(-d * d * coreExp) * mix(1.0, 0.16, uSheetMode);
  float sheath = exp(-d * d * sheathExp) * mix(1.0, 0.42, uSheetMode);
  float corona = exp(-d * d * coronaExp) * edgeSoft * mix(1.0, 1.95, uSheetMode);

  // Authentic plasma temperature color ramp:
  // Stepped leader = electric lavender-violet; Return stroke = incandescent white-core + lavender/cyan aura;
  // Sub-branches = crisp silver-violet/lavender spider threads; Afterglow = cooling violet/amber beaded knots.
  float isLeaderOnly = clamp(1.0 - uReturnStroke - uCoolingPhase * 0.5, 0.0, 1.0);
  vec3 leaderViolet = mix(uBoltColor, vec3(0.64, 0.44, 1.45), 0.56);
  vec3 branchSilverViolet = mix(uBoltColor, vec3(0.76, 0.68, 1.32), 0.42);
  vec3 coolingTint = mix(vec3(0.74, 0.36, 1.25), vec3(1.28, 0.72, 0.38), beadKnot * 0.65);

  vec3 activeTint = mix(uBoltColor, branchSilverViolet, isSub * 0.65);
  activeTint = mix(activeTint, leaderViolet, isLeaderOnly * 0.65);
  activeTint = mix(activeTint, coolingTint, uCoolingPhase * 0.55);

  vec3 hotCoreCol = mix(activeTint, vec3(0.97, 0.98, 1.0), mix(mix(0.88, 0.66, isSub), 0.40, uCoolingPhase));
  vec3 sheathCol = mix(activeTint, vec3(0.84, 0.88, 1.0), 0.18 * uReturnStroke);
  vec3 coronaCol = mix(activeTint * vec3(0.66, 0.46, 1.22), vec3(0.36, 0.24, 0.98), 0.42);

  // Return stroke surges blazing power down the primary return channel (3.5x–6x brighter than forks!)
  float returnBoost = 1.0 + uReturnStroke * mix(0.78, 0.08, branchMix);
  float energy = channelEnv * uPeakPower * tierPower * endTaper * leaderMask * beadMod * returnBoost;

  vec3 hdrPlasma =
    hotCoreCol * core * energy * mix(1.22, 1.05, isSub) +
    sheathCol * sheath * energy * mix(0.32, 0.18, isSub) +
    coronaCol * corona * energy * mix(0.068, 0.018, isSub);

  float distAtten = exp(-vDist * 0.00048);
  hdrPlasma *= distAtten;

  fragColor = vec4(hdrPlasma, 0.0);
}
`;

// Anisotropic Horizontal Cloud-Base Diffusion Glow (Photos 2 & 3 — 3.5:1 stretched cloud-belly flash, ZERO circular ball!)
const BOLT_CLOUD_PUFF_VERT = /* glsl */ `
uniform vec3 uCenter;
uniform vec2 uSize;
uniform vec3 uHorizAxis;
uniform vec3 uVertAxis;

out vec2 vUv;
out float vDist;

void main() {
  vUv = uv * 2.0 - 1.0;
  vec3 toCam = cameraPosition - uCenter;
  float dist = max(length(toCam), 1.0);
  vec3 viewDir = toCam / dist;

  // Keep cloud-belly glow cleanly aligned horizontally along the cloud base while facing camera
  vec3 upAxis = normalize(uVertAxis);
  vec3 rightRaw = cross(upAxis, viewDir);
  float rLenSq = dot(rightRaw, rightRaw);
  vec3 rightAxis = rLenSq > 1e-5 ? rightRaw * inversesqrt(rLenSq) : normalize(uHorizAxis);
  vec3 orthoUp = cross(viewDir, rightAxis);

  vec3 worldPos = uCenter
    + rightAxis * (position.x * uSize.x)
    + orthoUp * (position.y * uSize.y);
  vDist = dist;
  ${SKY_DISCHARGE_POSITION}
}
`;

const BOLT_CLOUD_PUFF_FRAG = /* glsl */ `
precision highp float;

in vec2 vUv;
in float vDist;

uniform float uIntensity;
uniform float uSeed;
uniform vec3 uBoltColor;

layout(location = 0) out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  if (uIntensity <= 0.004) discard;
  if (abs(vUv.x) >= 1.0 || abs(vUv.y) >= 1.0) discard;

  // Horizontally stretched billowing cloud-belly texture (aspect ~3.5:1 along cloud underside!)
  vec2 p = vec2(vUv.x * 3.4, vUv.y * 1.45) + vec2(uSeed * 19.3, uSeed * 7.7);
  vec2 warp = vec2(vnoise(p + vec2(1.7, 5.2)), vnoise(p + vec2(6.3, 2.4))) - 0.5;
  vec2 q = vUv + warp * vec2(0.16, 0.24);

  // Soft wide horizontal shelf + crisp pinpoint emergence glare right where trunk pierces cloud base
  float horizBell = exp(-(q.x * q.x) * 3.6) * smoothstep(1.0, 0.08, abs(q.x));
  float vertShelf = exp(-(q.y * q.y) * 5.2) * smoothstep(1.0, 0.12, abs(q.y));
  // Subtle underside asymmetry: brighter flat cloud belly slightly above emergence center
  float bellyFlat = exp(-((q.y - 0.08) * (q.y - 0.08)) * 9.5) * exp(-(q.x * q.x) * 5.2);
  float emergenceCore = exp(-(q.x * q.x * 16.0 + q.y * q.y * 28.0));

  float cloudTex = vnoise(p * 1.55 + warp * 1.4) * 0.62 + vnoise(p * 3.2 - warp * 1.1) * 0.38;
  float puff = (horizBell * vertShelf * (0.48 + 0.72 * cloudTex) + bellyFlat * 0.45 + emergenceCore * 0.65);

  // Luminous atmospheric purple/lavender/cyan cloud-belly scatter -> incandescent emergence glint
  vec3 bellyHue = mix(uBoltColor * vec3(0.76, 0.52, 1.24), vec3(0.62, 0.34, 1.08), 0.34);
  vec3 col = mix(bellyHue, mix(uBoltColor, vec3(0.98, 0.96, 1.0), 0.55), clamp(emergenceCore * 0.85 + bellyFlat * 0.35, 0.0, 1.0));

  float distFade = exp(-vDist * 0.00054);
  vec3 hdr = col * puff * uIntensity * distFade;
  fragColor = vec4(hdr, 0.0);
}
`;

// ---------------------------------------------------------------------------
// GLSL3 Shaders — 2. NASA Juno Red Sprites & Blue Jets (Upper-Atmosphere TLEs)
// ---------------------------------------------------------------------------

const TLE_RIBBON_VERT = /* glsl */ `
in vec3 aOther;
in vec4 aRibbon; // x: sideSign (-1/+1), y: endSign (0/1), z: halfWidth, w: tier (0=core..1=tendril)
in vec4 aMeta;   // x: heightGrad (0=bottom..1=crown), y: tipTaper (0..1), z: segLength, w: seed

out vec2 vCapsuleUv;
out float vSegRatio;
out float vHeightGrad;
out float vTipTaper;
out float vTier;
out float vSeed;
out float vDist;

uniform float uKind;

void main() {
  float sideSign = aRibbon.x;
  float endSign = aRibbon.y;
  float baseHalfWidth = aRibbon.z;
  float tier = aRibbon.w;
  float segLen = max(aMeta.z, 0.001);

  vec3 p0 = endSign < 0.5 ? position : aOther;
  vec3 p1 = endSign < 0.5 ? aOther : position;
  vec3 segDir = normalize(p1 - p0 + vec3(0.0, 1e-6, 0.0));

  vec3 midPt = 0.5 * (p0 + p1);
  vec3 toCam = cameraPosition - midPt;
  float camDist = max(length(toCam), 1.0);
  vec3 viewDir = toCam / camDist;

  vec3 sideRaw = cross(segDir, viewDir);
  float sideLenSq = dot(sideRaw, sideRaw);
  vec3 sideDir;
  if (sideLenSq > 1e-5) {
    sideDir = sideRaw * inversesqrt(sideLenSq);
  } else {
    vec3 refAxis = abs(viewDir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    sideDir = normalize(cross(refAxis, viewDir));
  }

  // Photoreal dielectric-walk angular contrast matching LIGHTNING_VERT:
  // Red Sprites (uKind=0): delicate ruby-crimson core streamers (0.0028) -> hairline 0.8-1.5px violet capillaries (0.00095)
  // Blue Jets (uKind=1): crisp cyan-white plasma fountain core (0.0036) -> hairline cobalt/UV tendrils (0.0010)
  float tierCurve = pow(max(1e-5, tier), 0.55);
  float angularCore = mix(0.0028, 0.0036, uKind);
  float angularTip = mix(0.00095, 0.0010, uKind);
  float minAngularWidth = camDist * mix(angularCore, angularTip, tierCurve);
  float halfWidth = max(baseHalfWidth, minAngularWidth);

  float capPad = 0.44;
  float endOffset = (endSign * 2.0 - 1.0) * halfWidth * capPad;
  vec3 worldPos = position + segDir * endOffset + sideDir * (sideSign * halfWidth);

  float segRatio = segLen / max(halfWidth, 0.001);
  vCapsuleUv = vec2(sideSign, endSign < 0.5 ? -capPad : segRatio + capPad);
  vSegRatio = segRatio;
  vHeightGrad = aMeta.x;
  vTipTaper = aMeta.y;
  vTier = tier;
  vSeed = aMeta.w;
  vDist = length(cameraPosition - worldPos);

  ${SKY_DISCHARGE_POSITION}
}
`;

const TLE_RIBBON_FRAG = /* glsl */ `
precision highp float;

in vec2 vCapsuleUv;
in float vSegRatio;
in float vHeightGrad;
in float vTipTaper;
in float vTier;
in float vSeed;
in float vDist;

uniform float uTime;
uniform float uEnvelope;
uniform float uPeakPower;
uniform float uKind; // 0.0 = Red Sprite dendritic carrot/jellyfish, 1.0 = Blue Jet dielectric fountain
uniform vec3 uColorLow;
uniform vec3 uColorMid;
uniform vec3 uColorHigh;

layout(location = 0) out vec4 fragColor;

void main() {
  if (uEnvelope <= 0.002) discard;

  // Seamless joint-pinned multi-octave sub-pixel plasma micro-wiggle (matches LIGHTNING_FRAG!)
  float segFrac = clamp(vCapsuleUv.y / max(vSegRatio, 0.01), 0.0, 1.0);
  float jointPin = sin(segFrac * 3.14159265);
  float wiggle = (
    sin(vCapsuleUv.y * 6.4 + vSeed * 37.0) * 0.072 +
    sin(vCapsuleUv.y * 15.8 - vSeed * 19.0) * 0.036 +
    sin(vCapsuleUv.y * 29.2 + vSeed * 61.0) * 0.015
  ) * jointPin;

  float latX = vCapsuleUv.x + wiggle;
  float clampedY = clamp(vCapsuleUv.y, 0.0, vSegRatio);
  float d = length(vec2(latX, vCapsuleUv.y - clampedY));
  if (d >= 1.0) discard;

  // Smooth core emergence & vanishing gossamer capillary tips
  float coreTaper = mix(
    smoothstep(0.0, 0.07, vTipTaper) * (1.0 - smoothstep(0.55, 1.0, vTipTaper) * 0.88),
    smoothstep(0.0, 0.04, vTipTaper) * (1.0 - smoothstep(0.66, 1.0, vTipTaper) * 0.90),
    uKind
  );
  float subTaper = 1.0 - smoothstep(0.42, 1.0, vTipTaper) * 0.95;
  float endTaper = vTier < 0.12 ? coreTaper : subTaper;
  // Silky lower violet capillary dissolve on Red Sprites
  float capillaryFade = mix(smoothstep(0.0, 0.24, vHeightGrad), 1.0, uKind);
  float tipFade = endTaper * capillaryFade;
  if (tipFade <= 0.002) discard;

  // Organic dielectric kink brightness undulation + high-altitude streamer shimmer
  float beadWave = 0.5 + 0.5 * sin(vHeightGrad * 145.0 + vSeed * 43.7) * cos(vHeightGrad * 63.0 - vSeed * 17.3);
  float kinkUndulate = 0.76 + 0.38 * beadWave + 0.16 * sin(vHeightGrad * 54.0 - uTime * 36.0 + vSeed * 21.7);

  // Extreme core-vs-capillary sharpness & brightness contrast (zero thick pink/blue fuzz on tendrils!)
  float isSub = smoothstep(0.0, 0.25, vTier);
  float tierPower = mix(1.0, mix(0.46, 0.16, smoothstep(0.32, 0.96, vTier)), isSub);
  float edgeSoft = smoothstep(1.0, 0.04, d);

  float coreExp = mix(mix(52.0, 114.0, isSub), mix(58.0, 122.0, isSub), uKind);
  float sheathExp = mix(mix(13.5, 32.0, isSub), mix(15.0, 34.0, isSub), uKind);
  float haloExp = mix(3.4, 7.8, isSub);
  float core = exp(-d * d * coreExp);
  float sheath = exp(-d * d * sheathExp);
  float halo = exp(-d * d * haloExp) * edgeSoft;

  // Rich 3-stop spectral gradient:
  // Red Sprite: violet-magenta capillaries -> deep ruby-crimson core -> blazing scarlet crown
  // Blue Jet: incandescent cyan-white anvil exit -> electric cobalt mid -> ultraviolet dendritic summit
  vec3 gradCol = vHeightGrad < 0.52
    ? mix(uColorLow, uColorMid, vHeightGrad / 0.52)
    : mix(uColorMid, uColorHigh, (vHeightGrad - 0.52) / 0.48);

  // Keep Red Sprite core deeply saturated ruby-crimson (avoid AgX pastel pink/white washout!)
  vec3 spriteCoreTint = mix(gradCol, vec3(1.0, 0.22, 0.28), mix(0.24, 0.10, isSub));
  vec3 jetCoreTint = mix(gradCol, vec3(0.96, 0.98, 1.0), mix(0.76, 0.42, isSub));
  vec3 hotCore = mix(spriteCoreTint, jetCoreTint, uKind);

  float energy = uEnvelope * uPeakPower * tierPower * tipFade * kinkUndulate;

  vec3 hdr =
    hotCore * core * energy * mix(1.05, 1.18, uKind) +
    gradCol * sheath * energy * mix(0.32, 0.36, uKind) * mix(1.0, 0.62, isSub) +
    uColorMid * halo * energy * mix(0.065, 0.085, uKind) * mix(1.0, 0.35, isSub);

  float distAtten = exp(-vDist * 0.00046);
  fragColor = vec4(hdr * distAtten, 0.0);
}
`;

// Volumetric Mesospheric Halo (Red Sprite wide horizontal ruby halo / Blue Jet diffuse conical plasma veil)
const TLE_HALO_VERT = /* glsl */ `
uniform vec3 uOrigin;
uniform vec3 uAxis;   // Upward axis of the Sprite or Blue Jet
uniform vec2 uSize;   // x: width, y: height

out vec2 vUv;
out float vDist;

void main() {
  vUv = uv;
  vec3 toCam = cameraPosition - uOrigin;
  float dist = max(length(toCam), 1.0);
  vec3 viewDir = toCam / dist;

  vec3 upAxis = normalize(uAxis);
  vec3 sideRaw = cross(upAxis, viewDir);
  float sideLenSq = dot(sideRaw, sideRaw);
  vec3 rightAxis = sideLenSq > 1e-5
    ? sideRaw * inversesqrt(sideLenSq)
    : normalize(cross(abs(viewDir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), viewDir));

  vec3 worldPos = uOrigin
    + rightAxis * (position.x * uSize.x)
    + upAxis * (position.y * uSize.y);
  vDist = dist;
  ${SKY_DISCHARGE_POSITION}
}
`;

const TLE_HALO_FRAG = /* glsl */ `
precision highp float;

in vec2 vUv;
in float vDist;

uniform float uTime;
uniform float uIntensity;
uniform float uKind; // 0 = Red Sprite horizontal mesospheric halo, 1 = Blue Jet diffuse conical plasma veil
uniform vec3 uColorA;
uniform vec3 uColorB;

layout(location = 0) out vec4 fragColor;

float tleHash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float tleVnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(tleHash21(i), tleHash21(i + vec2(1.0, 0.0)), u.x),
    mix(tleHash21(i + vec2(0.0, 1.0)), tleHash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  if (uIntensity <= 0.004) discard;

  vec2 p = vUv * 2.0 - 1.0; // x in [-1, 1], y in [-1, 1]
  float shape = 0.0;
  vec3 col = uColorA;

  if (uKind < 0.5) {
    // Wide, soft horizontal ruby-red diffuse mesospheric sprite halo hovering over the dendritic crown
    if (abs(p.x) >= 1.0 || abs(p.y) >= 1.0) discard;
    vec2 np = vec2(p.x * 2.8, p.y * 1.9) + vec2(uTime * 0.35, -uTime * 0.22);
    vec2 warp = vec2(tleVnoise(np + vec2(1.4, 3.7)), tleVnoise(np + vec2(5.8, 2.1))) - 0.5;
    vec2 q = p + warp * vec2(0.14, 0.18);

    float horizBell = exp(-(q.x * q.x) * 3.4) * smoothstep(1.0, 0.10, abs(q.x));
    float vertDisk = exp(-((q.y - 0.06) * (q.y - 0.06)) * 5.8) * smoothstep(1.0, 0.12, abs(q.y));
    float upperCrown = exp(-(q.x * q.x * 5.2 + (q.y - 0.14) * (q.y - 0.14) * 11.0));
    float veilTex = tleVnoise(np * 1.4 + warp * 1.2) * 0.62 + tleVnoise(np * 2.9 - warp * 0.9) * 0.38;

    shape = horizBell * vertDisk * (0.58 + 0.56 * veilTex) + upperCrown * 0.34;
    col = mix(uColorA, uColorB, smoothstep(-0.35, 0.55, p.y) * 0.72 + upperCrown * 0.28);
  } else {
    // Soft diffuse upward-flaring conical sapphire-ultraviolet plasma veil wrapping the dielectric fountain
    float h = clamp(vUv.y, 0.0, 1.0); // 0 = below base padding, 0.10 = anvil exit, 1 = upper flaring UV cone
    float hCone = max(1e-5, (h - 0.08) / 0.92);
    float halfBeamWidth = mix(0.065, 0.58, pow(hCone, 0.88));
    float dx = abs(p.x) / max(halfBeamWidth, 0.02);
    if (dx >= 1.35) discard;

    vec2 np = vec2(p.x * 4.2 / max(halfBeamWidth, 0.12), h * 5.5 - uTime * 2.4);
    float veilTex = tleVnoise(np) * 0.60 + tleVnoise(np * 2.1 + vec2(3.1, -uTime * 3.2)) * 0.40;

    float coreVeil = exp(-dx * dx * 3.6) * smoothstep(1.35, 0.15, dx);
    float exitGlow = exp(-(p.x * p.x * 55.0 + (h - 0.10) * (h - 0.10) * 140.0)) * smoothstep(0.0, 0.08, h) * 0.72;
    float vertMask = smoothstep(0.0, 0.15, h) * smoothstep(1.0, 0.24, h);

    shape = coreVeil * vertMask * (0.52 + 0.62 * veilTex) + exitGlow;
    col = mix(uColorA, uColorB, pow(hCone, 0.72));
    col = mix(col, vec3(0.78, 0.96, 1.0), clamp(exitGlow * 0.75, 0.0, 0.75));
  }

  float distFade = exp(-vDist * 0.00048);
  vec3 hdr = col * shape * uIntensity * distFade;
  fragColor = vec4(hdr, 0.0);
}
`;

// ---------------------------------------------------------------------------
// GLSL3 Shaders — 3. Expanding 3D Bioluminescent Sonar Shell & Filament Rings
// ---------------------------------------------------------------------------

const SONAR_SHELL_VERT = /* glsl */ `
uniform float uTime;
uniform float uRadius;
uniform float uProgress;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vLocalDir;

void main() {
  vec3 dir = normalize(position);
  vLocalDir = dir;

  float wave1 = sin(dir.x * 9.0 + dir.y * 7.0 - uTime * 3.4);
  float wave2 = cos(dir.z * 8.0 - dir.y * 6.0 + uTime * 2.7);
  float displace = (wave1 * wave2) * 0.012 * (0.35 + 0.65 * uProgress);

  vec3 displaced = position * (1.0 + displace);
  vec4 world = modelMatrix * vec4(displaced, 1.0);
  vWorldPos = world.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * dir);

  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const SONAR_SHELL_FRAG = /* glsl */ `
precision highp float;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vLocalDir;

uniform float uTime;
uniform float uStrength;
uniform float uProgress;
uniform vec3 uForwardDir;

layout(location = 0) out vec4 fragColor;

float organicCaustics(vec3 p, float t) {
  float w1 = sin(p.x * 13.0 + sin(p.y * 8.0 + t * 1.9) * 1.4 + t * 2.1);
  float w2 = sin(p.y * 15.0 + cos(p.z * 10.0 - t * 1.6) * 1.3 - t * 1.7);
  float w3 = sin((p.z + p.x) * 12.0 + sin(p.y * 9.0 - t * 2.3) * 1.2 + t * 1.4);
  float interference = abs(w1 + w2 + w3) * 0.3333;
  float ridge = pow(max(1e-5, 1.0 - clamp(interference, 0.0, 1.0)), 6.5);
  float fine = pow(max(1e-5, 0.5 + 0.5 * sin((p.x - p.z) * 28.0 + w1 * 2.5 - t * 3.2)), 7.5) * 0.42;
  return ridge + fine;
}

void main() {
  if (uStrength <= 0.002) discard;

  vec3 toCam = cameraPosition - vWorldPos;
  float camDist = length(toCam);
  vec3 V = toCam / max(camDist, 0.001);
  vec3 N = normalize(vWorldNormal);

  float nearFade = smoothstep(10.0, 48.0, camDist);

  float ndv = abs(dot(N, V));
  float oneMinusNdv = max(1e-5, 1.0 - ndv);
  float fresnel = pow(oneMinusNdv, 3.2);
  float outerRim = pow(oneMinusNdv, 6.0);

  vec3 dirN = normalize(vLocalDir);
  vec3 fwdN = normalize(uForwardDir);
  float fwdAlign = dot(dirN, fwdN);

  float targetAlign = mix(0.96, 0.72, smoothstep(0.0, 0.85, uProgress));
  float leadDelta = (fwdAlign - targetAlign) / 0.055;
  float midDelta = (fwdAlign - (targetAlign - 0.14)) / 0.095;
  float leadCrest = exp(-(leadDelta * leadDelta)) * 0.85;
  float midShell = exp(-(midDelta * midDelta)) * 0.42;
  float domeMask = smoothstep(0.32, 0.98, fwdAlign) * (0.18 + 0.82 * (1.0 - smoothstep(0.84, 1.0, fwdAlign)));

  float caustics = organicCaustics(dirN, uTime);
  float latRipple = 0.65 + 0.35 * sin(fwdAlign * 48.0 - uTime * 9.5);
  float causticField = domeMask * (0.04 + 0.96 * caustics)
                     + leadCrest * (0.22 + 0.95 * caustics)
                     + midShell * caustics * 0.62;
  float filament = (fresnel * (0.32 + 1.15 * caustics) + causticField * 0.52) * latRipple;

  vec3 cyanBase = vec3(0.05, 0.95, 1.48);
  vec3 aquaCrest = vec3(0.38, 1.85, 2.25);
  vec3 violetEdge = vec3(0.28, 0.55, 1.85);

  vec3 col = mix(cyanBase, violetEdge, clamp(outerRim * 0.6 + midShell * 0.3, 0.0, 1.0));
  col = mix(col, aquaCrest, clamp(caustics * 0.65 + leadCrest * 0.45 + outerRim * 0.3, 0.0, 1.0));

  float distFade = exp(-camDist * 0.00095);
  vec3 hdr = col * filament * uStrength * nearFade * distFade * 0.38;

  fragColor = vec4(hdr, 0.0);
}
`;

const SONAR_RING_VERT = /* glsl */ `
uniform float uTime;
uniform float uRingRadius;
uniform float uRingThickness;

out vec2 vUv;
out float vCamDist;

void main() {
  float theta = uv.x * 6.28318530718;
  float radialSide = position.z;

  float wobble = sin(theta * 6.0 - uTime * 3.8) * 0.028 + cos(theta * 11.0 + uTime * 2.5) * 0.014;
  float r = uRingRadius * (1.0 + wobble) + radialSide * uRingThickness;
  float zWave = sin(theta * 5.0 + uTime * 4.2) * uRingThickness * 0.45;

  vec3 localPos = vec3(position.x * r, position.y * r, zWave);
  vec4 worldPos = modelMatrix * vec4(localPos, 1.0);

  vUv = uv;
  vCamDist = length(cameraPosition - worldPos.xyz);

  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const SONAR_RING_FRAG = /* glsl */ `
precision highp float;

in vec2 vUv;
in float vCamDist;

uniform float uTime;
uniform float uStrength;
uniform float uOpacityScale;

layout(location = 0) out vec4 fragColor;

void main() {
  if (uStrength <= 0.002) discard;

  float radial = abs(vUv.y * 2.0 - 1.0);
  if (radial >= 1.0) discard;

  float theta = vUv.x * 6.28318530718;
  float waveShift = sin(theta * 8.0 - uTime * 4.5) * 0.14;
  float rCore = (radial - abs(waveShift)) * 7.8;
  float rSec = (radial + abs(waveShift) * 0.7) * 9.2;
  float coreRibbon = exp(-(rCore * rCore));
  float secondStrand = exp(-(rSec * rSec)) * 0.45;
  float outerHalo = exp(-radial * radial * 5.4) * smoothstep(1.0, 0.08, radial);

  float shimmer = 0.62 + 0.38 * sin(theta * 14.0 + uTime * 6.2) * cos(theta * 5.0 - uTime * 3.1);
  float nearFade = smoothstep(5.0, 26.0, vCamDist);
  float distFade = exp(-vCamDist * 0.00115);

  vec3 aqua = vec3(0.08, 1.18, 1.68);
  vec3 crest = vec3(0.55, 2.05, 2.38);
  vec3 col = mix(aqua, crest, clamp(coreRibbon * 0.68, 0.0, 1.0));

  vec3 hdr = col * (coreRibbon * 0.78 + secondStrand * 0.45 + outerHalo * 0.14) * shimmer * uStrength * uOpacityScale * nearFade * distFade;
  fragColor = vec4(hdr, 0.0);
}
`;

// ---------------------------------------------------------------------------
// GLSL3 Shaders — 4. Infinite 3D Bioluminescent Spores ("Sagan Sinkers")
// ---------------------------------------------------------------------------

const SPORE_VERT = /* glsl */ `
in vec3 aBasePos;  // Seeded in [0, BOX_SIZE)
in vec4 aProps;    // x: size, y: phase, z: species (0..1), w: pulseFreq

uniform float uTime;
uniform vec3 uCameraPos;
uniform vec3 uCamMod;
uniform vec3 uWindMod;
uniform float uBoxSize;
uniform float uBiolumBoost;

uniform vec3 uSonarOrigin;
uniform float uSonarRadius;
uniform float uSonarStrength;

out vec2 vUv;
out float vAlpha;
out float vSpecies;
out float vPulse;
out float vSonarExcite;

void main() {
  float halfBox = uBoxSize * 0.5;
  float phase = aProps.y;
  float freq = aProps.w;

  vec3 bioDrift = vec3(
    sin(uTime * (0.28 + freq * 0.12) + phase * 6.2831) * 5.5,
    cos(uTime * (0.22 + freq * 0.10) + phase * 9.4247) * 4.2,
    sin(uTime * (0.25 + freq * 0.11) + phase * 4.7123) * 5.5
  );

  vec3 rel = mod(aBasePos + uWindMod + bioDrift - uCamMod + halfBox, uBoxSize) - halfBox;
  vec3 worldPos = uCameraPos + rel;

  float maxAxis = max(abs(rel.x), max(abs(rel.y), abs(rel.z)));
  float edgeFade = smoothstep(halfBox, halfBox * 0.62, maxAxis);
  float dist = length(rel);
  float radFade = smoothstep(halfBox * 1.02, halfBox * 0.58, dist);
  float nearFade = smoothstep(2.2, 8.5, dist);
  float alpha = edgeFade * radFade * nearFade;

  // Vertex-cull behind-camera or faded particles (keeps 4,400 living motes locked at 60 FPS!)
  float viewZ = (viewMatrix * vec4(worldPos, 1.0)).z;
  if (viewZ > 4.0 || alpha < 0.005) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vAlpha = 0.0;
    return;
  }

  float sonarExcite = 0.0;
  if (uSonarStrength > 0.005) {
    float distToSonar = length(worldPos - uSonarOrigin);
    float delta = distToSonar - uSonarRadius;
    float dNorm = delta / 24.0;
    float waveFront = exp(-(dNorm * dNorm));
    float wake = smoothstep(-135.0, -10.0, delta) * (1.0 - smoothstep(-10.0, 20.0, delta)) * 0.68;
    sonarExcite = max(waveFront, wake) * uSonarStrength;
  }

  float pulse = 0.45 + 0.55 * sin(uTime * (1.1 + freq * 1.8) + phase * 25.1327);
  float size = aProps.x * (0.85 + 0.25 * pulse + sonarExcite * 0.58);
  size = max(size, dist * 0.0026);

  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 quadWorld = worldPos + (camRight * position.x + camUp * position.y) * size;

  vUv = position.xy * 2.0;
  vAlpha = alpha;
  vSpecies = aProps.z;
  vPulse = pulse;
  vSonarExcite = sonarExcite;

  gl_Position = projectionMatrix * viewMatrix * vec4(quadWorld, 1.0);
}
`;

const SPORE_FRAG = /* glsl */ `
precision highp float;

in vec2 vUv;
in float vAlpha;
in float vSpecies;
in float vPulse;
in float vSonarExcite;

uniform float uBiolumBoost;
uniform float uLightningFlash;
uniform vec3 uLightningColor;
uniform vec3 uAccentColor;
uniform float uAccentMix;
uniform vec4 uParticleProfile; // x: sunlitDust, y: volcanicAsh, z: iceFlurry, w: abyssMarineSnow

layout(location = 0) out vec4 fragColor;

void main() {
  if (vAlpha <= 0.004) discard;
  float r2 = dot(vUv, vUv);
  if (r2 >= 1.0) discard;

  float core = exp(-r2 * 24.0);
  float aura = exp(-r2 * 4.8) * smoothstep(1.0, 0.15, sqrt(r2));

  vec3 amberCol = vec3(2.55, 1.52, 0.42);
  vec3 cyanCol = vec3(0.32, 2.05, 2.65);
  vec3 violetCol = vec3(1.78, 0.58, 2.55);

  vec3 baseCol;
  if (vSpecies < 0.44) {
    baseCol = mix(amberCol, vec3(2.85, 2.15, 0.95), vSpecies / 0.44);
  } else if (vSpecies < 0.78) {
    baseCol = mix(cyanCol, vec3(0.65, 2.55, 2.35), (vSpecies - 0.44) / 0.34);
  } else {
    baseCol = mix(violetCol, vec3(2.35, 0.85, 2.25), (vSpecies - 0.78) / 0.22);
  }

  // Biome-adaptive living atmospheric micro-particles (sunlit dust / volcanic cinders / ice flurry / marine snow!)
  vec3 dustCol = mix(vec3(2.35, 1.85, 1.05), vec3(2.75, 2.25, 1.48), vSpecies);
  vec3 emberCol = mix(vec3(2.85, 0.76, 0.14), vec3(2.55, 0.28, 0.08), vSpecies);
  vec3 frostCol = mix(vec3(1.55, 2.28, 2.85), vec3(2.45, 2.55, 2.85), vSpecies);
  vec3 marineCol = mix(vec3(0.68, 2.15, 1.95), vec3(1.95, 2.18, 1.88), vSpecies);

  baseCol = mix(baseCol, dustCol, clamp(uParticleProfile.x * 0.58, 0.0, 0.65));
  baseCol = mix(baseCol, emberCol, clamp(uParticleProfile.y * 0.72, 0.0, 0.78));
  baseCol = mix(baseCol, frostCol, clamp(uParticleProfile.z * 0.68, 0.0, 0.74));
  baseCol = mix(baseCol, marineCol, clamp(uParticleProfile.w * 0.52, 0.0, 0.58));

  // Gently harmonize a fraction of spores with biome accent
  baseCol = mix(baseCol, uAccentColor * 2.1, uAccentMix * 0.26);

  vec3 sonarCol = mix(vec3(0.18, 2.25, 2.85), vec3(2.45, 2.15, 0.95), step(0.55, vSpecies) * 0.45);
  vec3 col = mix(baseCol, sonarCol, clamp(vSonarExcite * 0.80, 0.0, 1.0));
  col += uLightningColor * uLightningFlash * 0.45;

  float emberPulse = mix(1.0, 0.55 + 0.95 * vPulse * vPulse, clamp(uParticleProfile.y, 0.0, 1.0));
  float bioScale = clamp(uBiolumBoost, 0.65, 2.6);
  float intensity = (0.40 + 0.60 * vPulse) * bioScale * emberPulse * (1.0 + vSonarExcite * 2.15);
  vec3 hdr = col * (core * 1.38 + aura * 0.40) * intensity * vAlpha;
  if (any(isnan(hdr)) || any(isinf(hdr))) hdr = vec3(0.0);
  hdr = clamp(hdr, vec3(0.0), vec3(14.0));

  fragColor = vec4(hdr, 0.0);
}
`;

// ---------------------------------------------------------------------------
// GLSL3 Shaders — 5. High-Speed Jovian Wind Dust, Ice Crystals & Storm Rain
// ---------------------------------------------------------------------------

const STREAK_VERT = /* glsl */ `
in vec3 aBasePos;
in vec4 aProps; // x: size, y: speedBand, z: kind (0..1 dust->ice->rain), w: phase

uniform float uTime;
uniform vec3 uCameraPos;
uniform vec3 uCamMod;
uniform vec3 uWindModA;
uniform vec3 uWindModB;
uniform vec3 uWindVel;
uniform vec3 uCameraVel;
uniform float uBoxSize;
uniform float uStormIntensity;
uniform float uBoostAmount;
uniform float uRainDensity;
uniform vec3 uRainProfile;
uniform float uEddyPower;
uniform float uFallSpeed;
uniform float uAirVisibility;
uniform float uGlintBoost;
uniform vec3 uSunDir;

uniform vec3 uSonarOrigin;
uniform float uSonarRadius;
uniform float uSonarStrength;

out vec2 vUv;
out float vAlpha;
out float vKind;
out float vSpeedFactor;
out float vSonarHit;
out float vGlint;

void main() {
  float halfBox = uBoxSize * 0.5;
  float isFastBand = step(0.5, aProps.y);
  float speedScale = mix(0.82, 1.32, isFastBand);
  vec3 windMod = mix(uWindModA, uWindModB, isFastBand);
  float phase = aProps.w;

  vec3 shearDrift = vec3(
    sin(uTime * 0.65 + phase * 12.566) * (2.2 + uStormIntensity * 4.0),
    cos(uTime * 0.85 + phase * 18.849) * (1.6 + uStormIntensity * 3.5),
    sin(uTime * 0.55 + phase * 9.424) * (2.2 + uStormIntensity * 4.0)
  );

  float eddy = 0.55 + uEddyPower * (0.65 + 0.65 * uRainProfile.x);
  vec3 rel = mod(aBasePos + windMod + shearDrift * eddy - uCamMod + halfBox, uBoxSize) - halfBox;
  vec3 worldPos = uCameraPos + rel;

  float maxAxis = max(abs(rel.x), max(abs(rel.y), abs(rel.z)));
  float edgeFade = smoothstep(halfBox, halfBox * 0.65, maxAxis);
  float dist = length(rel);
  float radFade = smoothstep(halfBox * 1.02, halfBox * 0.60, dist);
  float nearFade = smoothstep(2.4, 7.5, dist);
  float alpha = edgeFade * radFade * nearFade;

  // Vertex-cull behind-camera or faded streaks/motes (keeps 5,200 atmospheric streaks locked at 60 FPS!)
  float viewZ = (viewMatrix * vec4(worldPos, 1.0)).z;
  if (viewZ > 6.0 || alpha < 0.005) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vAlpha = 0.0;
    return;
  }

  // Differentiate the same drift that moves the particles. The two bands
  // share a gust front, with eddies knocking the fine mist farther off axis.
  vec3 particleVel = uWindVel * speedScale;
  float rainPull = min(uRainDensity, 1.3);
  float wet = smoothstep(0.02, 0.64, rainPull);
  vec3 mixRain = uRainProfile * wet;
  particleVel.y -= uFallSpeed * mix(1.0, 1.35, isFastBand);
  vec3 driftVel = vec3(
    0.65 * cos(uTime * 0.65 + phase * 12.566) * (2.2 + uStormIntensity * 4.0),
    -0.85 * sin(uTime * 0.85 + phase * 18.849) * (1.6 + uStormIntensity * 3.5),
    0.55 * cos(uTime * 0.55 + phase * 9.424) * (2.2 + uStormIntensity * 4.0)
  );
  particleVel += driftVel * eddy;
  float curtain = sin(dot(worldPos.xz, vec2(0.053, 0.084)) - uTime * 1.4 + worldPos.y * 0.026);
  alpha *= uAirVisibility * mix(0.55, 0.83 + 0.37 * curtain, wet);

  vec3 relVel = particleVel - uCameraVel;

  float speed = length(relVel);
  vec3 streakDir = speed > 0.25 ? (relVel / speed) : vec3(1.0, -0.15, 0.0);

  vec3 toCam = cameraPosition - worldPos;
  float camDist = max(length(toCam), 0.5);
  vec3 viewDir = toCam / camDist;

  // High-altitude sunlit ice/dust mote glints (twinkling golden-ivory pinpoints in Cosmos Twilight & sunlit canyons!)
  float sunBacklit = pow(max(1e-5, max(dot(-viewDir, uSunDir), 0.0)), 2.4);
  float twinkleWave = max(1e-5, abs(sin(uTime * (2.3 + aProps.y * 3.9) + phase * 47.3)));
  float moteTwinkle = pow(twinkleWave, 10.0);
  float glint = (0.14 + 0.86 * moteTwinkle) * (0.42 + 1.18 * sunBacklit) * uGlintBoost * smoothstep(0.32, 0.90, aProps.z);

  float alignCos = abs(dot(streakDir, viewDir));
  float perpFactor = sqrt(max(0.0, 1.0 - alignCos * alignCos));

  vec3 sideRaw = cross(streakDir, viewDir);
  float sideLenSq = dot(sideRaw, sideRaw);
  vec3 sideDir;
  if (sideLenSq > 1e-5) {
    sideDir = sideRaw * inversesqrt(sideLenSq);
  } else {
    vec3 refAxis = abs(viewDir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    sideDir = normalize(cross(refAxis, viewDir));
  }

  float baseSize = aProps.x;
  float speedNorm = clamp(speed / 120.0, 0.0, 2.8);
  float stretch = baseSize * (1.2 + speed * (0.042 + uBoostAmount * 0.088 + rainPull * 0.052));
  stretch = clamp(stretch, baseSize * 1.1, 14.5 + uBoostAmount * 14.0);
  // Calm glinting high-altitude motes stay crisp & gem-like rather than over-stretched rain needles
  float calmMoteMix = clamp(glint * 0.72, 0.0, 0.78) * (1.0 - clamp(rainPull * 1.65 + uBoostAmount * 0.9, 0.0, 1.0));
  stretch = mix(stretch, baseSize * 1.65, calmMoteMix);
  float finalHalfLen = mix(baseSize * 1.25, stretch * 0.5, smoothstep(0.05, 0.38, perpFactor));

  float halfWidth = max(baseSize * (0.28 + 0.16 * (1.0 - clamp(rainPull, 0.0, 1.0)) + calmMoteMix * 0.25), camDist * 0.0019);

  // Hail is short and faceted. Charged and liquid drops trail narrow tails.
  float needle = wet * (1.0 - uRainProfile.x - uRainProfile.y);
  finalHalfLen *= 1.0 + 0.86 * needle - 0.62 * mixRain.x;
  finalHalfLen = mix(finalHalfLen, halfWidth * 1.62, mixRain.y);
  halfWidth *= 1.0 + 0.45 * mixRain.y - 0.38 * needle;
  vec3 quadWorld = worldPos
    + streakDir * (position.x * 2.0 * finalHalfLen)
    + sideDir * (position.y * 2.0 * halfWidth);

  float sonarHit = 0.0;
  if (uSonarStrength > 0.005) {
    float dSonar = (length(worldPos - uSonarOrigin) - uSonarRadius) / 28.0;
    sonarHit = exp(-(dSonar * dSonar)) * uSonarStrength;
  }

  vUv = position.xy * 2.0;
  vAlpha = alpha;
  vKind = aProps.z;
  vSpeedFactor = clamp(speedNorm * 0.6 + uBoostAmount * 0.75 + rainPull * 0.45, 0.0, 1.8);
  vSonarHit = sonarHit;
  vGlint = glint;

  gl_Position = projectionMatrix * viewMatrix * vec4(quadWorld, 1.0);
}
`;

const STREAK_FRAG = /* glsl */ `
precision highp float;

in vec2 vUv;
in float vAlpha;
in float vKind;
in float vSpeedFactor;
in float vSonarHit;
in float vGlint;

uniform vec3 uCloudLit;
uniform vec3 uSunColor;
uniform vec3 uLightningColor;
uniform float uStormIntensity;
uniform float uRainDensity;
uniform vec3 uRainProfile;
uniform float uBoostAmount;
uniform float uLightningFlash;
uniform vec4 uParticleProfile; // x: sunlitDust, y: volcanicAsh, z: iceFlurry, w: abyssMarineSnow

layout(location = 0) out vec4 fragColor;

void main() {
  if (vAlpha <= 0.004) discard;

  float r2 = vUv.x * vUv.x + vUv.y * vUv.y;
  if (r2 >= 1.0) discard;

  float along = smoothstep(1.0, 0.0, abs(vUv.x)) * (0.68 + 0.32 * smoothstep(-1.0, 0.65, vUv.x));
  float across = exp(-vUv.y * vUv.y * 5.2) * smoothstep(1.0, 0.1, abs(vUv.y));
  float shape = along * across;

  vec3 sunNorm = normalize(uSunColor + vec3(0.01));
  vec3 dustTint = mix(uCloudLit, sunNorm * 1.55, 0.44);
  vec3 iceTint = mix(uCloudLit, vec3(0.92, 0.97, 1.15), 0.68);
  vec3 rainTint = mix(vec3(0.62, 0.78, 1.08), uLightningColor, 0.45);

  float rainMix = clamp(uRainDensity * (0.56 + 0.48 * vKind), 0.0, 1.0);
  vec3 col = mix(dustTint, iceTint, smoothstep(0.25, 0.75, vKind));
  col = mix(col, rainTint, rainMix);

  // Biome-adaptive streak life: warm sunbeam dust, drifting glowing volcanic ash/cinders, crystal ice micro-flurry, deep marine snow
  vec3 cinderTint = mix(vec3(2.35, 0.62, 0.14), vec3(2.65, 0.32, 0.09), vKind);
  vec3 flurryTint = mix(vec3(1.25, 1.92, 2.35), vec3(1.95, 2.15, 2.45), vKind);
  vec3 marineTint = mix(vec3(0.55, 1.55, 1.48), vec3(1.45, 1.62, 1.38), vKind);
  col = mix(col, sunNorm * 1.75, clamp(uParticleProfile.x * 0.36 * (1.0 - rainMix), 0.0, 0.42));
  col = mix(col, cinderTint, clamp(uParticleProfile.y * 0.68 * (0.45 + 0.55 * vKind), 0.0, 0.74));
  col = mix(col, flurryTint, clamp(uParticleProfile.z * 0.58 * (0.40 + 0.60 * vKind), 0.0, 0.64));
  col = mix(col, marineTint, clamp(uParticleProfile.w * 0.45 * (1.0 - rainMix * 0.5), 0.0, 0.50));

  vec3 rain = uRainProfile * smoothstep(0.02, 0.68, uRainDensity);
  float facets = 1.0 - smoothstep(0.74, 0.95, abs(vUv.x) + 0.72 * abs(vUv.y));
  float split = step(0.14, vUv.x - vUv.y * 0.57);
  shape = mix(shape, facets * (0.23 + 0.68 * split), rain.y);
  shape = mix(shape, 0.39 * exp(-4.8 * r2), rain.x);
  float head = exp(-18.0 * (vUv.x - 0.36) * (vUv.x - 0.36) - 6.0 * vUv.y * vUv.y);
  shape += head * (rain.z * 1.75 + rainMix * 0.19);
  col = mix(col, vec3(0.78, 1.48, 1.98) + split * vec3(0.92, 0.58, 0.36), rain.y);
  col = mix(col, mix(vec3(2.3, 0.21, 0.08), vec3(1.45, 0.48, 2.3), vKind), rain.z);
  col += uLightningColor * (uLightningFlash * (1.2 + vKind * 1.1));
  col += vec3(0.32, 1.55, 2.05) * vSonarHit * 0.95;

  // Crisp pinpoint sunlit golden-white / volcanic cinder / ice-crystal sparkle
  float glintCore = exp(-r2 * 16.0);
  vec3 glintCol = mix(sunNorm * 2.25, vec3(1.85, 1.98, 2.35), smoothstep(0.68, 1.0, vKind));
  glintCol = mix(glintCol, vec3(2.85, 0.78, 0.16), clamp(uParticleProfile.y * 0.75, 0.0, 0.75));
  float extraGlint = vGlint + uParticleProfile.y * 0.45 * vKind + uParticleProfile.z * 0.42 * vKind;

  float opacity = (0.26 + vSpeedFactor * 0.30 + uBoostAmount * 0.34 + max(uStormIntensity, uRainDensity) * 0.24 + uLightningFlash * 0.42);
  vec3 hdr = (col * shape * opacity + glintCol * glintCore * extraGlint * 1.55) * vAlpha;
  if (any(isnan(hdr)) || any(isinf(hdr))) hdr = vec3(0.0);
  hdr = clamp(hdr, vec3(0.0), vec3(14.0));

  fragColor = vec4(hdr, 0.0);
}
`;

// ---------------------------------------------------------------------------
// GLSL3 Shaders — 6. Glittering Prismatic Diamond Rain Cascades (3,200 shards)
// ---------------------------------------------------------------------------

const DIAMOND_VERT = /* glsl */ `
in vec3 aBasePos; // Seeded in [0, DIAMOND_BOX_SIZE)
in vec4 aProps;   // x: size, y: tumbleSpeed, z: phase, w: spectralSeed

uniform float uTime;
uniform vec3 uCameraPos;
uniform vec3 uCamMod;
uniform vec3 uFallModA; // Exact modulo DIAMOND_BOX_SIZE (band A)
uniform vec3 uFallModB; // Exact modulo DIAMOND_BOX_SIZE (band B)
uniform float uBoxSize;
uniform float uDiamondAmount;
uniform float uLightningFlash;

uniform vec3 uSonarOrigin;
uniform float uSonarRadius;
uniform float uSonarStrength;

out vec2 vUv;
out float vAlpha;
out float vGlint;
out float vPrismPhase;
out float vSpinAngle;
out float vSonarHit;

void main() {
  float halfBox = uBoxSize * 0.5;
  float isBandB = step(0.5, aProps.w);
  vec3 fallMod = mix(uFallModA, uFallModB, isBandB);
  float phase = aProps.z;

  // Delicate fluttering crystal descent wobble
  vec3 flutter = vec3(
    sin(uTime * 1.35 + phase * 18.849) * 1.6,
    cos(uTime * 0.95 + phase * 12.566) * 1.1,
    cos(uTime * 1.25 + phase * 25.132) * 1.6
  );

  vec3 rel = mod(aBasePos + fallMod + flutter - uCamMod + halfBox, uBoxSize) - halfBox;
  vec3 worldPos = uCameraPos + rel;

  float maxAxis = max(abs(rel.x), max(abs(rel.y), abs(rel.z)));
  float edgeFade = smoothstep(halfBox, halfBox * 0.62, maxAxis);
  float dist = length(rel);
  float radFade = smoothstep(halfBox * 1.02, halfBox * 0.56, dist);
  float nearFade = smoothstep(2.0, 6.5, dist);

  // Faceted crystal tumbling specular flash: sharp blazing diamond glints!
  float spinAngle = uTime * (1.8 + aProps.y * 4.2) + phase * 31.4159;
  float facetWave = max(1e-5, abs(sin(spinAngle)));
  float sharpFlash = pow(facetWave, 10.0);
  float secondFacet = pow(max(1e-5, abs(cos(spinAngle * 1.618 + aProps.w * 6.283))), 14.0) * 0.85;
  float glint = clamp(0.14 + max(sharpFlash, secondFacet) * 1.35 + uLightningFlash * 0.75, 0.0, 2.2);

  float sonarHit = 0.0;
  if (uSonarStrength > 0.005) {
    float dSonar = (length(worldPos - uSonarOrigin) - uSonarRadius) / 32.0;
    sonarHit = exp(-(dSonar * dSonar)) * uSonarStrength;
  }

  // Faceted star flare expands slightly right at the peak of each specular diamond flash
  float size = aProps.x * (0.75 + 0.95 * sharpFlash + sonarHit * 0.75);
  size = max(size, dist * (0.0024 + 0.0038 * sharpFlash));

  // Rotate billboard smoothly in screen plane so tumbling diamond facets visibly sparkle
  float cs = cos(spinAngle * 0.5);
  float sn = sin(spinAngle * 0.5);
  vec2 rotPos = vec2(position.x * cs - position.y * sn, position.x * sn + position.y * cs);

  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 quadWorld = worldPos + (camRight * rotPos.x + camUp * rotPos.y) * size;

  vUv = position.xy * 2.0; // Unrotated crystal-local [-1, 1] for crisp 4-point diamond star shape
  vAlpha = edgeFade * radFade * nearFade * clamp(uDiamondAmount, 0.0, 1.8);
  vGlint = glint;
  vPrismPhase = aProps.w * 6.28318 + spinAngle * 0.35;
  vSpinAngle = spinAngle;
  vSonarHit = sonarHit;

  gl_Position = projectionMatrix * viewMatrix * vec4(quadWorld, 1.0);
}
`;

const DIAMOND_FRAG = /* glsl */ `
precision highp float;

in vec2 vUv;
in float vAlpha;
in float vGlint;
in float vPrismPhase;
in float vSpinAngle;
in float vSonarHit;

uniform vec3 uSunColor;
uniform vec3 uAccentColor;
uniform vec3 uLightningColor;
uniform float uLightningFlash;

layout(location = 0) out vec4 fragColor;

// Subtle optical diamond Cauchy dispersion spectrum (icy crystal + rainbow fire edges)
vec3 prismSpectrum(float phase) {
  return 0.55 + 0.45 * cos(phase + vec3(0.0, 2.094, 4.188));
}

void main() {
  if (vAlpha <= 0.004) discard;
  vec2 a = abs(vUv);
  float r2 = dot(vUv, vUv);
  if (r2 >= 1.0) discard;

  // Faceted diamond crystal silhouette (octahedral lozenge + crisp 4-point optical star spikes!)
  float lozenge = smoothstep(0.46, 0.14, a.x + a.y);
  float spikeX = exp(-a.y * a.y * 48.0) * exp(-a.x * 3.4) * smoothstep(1.0, 0.1, a.x);
  float spikeY = exp(-a.x * a.x * 48.0) * exp(-a.y * 3.4) * smoothstep(1.0, 0.1, a.y);
  float starSpikes = (spikeX + spikeY) * clamp(vGlint - 0.15, 0.0, 1.6);
  float core = exp(-r2 * 28.0);

  // Chromatic dispersion shifts gently across crystal axes for real prismatic diamond fire
  vec3 prismA = prismSpectrum(vPrismPhase + vUv.x * 1.4);
  vec3 prismB = prismSpectrum(vPrismPhase + 1.8 - vUv.y * 1.4);
  vec3 fireColor = mix(prismA, prismB, 0.5);

  vec3 iceCore = mix(vec3(0.92, 0.98, 1.15), normalize(uSunColor + vec3(0.1)) * 1.25, 0.25);
  vec3 spikeCol = mix(iceCore, fireColor * 1.65, 0.62);
  spikeCol = mix(spikeCol, uAccentColor * 1.45, 0.22);

  vec3 hdr =
    iceCore * (core * 2.2 + lozenge * 1.35) * (0.45 + vGlint * 1.65) +
    spikeCol * starSpikes * 2.35;

  // Lightning & Sonar supercharge diamond reflections across the whole cavern
  hdr += uLightningColor * (core + starSpikes) * uLightningFlash * 2.4;
  hdr += vec3(0.35, 2.25, 2.85) * (core + starSpikes * 0.8) * vSonarHit * 2.1;

  fragColor = vec4(hdr * vAlpha, 0.0);
}
`;

// ---------------------------------------------------------------------------
// GLSL3 Shaders — 7. Diagonal Volumetric Ammonia Rain / Virga Curtains (48 sheets)
// ---------------------------------------------------------------------------

const VIRGA_VERT = /* glsl */ `
in vec3 aBasePos; // Seeded in [0, VIRGA_BOX_SIZE)
in vec4 aProps;   // x: width, y: height, z: phase, w: densityScale

uniform float uTime;
uniform vec3 uCameraPos;
uniform vec3 uCamMod;
uniform vec3 uWindMod;
uniform vec3 uWindVel;
uniform float uBoxSize;
uniform float uRainAmount;

out vec2 vUv;
out float vAlpha;
out float vPhase;
out float vDist;

void main() {
  float halfBox = uBoxSize * 0.5;
  vec3 rel = mod(aBasePos + uWindMod - uCamMod + halfBox, uBoxSize) - halfBox;
  vec3 worldPos = uCameraPos + rel;

  float maxAxis = max(abs(rel.x), max(abs(rel.y), abs(rel.z)));
  float edgeFade = smoothstep(halfBox, halfBox * 0.58, maxAxis);
  float dist = length(rel);
  float radFade = smoothstep(halfBox * 1.0, halfBox * 0.54, dist);
  float nearFade = smoothstep(26.0, 68.0, dist);

  // Diagonal wind-sheared rain fall axis (tilts organically with Jovian wind!)
  vec3 fallAxis = normalize(vec3(-uWindVel.x * 0.014, 1.0, -uWindVel.z * 0.014));
  vec3 toCam = cameraPosition - worldPos;
  vec3 viewDir = toCam / max(length(toCam), 1.0);

  // Cylindrical billboard around the tilted rain-fall axis so virga sheets stay diagonal & crisp
  vec3 sideRaw = cross(fallAxis, viewDir);
  float sideLenSq = dot(sideRaw, sideRaw);
  vec3 sideDir = sideLenSq > 1e-5
    ? sideRaw * inversesqrt(sideLenSq)
    : normalize(cross(vec3(1.0, 0.0, 0.0), viewDir));

  vec3 quadWorld = worldPos
    + sideDir * (position.x * aProps.x)
    + fallAxis * (position.y * aProps.y);

  vUv = position.xy + 0.5; // [0, 1]
  vAlpha = edgeFade * radFade * nearFade * aProps.w * clamp(uRainAmount, 0.0, 1.5);
  vPhase = aProps.z;
  vDist = dist;

  gl_Position = projectionMatrix * viewMatrix * vec4(quadWorld, 1.0);
}
`;

const VIRGA_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uRainProfile;

in vec2 vUv;
in float vAlpha;
in float vPhase;
in float vDist;

uniform float uTime;
uniform vec3 uCloudLit;
uniform vec3 uCloudShadow;
uniform vec3 uFogColor;
uniform vec3 uLightningColor;
uniform float uLightningFlash;

layout(location = 0) out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  if (vAlpha <= 0.004) discard;

  // Soft elliptical virga envelope — zero hard quad corners, wispy evaporating lower tail
  float horizMask = sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265);
  horizMask = pow(max(horizMask, 1e-5), 1.65);
  float vertMask = smoothstep(0.0, 0.32, vUv.y) * smoothstep(1.0, 0.62, vUv.y);
  float sheetMask = horizMask * vertMask;
  if (sheetMask <= 0.005) discard;

  // 3-layer scrolling vertical rain-shaft & wispy virga curtain streaks
  vec2 uv1 = vec2(vUv.x * 16.0 + vPhase * 11.3, vUv.y * 2.4 + uTime * 1.45);
  vec2 uv2 = vec2(vUv.x * 34.0 - vPhase * 7.1, vUv.y * 4.2 + uTime * 2.35);
  vec2 uv3 = vec2(vUv.x * 7.5 + sin(vUv.y * 3.0 + uTime * 0.4) * 0.35 + vPhase * 4.7, vUv.y * 1.6 + uTime * 0.65);

  float fineStreaks = vnoise(uv1) * 0.55 + vnoise(uv2) * 0.45;
  float rainVeil = vnoise(uv3);
  float streaks = smoothstep(0.28, 0.84, fineStreaks) * (0.45 + 0.55 * rainVeil);

  // Subtle top-to-bottom lighting gradient + dramatic storm lightning illumination across rain sheets
  vec3 mistCol = mix(uCloudShadow * 1.25, mix(uFogColor, uCloudLit, 0.45), 0.35 + 0.65 * vUv.y);
  mistCol = mix(mistCol, vec3(0.54, 0.75, 1.13), uRainProfile.y * 0.31);
  mistCol += vec3(0.88, 0.13, 0.38) * uRainProfile.z * (0.36 + streaks);
  streaks = mix(streaks, rainVeil * 0.80, uRainProfile.x);
  mistCol += uLightningColor * uLightningFlash * (1.15 + 0.75 * streaks);

  float alpha = clamp(sheetMask * (0.28 * rainVeil + 0.72 * streaks) * 0.24 * vAlpha, 0.0, 0.38);
  if (alpha <= 0.003) discard;

  // NormalBlending translucent atmospheric rain sheet
  fragColor = vec4(mistCol, alpha);
}
`;

// ---------------------------------------------------------------------------
// GLSL3 Shaders — 8A. Close/Mid-Range Rolling Curl-Smoke Plumes (96 wisps, 28m–82m)
// ---------------------------------------------------------------------------

const WISP_VERT = /* glsl */ `
in vec3 aBasePos; // Seeded in [0, WISP_BOX_SIZE)
in vec4 aProps;   // x: width, y: height, z: phase, w: rotSpeed

uniform float uTime;
uniform vec3 uCameraPos;
uniform vec3 uCamMod;
uniform vec3 uWindMod;
uniform float uBoxSize;
uniform float uWispOpacity;
uniform float uCameraCloudDensity;
uniform float uCosmosWeight;
uniform vec3 uSunDir;

out vec2 vUv;
out vec2 vSunDir2D;
out float vAlpha;
out float vPhase;
out float vSunDot;
out float vSonarHit;

uniform vec3 uSonarOrigin;
uniform float uSonarRadius;
uniform float uSonarStrength;

void main() {
  float halfBox = uBoxSize * 0.5;
  float phase = aProps.z;

  // Organic rolling billow drift (whips brisker when flying through thick clouds!)
  float whip = 1.0 + uCameraCloudDensity * 1.25;
  vec3 curlDrift = vec3(
    sin(uTime * 0.19 * whip + phase * 6.2831) * 7.0,
    cos(uTime * 0.15 * whip + phase * 9.4247) * 4.5,
    sin(uTime * 0.17 * whip + phase * 4.7123) * 7.0
  );

  vec3 rel = mod(aBasePos + uWindMod + curlDrift - uCamMod + halfBox, uBoxSize) - halfBox;
  vec3 worldPos = uCameraPos + rel;

  float maxAxis = max(abs(rel.x), max(abs(rel.y), abs(rel.z)));
  float edgeFade = smoothstep(halfBox, halfBox * 0.56, maxAxis);
  float dist = length(rel);
  float radFade = smoothstep(halfBox * 1.0, halfBox * 0.54, dist);
  // Pull near-canopy vapor right up to the windshield when punching into thick clouds!
  float nearLo = mix(8.5, 2.6, clamp(uCameraCloudDensity, 0.0, 1.0));
  float nearHi = mix(26.0, 11.5, clamp(uCameraCloudDensity, 0.0, 1.0));
  float nearFade = smoothstep(nearLo, nearHi, dist);

  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);

  float angle = (phase - 0.5) * 1.45 + sin(uTime * (0.08 + aProps.w * 0.12) + phase * 12.0) * 0.28;
  float cs = cos(angle);
  float sn = sin(angle);
  float cloudSwell = 1.0 + uCameraCloudDensity * 0.35;
  vec2 localScaled = vec2(position.x * aProps.x * cloudSwell, position.y * aProps.y * cloudSwell);
  vec2 rotPos = vec2(localScaled.x * cs - localScaled.y * sn, localScaled.x * sn + localScaled.y * cs);

  vec3 quadWorld = worldPos + camRight * rotPos.x + camUp * rotPos.y;

  vec2 sunCam2D = vec2(dot(uSunDir, camRight), dot(uSunDir, camUp));
  vec2 sunRot2D = vec2(sunCam2D.x * cs + sunCam2D.y * sn, -sunCam2D.x * sn + sunCam2D.y * cs);
  float sun2DLen = length(sunRot2D);
  vSunDir2D = sun2DLen > 0.01 ? (sunRot2D / sun2DLen) : vec2(0.5, 0.866);

  vec3 viewRay = normalize(worldPos - cameraPosition + vec3(0.0, 0.0, -1e-4));
  vSunDot = dot(viewRay, uSunDir);
  // Keep pitch-black starry zenith completely clear of overhead wisps in Cosmos Twilight unless flying inside a cloud
  float starSkyClear = mix(1.0, smoothstep(0.28, -0.10, viewRay.y), uCosmosWeight * (1.0 - clamp(uCameraCloudDensity * 2.0, 0.0, 1.0)));

  float sonarHit = 0.0;
  if (uSonarStrength > 0.005) {
    float dSonar = (length(worldPos - uSonarOrigin) - uSonarRadius) / 38.0;
    sonarHit = exp(-(dSonar * dSonar)) * uSonarStrength;
  }

  vUv = position.xy * 2.0;
  vAlpha = edgeFade * radFade * nearFade * starSkyClear * uWispOpacity;
  vPhase = phase;
  vSonarHit = sonarHit;

  // Vertex-cull behind-camera or near-zero-alpha billboards before rasterization (huge Retina fill-rate win!)
  float viewZ = (viewMatrix * vec4(worldPos, 1.0)).z;
  if (viewZ > 22.0 || vAlpha < 0.008) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  gl_Position = projectionMatrix * viewMatrix * vec4(quadWorld, 1.0);
}
`;

const WISP_FRAG = /* glsl */ `
precision highp float;

in vec2 vUv;
in vec2 vSunDir2D;
in float vAlpha;
in float vPhase;
in float vSunDot;
in float vSonarHit;

uniform float uTime;
uniform float uTurbulence;
uniform float uWispCurl;
uniform float uIridescence;
uniform float uAuroraStrength;
uniform float uLightningFlash;
uniform float uCameraCloudDensity;
uniform float uCosmosWeight;
uniform sampler2D uVaporAlbedo;
uniform sampler2D uVaporNormal;
uniform vec4 uBiomeMistProfile; // x: phosphineGlow, y: emberUnderlight, z: honeyFog, w: frostVeil
uniform vec3 uCloudLit;
uniform vec3 uCloudMid;
uniform vec3 uCloudShadow;
uniform vec3 uFogColor;
uniform vec3 uSunColor;
uniform vec3 uAmbientTop;
uniform vec3 uAmbientBottom;
uniform vec3 uAuroraColorA;
uniform vec3 uAccentColor;
uniform vec3 uLightningColor;

layout(location = 0) out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

// Fast 3-octave smoke FBM with crisp wispy ridges
float smokeFbm(vec2 p) {
  float v = 0.0;
  float amp = 0.54;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    v += vnoise(p) * amp;
    p = rot * p * 2.08 + vec2(7.3, 13.1);
    amp *= 0.48;
  }
  return v;
}

// Curl-warped fibrous smoke density (feathery torn-rag tendrils, zero blobby circles or card borders!)
float evalSmokeWisp(vec2 uv, float phase, float t, float freq, float curlAmp) {
  vec2 p = uv * vec2(1.65, 2.25) * freq + vec2(phase * 17.3 + t * 0.24, phase * 9.1 - t * 0.12);
  vec2 warp = vec2(
    smokeFbm(p + vec2(1.7, 9.2)),
    smokeFbm(p + vec2(8.3, 2.8))
  ) - 0.5;
  // Curl-warp the silhouette radius itself so outer smoke edges dissolve into organic tattered tendrils
  float r = length(uv + warp * 0.28);
  float radial = smoothstep(1.0, 0.14, r);
  if (radial <= 0.001) return 0.0;

  float n1 = smokeFbm(p + warp * curlAmp);
  float ridge = 1.0 - abs(smokeFbm(p * 1.9 - warp * (curlAmp * 0.85)) * 2.0 - 1.0);
  float wispy = n1 * 0.64 + ridge * 0.36;

  float carved = smoothstep(0.28, 0.82, wispy * (0.45 + 0.78 * radial));
  return carved * radial;
}

void main() {
  if (vAlpha <= 0.004) discard;
  if (dot(vUv, vUv) >= 1.0) discard;

  float freq = clamp(0.85 + uTurbulence * 0.45, 0.6, 2.0);
  float curlAmp = clamp(1.18 + uWispCurl * 0.90, 0.75, 2.7);
  float t = uTime * 0.65;

  float dCenter = evalSmokeWisp(vUv, vPhase, t, freq, curlAmp);
  if (dCenter <= 0.008) discard;

  // Subtle Scenario silky wind-combed vapor micro-texture (+18% filament weave & backlit contrast for lean 64-wisp 60 FPS budget!)
  vec2 vaporUv = vUv * 0.56 + vec2(vPhase * 3.7 + uTime * 0.028, vPhase * 2.3 - uTime * 0.016);
  float vaporFibers = texture(uVaporAlbedo, vaporUv).r;
  vec3 vaporN = texture(uVaporNormal, vaporUv).xyz * 2.0 - 1.0;
  dCenter = clamp(dCenter * mix(1.0, 0.66 + 0.70 * vaporFibers, 0.34), 0.0, 1.0);

  // 1-tap directional smoke-relief gradient along screen-projected sun vector + silky normal grazing relief
  float dSun = evalSmokeWisp(vUv + vSunDir2D * 0.13, vPhase, t, freq, curlAmp);
  float vaporSun = clamp(dot(vaporN.xy, vSunDir2D) * 0.96, -0.40, 0.48);
  float sunSlope = clamp((dCenter - dSun) * 2.6 + 0.45 + vaporSun * 0.34 + (vaporFibers - 0.55) * 0.18, 0.0, 1.0);

  // Chiaroscuro backlit golden rim-scatter along tattered wispy edges (Cosmos / sunlit canyon look!)
  float rimEdge = smoothstep(0.02, 0.34, dCenter) * (1.0 - smoothstep(0.26, 0.84, dCenter));
  float sunFwd = max(vSunDot, 0.0);
  float fwdScatter = pow(max(1e-5, sunFwd), 4.2) * (0.38 + 0.95 * rimEdge);
  float grazingRim = pow(max(1e-5, sunSlope), 2.2) * rimEdge * (0.42 + 0.58 * sunFwd);

  vec3 baseCol = mix(uCloudShadow * 0.86, uCloudMid, smoothstep(0.08, 0.68, sunSlope));
  baseCol = mix(baseCol, uCloudLit, smoothstep(0.44, 0.94, sunSlope));
  baseCol = mix(baseCol, uFogColor, 0.18 * (1.0 - uCosmosWeight * 0.55));
  vec3 ambient = mix(uAmbientBottom, uAmbientTop, clamp(0.5 + vUv.y * 0.45, 0.0, 1.0)) * 0.34;
  vec3 sunNorm = normalize(uSunColor + vec3(0.01));
  vec3 rimGlow = sunNorm * (fwdScatter * (1.16 + 0.72 * uCosmosWeight) + grazingRim * (0.68 + 0.50 * uCosmosWeight));
  vec3 col = baseCol * 0.78 + ambient + rimGlow;

  // Distinct per-biome atmospheric vapor signatures (smoothly blended via biome.weights!)
  // Phosphine emerald self-glow, Cyclone/Squall ember underlighting, Amber honey sheen, Frost crystal veil
  float lowerMask = smoothstep(0.45, -0.85, vUv.y);
  col += uAccentColor * (uBiomeMistProfile.x * 0.34 * (0.4 + 0.6 * dCenter));
  col += vec3(1.15, 0.28, 0.10) * (uBiomeMistProfile.y * 0.42 * lowerMask * (0.5 + 0.5 * dCenter));
  col += vec3(1.05, 0.62, 0.14) * (uBiomeMistProfile.z * 0.32 * (0.35 + 0.65 * dCenter));
  col = mix(col, mix(col, vec3(0.74, 0.92, 1.08), 0.35), uBiomeMistProfile.w * 0.65);

  if (uIridescence > 0.01) {
    float iridPhase = dCenter * 9.0 + vSunDot * 5.0 + vPhase * 6.28;
    vec3 nacre = 0.55 + 0.45 * cos(iridPhase + vec3(0.0, 2.1, 4.2));
    col += nacre * uIridescence * (1.0 - dCenter) * (0.28 + 0.45 * max(vSunDot, 0.0));
  }

  col += uAuroraColorA * uAuroraStrength * 0.18 * (0.4 + 0.6 * max(vUv.y, 0.0));
  col += uLightningColor * uLightningFlash * (0.68 + 0.62 * dCenter);
  col += vec3(0.18, 1.15, 1.55) * vSonarHit * (0.55 + 0.6 * dCenter);

  float alphaMax = mix(0.41, 0.58, clamp(uCameraCloudDensity, 0.0, 1.0));
  float alpha = clamp(dCenter * (0.32 + uCameraCloudDensity * 0.19) * vAlpha, 0.0, alphaMax);
  if (alpha <= 0.003) discard;

  fragColor = vec4(col, alpha);
}
`;

// ---------------------------------------------------------------------------
// GLSL3 Shaders — 8B. Colossal Drifting Canyon Fog Banks (84 plumes, 115m–280m)
// ---------------------------------------------------------------------------

const FOGBANK_VERT = /* glsl */ `
in vec3 aBasePos; // Seeded in [0, FOGBANK_BOX_SIZE)
in vec4 aProps;   // x: width (115–280m), y: height (65–165m), z: phase, w: densityScale

uniform float uTime;
uniform vec3 uCameraPos;
uniform vec3 uCamMod;
uniform vec3 uWindMod;
uniform float uBoxSize;
uniform float uFogBankOpacity;
uniform float uStarClear;
uniform vec3 uSunDir;

uniform vec3 uSonarOrigin;
uniform float uSonarRadius;
uniform float uSonarStrength;

out vec2 vUv;
out vec2 vSunDir2D;
out float vAlpha;
out float vPhase;
out float vSunDot;
out float vSonarHit;

void main() {
  float halfBox = uBoxSize * 0.5;
  float phase = aProps.z;

  // Majestically slow, sweeping canyon fog bank drift
  vec3 slowDrift = vec3(
    sin(uTime * 0.09 + phase * 6.2831) * 14.0,
    cos(uTime * 0.07 + phase * 9.4247) * 9.0,
    sin(uTime * 0.08 + phase * 4.7123) * 14.0
  );

  vec3 rel = mod(aBasePos + uWindMod + slowDrift - uCamMod + halfBox, uBoxSize) - halfBox;
  vec3 worldPos = uCameraPos + rel;

  float maxAxis = max(abs(rel.x), max(abs(rel.y), abs(rel.z)));
  float edgeFade = smoothstep(halfBox, halfBox * 0.56, maxAxis);
  float dist = length(rel);
  float radFade = smoothstep(halfBox * 1.0, halfBox * 0.56, dist);
  // Giant 115–280m canyon banks dissolve smoothly well before reaching camera so creatures slice cleanly through!
  float nearFade = smoothstep(42.0, 112.0, dist);

  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);

  float angle = (phase - 0.5) * 0.85 + sin(uTime * 0.045 + phase * 9.0) * 0.16;
  float cs = cos(angle);
  float sn = sin(angle);
  vec2 localScaled = vec2(position.x * aProps.x, position.y * aProps.y);
  vec2 rotPos = vec2(localScaled.x * cs - localScaled.y * sn, localScaled.x * sn + localScaled.y * cs);

  vec3 quadWorld = worldPos + camRight * rotPos.x + camUp * rotPos.y;

  vec2 sunCam2D = vec2(dot(uSunDir, camRight), dot(uSunDir, camUp));
  vec2 sunRot2D = vec2(sunCam2D.x * cs + sunCam2D.y * sn, -sunCam2D.x * sn + sunCam2D.y * cs);
  float sun2DLen = length(sunRot2D);
  vSunDir2D = sun2DLen > 0.01 ? (sunRot2D / sun2DLen) : vec2(0.5, 0.866);

  vec3 viewRay = normalize(worldPos - cameraPosition + vec3(0.0, 0.0, -1e-4));
  vSunDot = dot(viewRay, uSunDir);
  // Keep pitch-black starry zenith crystal-clear in Cosmos Twilight Canyon while keeping boiling lower canyon mist lush!
  float starVaultClear = mix(1.0, smoothstep(0.48, -0.04, viewRay.y), uStarClear);

  float sonarHit = 0.0;
  if (uSonarStrength > 0.005) {
    float dSonar = (length(worldPos - uSonarOrigin) - uSonarRadius) / 52.0;
    sonarHit = exp(-(dSonar * dSonar)) * uSonarStrength;
  }

  vUv = position.xy * 2.0;
  vAlpha = edgeFade * radFade * nearFade * starVaultClear * aProps.w * uFogBankOpacity;
  vPhase = phase;
  vSonarHit = sonarHit;

  // Vertex-cull behind-camera or invisible giant canyon fog cards before Retina HalfFloat fill!
  float viewZ = (viewMatrix * vec4(worldPos, 1.0)).z;
  if (viewZ > 48.0 || vAlpha < 0.008) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  gl_Position = projectionMatrix * viewMatrix * vec4(quadWorld, 1.0);
}
`;

const FOGBANK_FRAG = /* glsl */ `
precision highp float;

in vec2 vUv;
in vec2 vSunDir2D;
in float vAlpha;
in float vPhase;
in float vSunDot;
in float vSonarHit;

uniform float uTime;
uniform float uTurbulence;
uniform float uWispCurl;
uniform float uIridescence;
uniform float uAuroraStrength;
uniform float uLightningFlash;
uniform float uCameraCloudDensity;
uniform float uCosmosWeight;
uniform sampler2D uVaporAlbedo;
uniform sampler2D uVaporNormal;
uniform vec4 uBiomeMistProfile; // x: phosphineGlow, y: emberUnderlight, z: honeyFog, w: frostVeil
uniform vec3 uCloudLit;
uniform vec3 uCloudMid;
uniform vec3 uCloudShadow;
uniform vec3 uFogColor;
uniform vec3 uSunColor;
uniform vec3 uAmbientTop;
uniform vec3 uAmbientBottom;
uniform vec3 uAuroraColorA;
uniform vec3 uAccentColor;
uniform vec3 uLightningColor;

layout(location = 0) out vec4 fragColor;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  if (vAlpha <= 0.004) discard;
  if (dot(vUv, vUv) >= 1.0) discard;

  // Ultra-lean 5-tap curl-warped canyon fog shader (keeps locked 55–60 FPS at 280m scale!)
  float freq = clamp(0.85 + uTurbulence * 0.42, 0.6, 1.9);
  float curlAmp = clamp(0.95 + uWispCurl * 0.78, 0.65, 2.3);
  float t = uTime * 0.34;

  vec2 p = vUv * vec2(1.42, 1.85) * freq + vec2(vPhase * 21.7 + t * 0.22, vPhase * 11.3 - t * 0.11);
  vec2 warp = vec2(
    vnoise(p + vec2(2.3, 7.1)),
    vnoise(p + vec2(8.7, 3.4))
  ) - 0.5;

  // Curl-warped silhouette guarantees tattered, wispy canyon fog edges with ZERO quad borders
  vec2 warpedUv = vUv + warp * (0.28 + 0.12 * clamp(uWispCurl, 0.0, 1.5));
  float r = length(warpedUv);
  if (r >= 1.0) discard;
  float env = smoothstep(1.0, 0.14, r);

  vec2 q = p + warp * curlAmp;
  float n1 = vnoise(q) * 0.62 + vnoise(q * 2.18 + vec2(5.1, 9.7)) * 0.38;
  float ridge = 1.0 - abs(vnoise(q * 1.68 - warp * 0.72) * 2.0 - 1.0);
  float wispy = n1 * 0.70 + ridge * 0.30;
  float smoke = smoothstep(0.22, 0.84, wispy * (0.44 + 0.78 * env)) * env;
  if (smoke <= 0.006) discard;

  // Subtle Scenario silky vapor filament modulation + wind-combed grazing normal relief (+18% contrast for lean 48-bank budget!)
  vec2 vaporUv = warpedUv * 0.52 + vec2(vPhase * 4.3 + uTime * 0.018, vPhase * 2.7 - uTime * 0.010);
  float vaporFibers = texture(uVaporAlbedo, vaporUv).r;
  vec3 vaporN = texture(uVaporNormal, vaporUv).xyz * 2.0 - 1.0;
  smoke = clamp(smoke * mix(1.0, 0.68 + 0.66 * vaporFibers, 0.32), 0.0, 1.0);

  // Analytical directional sun-side relief + chiaroscuro backlit golden rim-scatter!
  float sunAlign = clamp(0.5 + 0.5 * dot(warpedUv, vSunDir2D), 0.0, 1.0);
  float vaporSun = clamp(dot(vaporN.xy, vSunDir2D) * 0.94, -0.38, 0.46);
  float sunSlope = clamp(sunAlign * 0.68 + ridge * 0.32 + vaporSun * 0.32 + (vaporFibers - 0.55) * 0.16, 0.0, 1.0);
  float rimEdge = smoothstep(0.02, 0.34, smoke) * (1.0 - smoothstep(0.28, 0.86, smoke));
  float sunFwd = max(vSunDot, 0.0);
  float fwdScatter = pow(max(1e-5, sunFwd), 4.0) * (0.36 + 0.88 * rimEdge);
  float grazingRim = pow(max(1e-5, sunSlope), 2.2) * rimEdge * (0.40 + 0.60 * sunFwd);

  vec3 baseCol = mix(uCloudShadow * 0.84, mix(uFogColor, uCloudMid, 0.60), smoothstep(0.08, 0.68, sunSlope));
  baseCol = mix(baseCol, uCloudLit, smoothstep(0.44, 0.94, sunSlope));
  vec3 ambient = mix(uAmbientBottom, uAmbientTop, clamp(0.5 + vUv.y * 0.45, 0.0, 1.0)) * 0.34;
  vec3 sunNorm = normalize(uSunColor + vec3(0.01));
  vec3 col = baseCol * 0.80 + ambient + sunNorm * (fwdScatter * (1.06 + 0.64 * uCosmosWeight) + grazingRim * (0.59 + 0.42 * uCosmosWeight));

  // Biome-specific canyon mist luminosity (smoothly blended across transitions via biome.weights!)
  float lowerMask = smoothstep(0.40, -0.85, vUv.y);
  col += uAccentColor * (uBiomeMistProfile.x * 0.38 * (0.4 + 0.6 * smoke));
  col += vec3(1.18, 0.26, 0.09) * (uBiomeMistProfile.y * 0.44 * lowerMask * (0.45 + 0.55 * smoke));
  col += vec3(1.08, 0.64, 0.14) * (uBiomeMistProfile.z * 0.36 * (0.35 + 0.65 * smoke));
  col = mix(col, mix(col, vec3(0.72, 0.92, 1.08), 0.38), uBiomeMistProfile.w * 0.65);

  if (uIridescence > 0.01) {
    float iridPhase = smoke * 7.5 + vSunDot * 4.5 + vPhase * 6.28;
    vec3 nacre = 0.55 + 0.45 * cos(iridPhase + vec3(0.0, 2.1, 4.2));
    col += nacre * uIridescence * (1.0 - smoke) * (0.24 + 0.40 * max(vSunDot, 0.0));
  }

  col += uAuroraColorA * uAuroraStrength * 0.22 * (0.35 + 0.65 * max(vUv.y, 0.0));
  col += uLightningColor * uLightningFlash * (0.62 + 0.55 * smoke);
  col += vec3(0.16, 1.05, 1.48) * vSonarHit * (0.50 + 0.55 * smoke);

  float alpha = clamp(smoke * 0.285 * vAlpha, 0.0, 0.38);
  if (alpha <= 0.003) discard;

  fragColor = vec4(col, alpha);
}
`;

// ---------------------------------------------------------------------------
// GLSL3 Shaders — 8C. Distant Rising Backlit Mist Wisps (16 below-cam puffs)
// ---------------------------------------------------------------------------

const THERMAL_PLUME_VERT = /* glsl */ `
in vec3 aBasePos; // Seeded in x,z ∈ [0, THERMAL_BOX_SIZE), y ∈ [0, THERMAL_Y_SPAN)
in vec4 aProps;   // x: width (74–122m), y: height (56–94m), z: phase, w: densityScale

uniform float uTime;
uniform vec3 uCameraPos;
uniform vec3 uCamMod;
uniform vec3 uWindMod;
uniform float uBoxSize;
uniform float uThermalOpacity;
uniform float uCosmosWeight;
uniform vec3 uSunDir;

uniform vec3 uSonarOrigin;
uniform float uSonarRadius;
uniform float uSonarStrength;

out vec2 vUv;
out vec2 vSunDir2D;
out float vAlpha;
out float vPhase;
out float vSunDot;
out float vSonarHit;

void main() {
  float halfBox = uBoxSize * 0.5;
  float phase = aProps.z;

  // Gentle buoyant rising drift below the horizon
  vec3 curlSway = vec3(
    sin(uTime * 0.11 + phase * 6.2831) * 14.0,
    sin(uTime * 0.09 + phase * 9.4247) * 6.0,
    cos(uTime * 0.10 + phase * 4.7123) * 14.0
  );

  // Horizontal wide wrap (~682m) + strict below-camera vertical band y ∈ [-235m, -50m]!
  vec3 rel;
  rel.x = mod(aBasePos.x + uWindMod.x + curlSway.x - uCamMod.x + halfBox, uBoxSize) - halfBox;
  rel.z = mod(aBasePos.z + uWindMod.z + curlSway.z - uCamMod.z + halfBox, uBoxSize) - halfBox;
  float yCycle = mod(aBasePos.y + uWindMod.y + curlSway.y - uCamMod.y, 185.0);
  rel.y = -235.0 + yCycle;
  vec3 worldPos = uCameraPos + rel;

  float maxHoriz = max(abs(rel.x), abs(rel.z));
  float edgeFade = smoothstep(halfBox, halfBox * 0.62, maxHoriz);
  float horizDist = length(rel.xz);
  float radFade = smoothstep(halfBox * 1.0, halfBox * 0.62, horizDist);
  // Hard camera-clearance cylinder (r > 125m) — zero vents ever block the center lens!
  float clearanceFade = smoothstep(125.0, 200.0, horizDist);
  // Smooth vertical birth at boiling cumulus floor (-235m) & dissolve below horizon (-50m)
  float yFade = smoothstep(0.0, 34.0, yCycle) * smoothstep(185.0, 134.0, yCycle);

  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);

  float angle = (phase - 0.5) * 0.72 + sin(uTime * 0.05 + phase * 8.0) * 0.14;
  float cs = cos(angle);
  float sn = sin(angle);
  vec2 localScaled = vec2(position.x * aProps.x, position.y * aProps.y);
  vec2 rotPos = vec2(localScaled.x * cs - localScaled.y * sn, localScaled.x * sn + localScaled.y * cs);
  vec3 quadWorld = worldPos + camRight * rotPos.x + camUp * rotPos.y;

  vec2 sunCam2D = vec2(dot(uSunDir, camRight), dot(uSunDir, camUp));
  vec2 sunRot2D = vec2(sunCam2D.x * cs + sunCam2D.y * sn, -sunCam2D.x * sn + sunCam2D.y * cs);
  float sun2DLen = length(sunRot2D);
  vSunDir2D = sun2DLen > 0.01 ? (sunRot2D / sun2DLen) : vec2(0.5, 0.866);

  vec3 viewRay = normalize(worldPos - cameraPosition + vec3(0.0, 0.0, -1e-4));
  vSunDot = dot(viewRay, uSunDir);

  float sonarHit = 0.0;
  if (uSonarStrength > 0.005) {
    float dSonar = (length(worldPos - uSonarOrigin) - uSonarRadius) / 48.0;
    sonarHit = exp(-(dSonar * dSonar)) * uSonarStrength;
  }

  vUv = position.xy * 2.0;
  vAlpha = edgeFade * radFade * clearanceFade * yFade * aProps.w * uThermalOpacity;
  vPhase = phase;
  vSonarHit = sonarHit;

  // Behind-camera vertex cull for 60 FPS Retina fill-rate
  float viewZ = (viewMatrix * vec4(worldPos, 1.0)).z;
  if (viewZ > 36.0 || vAlpha < 0.006) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  gl_Position = projectionMatrix * viewMatrix * vec4(quadWorld, 1.0);
}
`;

const THERMAL_PLUME_FRAG = /* glsl */ `
precision highp float;

in vec2 vUv;
in vec2 vSunDir2D;
in float vAlpha;
in float vPhase;
in float vSunDot;
in float vSonarHit;

uniform float uTime;
uniform float uTurbulence;
uniform float uWispCurl;
uniform float uCosmosWeight;
uniform float uAuroraStrength;
uniform float uLightningFlash;
uniform sampler2D uVaporAlbedo;
uniform sampler2D uVaporNormal;
uniform vec4 uBiomeMistProfile;
uniform vec3 uCloudLit;
uniform vec3 uCloudMid;
uniform vec3 uCloudShadow;
uniform vec3 uSunColor;
uniform vec3 uAmbientTop;
uniform vec3 uAmbientBottom;
uniform vec3 uAuroraColorA;
uniform vec3 uAccentColor;
uniform vec3 uLightningColor;

layout(location = 0) out vec4 fragColor;

float tpHash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float tpVnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(tpHash21(i), tpHash21(i + vec2(1.0, 0.0)), u.x),
    mix(tpHash21(i + vec2(0.0, 1.0)), tpHash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float tpFbm(vec2 p) {
  float v = 0.0;
  float amp = 0.54;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    v += tpVnoise(p) * amp;
    p = rot * p * 2.06 + vec2(6.7, 11.9);
    amp *= 0.48;
  }
  return v;
}

// Broad billowing rising mist wisp (aspect ~1.3:1 organic curl puff — zero vertical curtains or card borders!)
float evalThermalWisp(vec2 uv, float phase, float t, float freq, float curlAmp) {
  vec2 p = vec2(uv.x * 1.55, uv.y * 1.65 - t * 0.28) * freq + vec2(phase * 19.7, phase * 11.3);
  vec2 warp = vec2(
    tpFbm(p + vec2(1.9, 8.4)),
    tpFbm(p + vec2(7.6, 3.1))
  ) - 0.5;

  float r = length(uv + warp * 0.30);
  float env = smoothstep(1.0, 0.16, r);
  if (env <= 0.002) return 0.0;

  float n1 = tpFbm(p + warp * curlAmp);
  float ridge = 1.0 - abs(tpFbm(p * 1.85 - warp * (curlAmp * 0.80)) * 2.0 - 1.0);
  float wispy = n1 * 0.64 + ridge * 0.36;
  return smoothstep(0.30, 0.85, wispy * (0.44 + 0.78 * env)) * env;
}

void main() {
  if (vAlpha <= 0.004) discard;
  if (dot(vUv, vUv) >= 1.0) discard;

  float freq = clamp(0.85 + uTurbulence * 0.38, 0.65, 1.8);
  float curlAmp = clamp(1.10 + uWispCurl * 0.75, 0.75, 2.3);
  float t = uTime * 0.42;

  float dCenter = evalThermalWisp(vUv, vPhase, t, freq, curlAmp);
  if (dCenter <= 0.008) discard;

  // Subtle Scenario silky wind-combed vapor filament weave + grazing normal relief (0.30 blend)
  vec2 vaporUv = vUv * 0.54 + vec2(vPhase * 4.1 + uTime * 0.022, vPhase * 2.9 - uTime * 0.024);
  float vaporFibers = texture(uVaporAlbedo, vaporUv).r;
  vec3 vaporN = texture(uVaporNormal, vaporUv).xyz * 2.0 - 1.0;
  dCenter = clamp(dCenter * mix(1.0, 0.70 + 0.62 * vaporFibers, 0.30), 0.0, 1.0);

  // 1-tap directional sun-relief along projected sun vector + silky normal relief
  float dSun = evalThermalWisp(vUv + vSunDir2D * 0.14, vPhase, t, freq, curlAmp);
  float vaporSun = clamp(dot(vaporN.xy, vSunDir2D) * 0.92, -0.38, 0.45);
  float sunSlope = clamp((dCenter - dSun) * 2.5 + 0.42 + vaporSun * 0.30 + (vaporFibers - 0.55) * 0.15, 0.0, 1.0);

  // Delicate backlit golden rim-scatter along outer wispy edge + rich shadowed core
  float rimMask = smoothstep(0.02, 0.36, dCenter) * (1.0 - smoothstep(0.24, 0.84, dCenter));
  float sunFwd = max(vSunDot, 0.0);
  float backlitMie = pow(max(1e-5, sunFwd), 3.4);
  float grazingRim = pow(max(1e-5, sunSlope), 2.2) * (0.40 + 0.60 * sunFwd);

  vec3 baseCol = mix(uCloudShadow * 0.78, uCloudMid, smoothstep(0.10, 0.70, sunSlope));
  baseCol = mix(baseCol, uCloudLit, smoothstep(0.46, 0.94, sunSlope));
  vec3 ambient = mix(uAmbientBottom, uAmbientTop, clamp(0.5 + vUv.y * 0.45, 0.0, 1.0)) * 0.26;

  vec3 sunNorm = normalize(uSunColor + vec3(0.01));
  vec3 goldenRimCol = mix(sunNorm, vec3(1.12, 0.82, 0.42), 0.35 * uCosmosWeight);
  float rimPower = (backlitMie * 0.85 + grazingRim * 0.52) * (0.35 + 0.85 * rimMask) * (1.0 + 0.38 * uCosmosWeight);
  vec3 col = baseCol * 0.78 + ambient + goldenRimCol * rimPower;

  float lowerMask = smoothstep(0.35, -0.85, vUv.y);
  col += uAccentColor * (uBiomeMistProfile.x * 0.24 * (0.4 + 0.6 * dCenter));
  col += vec3(1.12, 0.26, 0.10) * (uBiomeMistProfile.y * 0.30 * lowerMask * (0.5 + 0.5 * dCenter));
  col += vec3(1.04, 0.62, 0.16) * (uBiomeMistProfile.z * 0.24 * (0.35 + 0.65 * dCenter));
  col += uAuroraColorA * uAuroraStrength * 0.14 * (0.4 + 0.6 * max(vUv.y, 0.0));
  col += uLightningColor * uLightningFlash * (0.55 + 0.50 * dCenter);
  col += vec3(0.18, 1.10, 1.48) * vSonarHit * (0.48 + 0.52 * dCenter);

  // Delicate distant sunlit chasm vapor vent — strictly capped at 0.20 peak opacity!
  float alpha = clamp(dCenter * (0.14 + 0.05 * uCosmosWeight) * vAlpha, 0.0, 0.20);
  if (alpha <= 0.003) discard;

  fragColor = vec4(col, alpha);
}
`;

// ---------------------------------------------------------------------------
// GLSL3 Shaders — 9. Stratospheric Grazing Meteor Fireball (Bolide Head + Curled Ablation Wake)
// ---------------------------------------------------------------------------

const BOLIDE_HEAD_VERT = /* glsl */ `
uniform vec3 uHeadPos;
uniform vec3 uHeadDir;   // Unit flight velocity direction
uniform vec2 uHeadSize;  // x: streak length along velocity, y: bow-shock width

out vec2 vUv;
out float vDist;

void main() {
  vec3 toCam = cameraPosition - uHeadPos;
  float camDist = max(length(toCam), 1.0);
  vec3 viewDir = toCam / camDist;

  vec3 velDir = normalize(uHeadDir + vec3(0.0, 1e-6, 0.0));
  vec3 sideRaw = cross(velDir, viewDir);
  float sideLenSq = dot(sideRaw, sideRaw);
  vec3 sideDir = sideLenSq > 1e-5
    ? sideRaw * inversesqrt(sideLenSq)
    : normalize(cross(abs(viewDir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), viewDir));
  vec3 alongDir = normalize(cross(viewDir, sideDir));

  float alignCos = abs(dot(velDir, viewDir));
  float perpFactor = sqrt(max(0.0, 1.0 - alignCos * alignCos));
  // Keep angular presence crisp across high stratospheric distances (~440–1000m)
  float minW = camDist * 0.018;
  float width = max(uHeadSize.y, minW);
  float len = max(mix(width * 1.4, uHeadSize.x, smoothstep(0.06, 0.45, perpFactor)), width * 1.4);

  // Offset quad slightly trailing behind the incandescent nose so plasma coma streams cleanly aft
  vec3 worldPos = uHeadPos
    + alongDir * ((position.x - 0.18) * len)
    + sideDir * (position.y * width);

  vUv = position.xy * 2.0; // x: +1 leading nose .. -1 trailing plasma coma, y: -1..+1 cross
  vDist = camDist;
  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

const BOLIDE_HEAD_FRAG = /* glsl */ `
precision highp float;

in vec2 vUv;
in float vDist;

uniform float uTime;
uniform float uHeadEnv;
uniform float uFlare;
uniform float uSeed;

layout(location = 0) out vec4 fragColor;

void main() {
  if (uHeadEnv <= 0.003) discard;
  if (abs(vUv.x) >= 1.0 || abs(vUv.y) >= 1.0) discard;

  // Nose nucleus sits at x = +0.34, streaming a glowing hypersonic ablation coma aft toward x = -1.0
  vec2 noseDelta = vec2((vUv.x - 0.34) * 1.45, vUv.y * 1.18);
  float rNose2 = dot(noseDelta, noseDelta);

  // Blazing magnesium-white bow-shock nucleus + cyan-emerald atmospheric ionization sheath
  float core = exp(-rNose2 * 38.0);
  float ionSheath = exp(-rNose2 * 9.5) * smoothstep(1.0, 0.05, sqrt(rNose2));
  float bowFront = exp(-((vUv.x - 0.42) * (vUv.x - 0.42) * 32.0 + vUv.y * vUv.y * 11.0));

  // Tapered trailing copper-amber ablation coma & turbulent plasma sparks aft of the nose
  float aftMask = smoothstep(0.46, 0.16, vUv.x) * smoothstep(-1.0, -0.05, vUv.x);
  float tailSpread = mix(0.24, 0.78, smoothstep(0.32, -0.95, vUv.x));
  float yNorm = vUv.y / max(tailSpread, 0.08);
  float comaBody = exp(-(yNorm * yNorm) * 5.2) * aftMask;
  float sparkFlicker = 0.65 + 0.35 * sin(vUv.x * 34.0 - uTime * 55.0 + uSeed * 19.0) * cos(vUv.y * 18.0 + uTime * 42.0);
  float sparks = exp(-(yNorm * yNorm) * 16.0) * aftMask * max(0.0, sin(vUv.x * 58.0 + uTime * 72.0 + uSeed * 31.0));

  // Real cometary bolide spectrum: magnesium-white core -> ionized cyan-emerald bow -> hot copper-gold ablation coma
  vec3 magWhite = vec3(1.0, 0.99, 0.96);
  vec3 ionCyanEmerald = vec3(0.22, 1.42, 1.18);
  vec3 copperAblation = vec3(1.48, 0.56, 0.16);
  vec3 goldSpark = vec3(1.45, 1.05, 0.42);

  float power = uHeadEnv * (1.0 + uFlare * 0.85);
  vec3 hdr =
    magWhite * core * (10.5 * power) +
    ionCyanEmerald * (ionSheath * 3.2 + bowFront * 2.6) * power +
    copperAblation * comaBody * (2.4 * power * sparkFlicker) +
    goldSpark * sparks * (3.6 * power);

  // Subtle fragmentation starburst glint during terminal airburst flare
  float flareStar = exp(-rNose2 * 4.5) * uFlare * 1.45;
  hdr += mix(ionCyanEmerald, magWhite, 0.62) * flareStar * uHeadEnv;

  float distAtten = exp(-vDist * 0.00038);
  hdr *= distAtten;
  if (any(isnan(hdr)) || any(isinf(hdr))) hdr = vec3(0.0);
  // Strictly cap <= 14.0 HDR for Rec2020 AgX & Metal HalfFloat safety
  hdr = clamp(hdr, vec3(0.0), vec3(14.0));

  fragColor = vec4(hdr, 0.0);
}
`;

const BOLIDE_WAKE_VERT = /* glsl */ `
in vec3 aOther;
in vec4 aRibbon; // x: sideSign (-1/+1), y: endSign (0/1), z: birthHalfWidth, w: birthAge
in vec4 aMeta;   // x: pathFrac (0..1), y: flareBoost (0..1), z: segLength, w: segSeed

uniform float uTime;
uniform float uBolideAge;
uniform float uFlightDuration;
uniform float uWakeDuration;
uniform vec3 uWindDrift;
uniform float uSeed;

out vec2 vCapsuleUv;
out float vSegRatio;
out float vPathFrac;
out float vLocalAge;
out float vFlareBoost;
out float vSeed;
out float vDist;

// Smooth analytical 3D jet-stream curl eddy (evaluated at p0 & p1 identically so ribbon joints stay 100% welded!)
vec3 evalJetStreamCurl(vec3 p, float localAge, float wakeDur) {
  float coolT = clamp(localAge / max(wakeDur, 0.1), 0.0, 1.0);
  float grow = pow(max(1e-5, coolT), 1.35);
  vec3 drift = uWindDrift * (localAge * 0.44);
  vec3 ph = p * 0.011 + vec3(uSeed * 13.7, uSeed * 7.3, uSeed * 19.1);
  vec3 curl = vec3(
    sin(ph.y * 1.9 + ph.z * 1.1 + uTime * 0.55) + 0.45 * cos(ph.x * 2.8 - uTime * 0.42),
    cos(ph.x * 1.7 + ph.z * 1.3 - uTime * 0.48) + 0.45 * sin(ph.y * 2.5 + uTime * 0.36),
    sin(ph.x * 1.4 - ph.y * 1.8 + uTime * 0.52)
  );
  return drift + curl * (26.0 * grow);
}

void main() {
  float sideSign = aRibbon.x;
  float endSign = aRibbon.y;
  float birthWidth = aRibbon.z;
  float birthAge = aRibbon.w;
  float pathFrac = aMeta.x;
  float flareBoost = aMeta.y;
  float segLen = max(aMeta.z, 0.01);

  float headFrac = clamp(uBolideAge / max(uFlightDuration, 0.05), 0.0, 1.0);
  float localAge = uBolideAge - birthAge;
  if (pathFrac > headFrac + 0.035 || localAge >= uWakeDuration || localAge < -0.18) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vLocalAge = uWakeDuration;
    return;
  }

  float safeAge = max(0.0, localAge);
  float coolT = clamp(safeAge / max(uWakeDuration, 0.1), 0.0, 1.0);

  vec3 rawP0 = endSign < 0.5 ? position : aOther;
  vec3 rawP1 = endSign < 0.5 ? aOther : position;
  float segDt = uFlightDuration / 96.0;
  float age0 = max(0.0, uBolideAge - birthAge);
  float age1 = max(0.0, uBolideAge - (birthAge + segDt));

  vec3 p0 = rawP0 + evalJetStreamCurl(rawP0, age0, uWakeDuration);
  vec3 p1 = rawP1 + evalJetStreamCurl(rawP1, age1, uWakeDuration);
  vec3 curPos = endSign < 0.5 ? p0 : p1;

  vec3 segDelta = p1 - p0;
  float curSegLen = max(length(segDelta), segLen);
  vec3 segDir = segDelta / max(curSegLen, 0.001);

  vec3 midPt = 0.5 * (p0 + p1);
  vec3 toCam = cameraPosition - midPt;
  float camDist = max(length(toCam), 1.0);
  vec3 viewDir = toCam / camDist;

  vec3 sideRaw = cross(segDir, viewDir);
  float sideLenSq = dot(sideRaw, sideRaw);
  vec3 sideDir = sideLenSq > 1e-5
    ? sideRaw * inversesqrt(sideLenSq)
    : normalize(cross(abs(viewDir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), viewDir));

  // Hot ablation ribbon expands organically as jet-stream turbulence curls and shreds it
  float vertAge = endSign < 0.5 ? age0 : age1;
  float vertCoolT = clamp(vertAge / max(uWakeDuration, 0.1), 0.0, 1.0);
  float expand = 1.0 + vertCoolT * 3.6 + flareBoost * (0.65 + vertCoolT * 1.45);
  float minAng = camDist * mix(0.0024, 0.0062, vertCoolT);
  float halfWidth = max(birthWidth * expand, minAng);

  float capPad = 0.35;
  float endOffset = (endSign * 2.0 - 1.0) * halfWidth * capPad;
  vec3 worldPos = curPos + segDir * endOffset + sideDir * (sideSign * halfWidth);

  float segRatio = curSegLen / max(halfWidth, 0.01);
  vCapsuleUv = vec2(sideSign, endSign < 0.5 ? -capPad : segRatio + capPad);
  vSegRatio = segRatio;
  vPathFrac = pathFrac + (endSign * (1.0 / 96.0));
  vLocalAge = vertAge;
  vFlareBoost = flareBoost;
  vSeed = aMeta.w;
  vDist = camDist;

  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

const BOLIDE_WAKE_FRAG = /* glsl */ `
precision highp float;

in vec2 vCapsuleUv;
in float vSegRatio;
in float vPathFrac;
in float vLocalAge;
in float vFlareBoost;
in float vSeed;
in float vDist;

uniform float uTime;
uniform float uBolideAge;
uniform float uFlightDuration;
uniform float uWakeDuration;
uniform float uSeed;

layout(location = 0) out vec4 fragColor;

float bwHash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float bwNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(bwHash21(i), bwHash21(i + vec2(1.0, 0.0)), u.x),
    mix(bwHash21(i + vec2(0.0, 1.0)), bwHash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  float headFrac = clamp(uBolideAge / max(uFlightDuration, 0.05), 0.0, 1.0);
  float headMask = smoothstep(headFrac + 0.008, headFrac - 0.022, vPathFrac);
  float coolT = clamp(vLocalAge / max(uWakeDuration, 0.1), 0.0, 1.0);
  if (headMask <= 0.003 || coolT >= 0.995) discard;

  // Curl-warped lateral plasma shredding as the persistent meteor train ages in the jet stream
  vec2 nCoord = vec2(vPathFrac * 26.0 + uSeed * 11.3, vCapsuleUv.x * 2.1 - uTime * 0.25);
  vec2 warp = vec2(bwNoise(nCoord + vec2(1.7, 5.1)), bwNoise(nCoord + vec2(6.3, 2.9))) - 0.5;
  float latDist = abs(vCapsuleUv.x + warp.x * (0.14 + 0.55 * coolT));
  float clampedY = clamp(vCapsuleUv.y, 0.0, vSegRatio);
  float d = length(vec2(latDist, vCapsuleUv.y - clampedY));
  if (d >= 1.0) discard;

  // Smooth entry & burnout taper along the trajectory
  float pathEnv = smoothstep(0.0, 0.07, vPathFrac) * smoothstep(1.0, 0.92, vPathFrac);

  // Shredding curl-filament mask: crisp solid plasma behind head -> ragged curled glowing wisps over 6s
  float wispTex = bwNoise(nCoord * 1.7 + warp * (1.2 + coolT * 2.2)) * 0.62
                + bwNoise(nCoord * 3.6 - warp * 1.4) * 0.38;
  float shredMask = mix(1.0, smoothstep(0.16 + coolT * 0.54, 0.92, wispTex + (1.0 - d) * 0.28), smoothstep(0.06, 0.72, coolT));

  // Cross-section relaxes from razor-hot plasma core into diffuse curled afterglow sheath
  float coreExp = mix(28.0, 4.2, coolT);
  float sheathExp = mix(7.5, 2.2, coolT);
  float core = exp(-d * d * coreExp);
  float sheath = exp(-d * d * sheathExp) * smoothstep(1.0, 0.06, d);

  // Authentic meteor train thermal evolution: hot white-amber -> ionized turquoise-amber -> curling smoky ember-teal
  vec3 hotCore = vec3(1.0, 0.95, 0.84);
  vec3 hotAmber = vec3(1.48, 0.64, 0.18);
  vec3 ionTurquoise = vec3(0.24, 1.28, 1.12);
  vec3 coolEmberTeal = vec3(0.42, 0.76, 0.72);

  float ionPhase = smoothstep(0.04, 0.26, coolT) * (1.0 - smoothstep(0.45, 0.90, coolT));
  vec3 coreCol = mix(hotCore, hotAmber, smoothstep(0.0, 0.22, coolT));
  coreCol = mix(coreCol, ionTurquoise, ionPhase * 0.55);
  coreCol = mix(coreCol, coolEmberTeal, smoothstep(0.55, 1.0, coolT));

  vec3 sheathCol = mix(ionTurquoise, hotAmber, 0.42 + 0.35 * sin(vPathFrac * 22.0 + vSeed * 9.0));
  sheathCol = mix(sheathCol, coolEmberTeal, smoothstep(0.48, 1.0, coolT));

  float ageFade = pow(max(1e-5, 1.0 - coolT), 1.65);
  float flareAmp = 1.0 + vFlareBoost * (1.15 - coolT * 0.45);
  float energy = headMask * pathEnv * shredMask * ageFade * flareAmp;

  vec3 hdr =
    coreCol * core * energy * mix(4.6, 0.85, coolT) +
    sheathCol * sheath * energy * mix(1.45, 0.55, coolT);

  float distAtten = exp(-vDist * 0.00038);
  hdr *= distAtten;
  if (any(isnan(hdr)) || any(isinf(hdr))) hdr = vec3(0.0);
  hdr = clamp(hdr, vec3(0.0), vec3(14.0));

  fragColor = vec4(hdr, 0.0);
}
`;

// ---------------------------------------------------------------------------
// GLSL3 Shaders — 10. Rising Helical Bioluminescent Spore Thermals (480 particles, 4 helices)
// ---------------------------------------------------------------------------

const HELIX_SPORE_VERT = /* glsl */ `
in vec4 aHelixInfo; // x: helixBaseX, y: helixBaseZ, z: strandAngle, w: yPhase (0..1)
in vec4 aProps;     // x: size, y: radius (16..24m), z: colorKind (0..1 gold->seafoam), w: spinAndPulse

uniform float uTime;
uniform vec3 uCameraPos;
uniform vec3 uCamMod;
uniform vec3 uWindMod; // x,z horizontal drift, y upward spiral rise
uniform float uBoxSize;
uniform float uHelixOpacity;

uniform vec3 uSonarOrigin;
uniform float uSonarRadius;
uniform float uSonarStrength;

out vec2 vUv;
out float vAlpha;
out float vKind;
out float vPulse;
out float vSonarExcite;

void main() {
  float halfBox = uBoxSize * 0.5;
  float spinSign = aProps.w < 0.5 ? 1.0 : -1.0;
  float pulseSeed = fract(aProps.w * 7.31);

  // Wrap each of the 4 widely spaced helix centers seamlessly in XZ around cameraPos
  vec2 centerRelXZ = mod(aHelixInfo.xy + uWindMod.xz - uCamMod.xz + halfBox, uBoxSize) - halfBox;
  // Continuous infinite upward spiral wrap along Y
  float yRel = mod(aHelixInfo.w * uBoxSize + uWindMod.y - uCamMod.y + halfBox, uBoxSize) - halfBox;

  // Helical double-strand geometry (~45m diameter rising thermal column!)
  float worldYApprox = uCameraPos.y + yRel;
  float theta = aHelixInfo.z + worldYApprox * (0.036 * spinSign) + uTime * (0.28 * spinSign);
  float rBreath = aProps.y * (0.86 + 0.16 * sin(worldYApprox * 0.022 + pulseSeed * 6.2831));
  vec3 rel = vec3(
    centerRelXZ.x + cos(theta) * rBreath,
    yRel,
    centerRelXZ.y + sin(theta) * rBreath
  );
  vec3 worldPos = uCameraPos + rel;

  float maxAxis = max(abs(rel.x), max(abs(rel.y), abs(rel.z)));
  float edgeFade = smoothstep(halfBox, halfBox * 0.62, maxAxis);
  float dist = length(rel);
  float radFade = smoothstep(halfBox * 1.0, halfBox * 0.58, dist);
  float nearFade = smoothstep(16.0, 48.0, dist);
  float alpha = edgeFade * radFade * nearFade * uHelixOpacity;

  // Vertex-cull behind-camera or faded particles before rasterization
  float viewZ = (viewMatrix * vec4(worldPos, 1.0)).z;
  if (viewZ > 6.0 || alpha < 0.006) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vAlpha = 0.0;
    return;
  }

  float sonarExcite = 0.0;
  if (uSonarStrength > 0.005) {
    float delta = length(worldPos - uSonarOrigin) - uSonarRadius;
    float dNorm = delta / 28.0;
    float waveFront = exp(-(dNorm * dNorm));
    float wake = smoothstep(-120.0, -8.0, delta) * (1.0 - smoothstep(-8.0, 18.0, delta)) * 0.55;
    sonarExcite = max(waveFront, wake) * uSonarStrength;
  }

  float pulse = 0.45 + 0.55 * sin(uTime * (0.95 + pulseSeed * 1.2) + aHelixInfo.z * 2.0 + yRel * 0.04);
  float size = max(aProps.x * (0.88 + 0.22 * pulse + sonarExcite * 0.48), dist * 0.0024);

  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 quadWorld = worldPos + (camRight * position.x + camUp * position.y) * size;

  vUv = position.xy * 2.0;
  vAlpha = alpha;
  vKind = aProps.z;
  vPulse = pulse;
  vSonarExcite = sonarExcite;

  gl_Position = projectionMatrix * viewMatrix * vec4(quadWorld, 1.0);
}
`;

const HELIX_SPORE_FRAG = /* glsl */ `
precision highp float;

in vec2 vUv;
in float vAlpha;
in float vKind;
in float vPulse;
in float vSonarExcite;

uniform float uBiolumBoost;
uniform float uLightningFlash;
uniform vec3 uLightningColor;

layout(location = 0) out vec4 fragColor;

void main() {
  if (vAlpha <= 0.004) discard;
  float r2 = dot(vUv, vUv);
  if (r2 >= 1.0) discard;

  float core = exp(-r2 * 22.0);
  float aura = exp(-r2 * 4.5) * smoothstep(1.0, 0.14, sqrt(r2));

  // Restrained NASA Juno photoreal palette: warm sunlit gold & soft seafoam-jade
  vec3 warmGold = vec3(1.58, 1.06, 0.36);
  vec3 paleAmber = vec3(1.72, 1.34, 0.68);
  vec3 softSeafoam = vec3(0.36, 1.42, 1.14);

  vec3 col = vKind < 0.55
    ? mix(warmGold, paleAmber, vKind / 0.55)
    : mix(paleAmber, softSeafoam, (vKind - 0.55) / 0.45);

  vec3 sonarTint = mix(vec3(0.28, 1.75, 1.65), vec3(1.85, 1.48, 0.68), step(0.5, vKind));
  col = mix(col, sonarTint, clamp(vSonarExcite * 0.72, 0.0, 1.0));
  col += uLightningColor * uLightningFlash * 0.35;

  float bioScale = clamp(uBiolumBoost, 0.65, 2.0);
  float energy = (0.36 + 0.54 * vPulse) * bioScale * (1.0 + vSonarExcite * 1.65);
  vec3 hdr = col * (core * 1.15 + aura * 0.30) * energy * vAlpha;
  if (any(isnan(hdr)) || any(isinf(hdr))) hdr = vec3(0.0);
  hdr = clamp(hdr, vec3(0.0), vec3(8.0));

  fragColor = vec4(hdr, 0.0);
}
`;

// ---------------------------------------------------------------------------
// Geometry Builders
// ---------------------------------------------------------------------------

function createQuadBaseGeometry() {
  const geo = new THREE.InstancedBufferGeometry();
  const positions = new Float32Array([
    -0.5, -0.5, 0,
     0.5, -0.5, 0,
     0.5,  0.5, 0,
    -0.5,  0.5, 0,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

function createSonarRingGeometry(radialSegments = 96) {
  const vertCount = (radialSegments + 1) * 2;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices = new Uint16Array(radialSegments * 6);

  let vPtr = 0;
  let uvPtr = 0;
  for (let i = 0; i <= radialSegments; i++) {
    const u = i / radialSegments;
    const theta = u * Math.PI * 2.0;
    const cx = Math.cos(theta);
    const sy = Math.sin(theta);

    positions[vPtr++] = cx;
    positions[vPtr++] = sy;
    positions[vPtr++] = -1.0;
    uvs[uvPtr++] = u;
    uvs[uvPtr++] = 0.0;

    positions[vPtr++] = cx;
    positions[vPtr++] = sy;
    positions[vPtr++] = 1.0;
    uvs[uvPtr++] = u;
    uvs[uvPtr++] = 1.0;
  }

  let iPtr = 0;
  for (let i = 0; i < radialSegments; i++) {
    const base = i * 2;
    indices[iPtr++] = base;
    indices[iPtr++] = base + 1;
    indices[iPtr++] = base + 2;

    indices[iPtr++] = base + 1;
    indices[iPtr++] = base + 3;
    indices[iPtr++] = base + 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  return geo;
}

function createDynamicRibbonGeometry(maxSegments) {
  const maxVerts = maxSegments * VERTS_PER_SEG;
  const maxIndices = maxSegments * INDICES_PER_SEG;

  const posArr = new Float32Array(maxVerts * 3);
  const otherArr = new Float32Array(maxVerts * 3);
  const ribbonArr = new Float32Array(maxVerts * 4);
  const metaArr = new Float32Array(maxVerts * 4);
  const indices = new Uint16Array(maxIndices);

  for (let s = 0; s < maxSegments; s++) {
    const vb = s * 4;
    const ib = s * 6;
    indices[ib + 0] = vb + 0;
    indices[ib + 1] = vb + 1;
    indices[ib + 2] = vb + 2;
    indices[ib + 3] = vb + 1;
    indices[ib + 4] = vb + 3;
    indices[ib + 5] = vb + 2;
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(posArr, 3);
  const otherAttr = new THREE.BufferAttribute(otherArr, 3);
  const ribbonAttr = new THREE.BufferAttribute(ribbonArr, 4);
  const metaAttr = new THREE.BufferAttribute(metaArr, 4);

  posAttr.setUsage(THREE.DynamicDrawUsage);
  otherAttr.setUsage(THREE.DynamicDrawUsage);
  ribbonAttr.setUsage(THREE.DynamicDrawUsage);
  metaAttr.setUsage(THREE.DynamicDrawUsage);

  geo.setAttribute('position', posAttr);
  geo.setAttribute('aOther', otherAttr);
  geo.setAttribute('aRibbon', ribbonAttr);
  geo.setAttribute('aMeta', metaAttr);
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.setDrawRange(0, 0);

  return {
    geo,
    maxSegments,
    posArr,
    otherArr,
    ribbonArr,
    metaArr,
    posAttr,
    otherAttr,
    ribbonAttr,
    metaAttr,
  };
}

// ---------------------------------------------------------------------------
// Stochastic Dielectric Random-Walk Generator (Photoreal Lightning, zero GC)
// ---------------------------------------------------------------------------

const _chainPool = Array.from({ length: 224 }, () => new THREE.Vector3());
const _walkWidthMod = new Float32Array(224);
const _tmpDir = new THREE.Vector3();
const _tmpU = new THREE.Vector3();
const _tmpV = new THREE.Vector3();
const _tmpBranchEnd = new THREE.Vector3();
const _tmpBranchDir = new THREE.Vector3();
const _tmpRoot = new THREE.Vector3();
const _walkCurDir = new THREE.Vector3();
const _walkAttract = new THREE.Vector3();
const _walkDoglegDir = new THREE.Vector3();
const _walkStepDir = new THREE.Vector3();
const _walkWanderDir = new THREE.Vector3();
const _tmpLateralAxis = new THREE.Vector3();
const _tmpDownAxis = new THREE.Vector3();
const _tmpConeRight = new THREE.Vector3();
const _tmpConeFwd = new THREE.Vector3();

function buildOrthogonalFrame(dir, outU, outV) {
  const ax = Math.abs(dir.x);
  const ay = Math.abs(dir.y);
  const az = Math.abs(dir.z);
  if (ay <= ax && ay <= az) {
    outU.set(0, 1, 0);
  } else if (ax <= az) {
    outU.set(1, 0, 0);
  } else {
    outU.set(0, 0, 1);
  }
  outU.cross(dir).normalize();
  outV.crossVectors(dir, outU).normalize();
}

/**
 * True Stochastic Dielectric Random-Walk into `outPoints[0..segCount]` (and `_walkWidthMod[0..segCount-1]`).
 * Produces authentic 20°–65° chaotic stepped-leader micro-crinkles, occasional sharp dogleg jogs,
 * and natural width/kink undulation — zero artificial midpoint triangles or straight polygon sticks!
 */
function generateDielectricWalk(start, baseDir, totalLength, segCount, opts, outPoints) {
  const n = Math.min(segCount, outPoints.length - 1);
  outPoints[0].copy(start);

  const crinkleMin = (opts.crinkleMinDeg ?? 20) * (Math.PI / 180);
  const crinkleMax = (opts.crinkleMaxDeg ?? 58) * (Math.PI / 180);
  const doglegProb = opts.doglegProb ?? 0.065;
  const driftPull = opts.driftPull ?? 0.34;
  const viewRight = opts.viewRight;
  const viewUp = opts.viewUp;
  const viewFwd = opts.viewFwd;
  const targetPoint = opts.targetPoint || null;
  const gravityAxis = opts.gravityAxis || null;
  const gravityPull = opts.gravityPull ?? 0.0;

  _walkCurDir.copy(baseDir).normalize();
  _walkWanderDir.copy(_walkCurDir);
  const baseStepLen = totalLength / Math.max(n, 1);

  let doglegRemaining = 0;
  let wanderPhase = randRange(0, Math.PI * 2);

  for (let i = 0; i < n; i++) {
    const t = i / n;
    const prev = outPoints[i];

    // Occasional sharp dielectric dogleg jog (dramatic sudden sideways/diagonal elbow for 3–6 steps!)
    if (!targetPoint && doglegRemaining <= 0 && i > 4 && i < n - 6 && Math.random() < doglegProb) {
      doglegRemaining = Math.floor(randRange(3, 7));
      const sideSign = Math.random() < 0.5 ? -1.0 : 1.0;
      _walkDoglegDir
        .copy(baseDir)
        .multiplyScalar(randRange(0.22, 0.55))
        .addScaledVector(viewRight, sideSign * randRange(0.75, 1.35))
        .addScaledVector(viewUp, randRange(-0.35, 0.25))
        .addScaledVector(viewFwd, randRange(-0.28, 0.28))
        .normalize();
    }

    if (targetPoint) {
      // Targeted leader arc (e.g. horizontal cross-webbing leader connecting multi-trunk anvil bolts!)
      _walkAttract.subVectors(targetPoint, prev);
      const remDist = _walkAttract.length();
      if (remDist > 0.01) {
        _walkAttract.divideScalar(remDist);
      } else {
        _walkAttract.copy(baseDir);
      }
      // Pull tighter over the final 35% so the cross-arc locks cleanly onto the second trunk
      const lockPull = clamp(driftPull + smoothstep(0.55, 1.0, t) * 0.58, 0.15, 0.94);
      _walkCurDir.lerp(_walkAttract, lockPull).normalize();
    } else {
      // Gentle macro wander + optional dogleg + gradual downward tree-root droop on forks
      wanderPhase += randRange(0.12, 0.28);
      if (doglegRemaining > 0) {
        _walkAttract.copy(_walkDoglegDir);
        doglegRemaining--;
      } else {
        _walkAttract
          .copy(baseDir)
          .addScaledVector(viewRight, Math.sin(wanderPhase) * 0.28)
          .addScaledVector(viewFwd, Math.cos(wanderPhase * 0.7) * 0.14);
        if (gravityAxis && gravityPull > 0.001) {
          _walkAttract.addScaledVector(gravityAxis, gravityPull * t);
        }
        _walkAttract.normalize();
      }
      _walkCurDir.lerp(_walkAttract, driftPull).normalize();
    }

    // Chaotic 20°–65° stepped-leader micro-crinkle around _walkCurDir!
    buildOrthogonalFrame(_walkCurDir, _tmpU, _tmpV);
    const crinkleAmp = targetPoint ? (1.0 - smoothstep(0.75, 1.0, t) * 0.85) : 1.0;
    const theta = randRange(crinkleMin, crinkleMax) * crinkleAmp;
    const phi = randRange(0, Math.PI * 2);
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    _walkStepDir
      .copy(_walkCurDir)
      .multiplyScalar(cosT)
      .addScaledVector(_tmpU, Math.cos(phi) * sinT)
      .addScaledVector(_tmpV, Math.sin(phi) * sinT)
      .normalize();

    // Non-uniform dielectric step length (breaks any uniform grid/polygon cadence!)
    let stepLen = baseStepLen * randRange(0.58, 1.52);
    if (targetPoint) {
      const remSteps = Math.max(1, n - i);
      const remDist = prev.distanceTo(targetPoint);
      stepLen = (remDist / remSteps) * (i === n - 1 ? 1.0 : randRange(0.72, 1.32));
    }

    const next = outPoints[i + 1];
    if (targetPoint && i === n - 1) {
      next.copy(targetPoint);
    } else {
      next.copy(prev).addScaledVector(_walkStepDir, stepLen);
    }

    // Slight natural width/brightness undulation amplified right at sharp dielectric kinks
    const kinkNorm = clamp((theta - crinkleMin) / Math.max(crinkleMax - crinkleMin, 0.01), 0, 1);
    _walkWidthMod[i] = randRange(0.84, 1.18) * (0.94 + kinkNorm * 0.24);

    // Let curDir inherit part of the crinkle so consecutive steps flow into authentic jagged elbows
    _walkCurDir.lerp(_walkStepDir, 0.42).normalize();
  }

  return n + 1;
}

// ---------------------------------------------------------------------------
// 11-Biome Lightning Palette Profiles (gracefully synced to V6 Biome IDs 0..10)
// ---------------------------------------------------------------------------

const BIOME_BOLT_PALETTES = [
  // 0: Ammonia Citadels — crisp ice-cyan & sapphire white
  { primary: [0.68, 0.94, 1.32], alt: [0.85, 0.98, 1.25], widthScale: 1.0 },
  // 1: Great Red Cyclone — molten copper-gold & fiery amber
  { primary: [1.38, 0.82, 0.36], alt: [1.42, 1.06, 0.54], widthScale: 1.08 },
  // 2: Rose-Gold Alpenglow — pearlescent rose-magenta & champagne
  { primary: [1.35, 0.78, 1.18], alt: [1.38, 1.08, 0.92], widthScale: 0.96 },
  // 3: Turquoise Ice Stratosphere — glacial aquamarine & frost-cyan
  { primary: [0.46, 1.28, 1.38], alt: [0.78, 1.18, 1.38], widthScale: 0.92 },
  // 4: Sulfur Aurora Belt — emerald-cyan & auroral ultraviolet
  { primary: [0.36, 1.36, 1.02], alt: [0.82, 0.62, 1.42], widthScale: 1.0 },
  // 5: Amber Abyssal Soup — blazing solar-gold & sulfur amber
  { primary: [1.38, 1.14, 0.56], alt: [1.35, 0.92, 0.42], widthScale: 1.02 },
  // 6: Obsidian Supercell — blinding electric cyan-white & storm-violet
  { primary: [0.62, 1.08, 1.42], alt: [0.96, 0.74, 1.42], widthScale: 1.14 },
  // 7: Emerald Phosphine Depths — eerie electric jade-emerald & cyan
  { primary: [0.32, 1.38, 0.86], alt: [0.45, 1.28, 1.25], widthScale: 1.0 },
  // 8: Crimson Plasma Squall — apocalyptic crimson-orange & plasma magenta
  { primary: [1.45, 0.44, 0.52], alt: [1.42, 0.72, 0.34], widthScale: 1.12 },
  // 9: Crystal Diamond Rain — electric violet-indigo & sapphire blue
  { primary: [0.76, 0.68, 1.48], alt: [0.54, 0.96, 1.48], widthScale: 1.02 },
  // 10: Cosmos Twilight Canyon — incandescent solar-gold & warm ivory-white
  { primary: [1.46, 1.24, 0.72], alt: [1.42, 1.38, 1.12], widthScale: 0.98 },
];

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

// ---------------------------------------------------------------------------
// Main Exported Class: StormAndParticleSystem
// ---------------------------------------------------------------------------

export class StormAndParticleSystem {
  constructor(scene, textureLoader = null) {
    this.scene = scene;

    // Subtle Scenario silky vapor micro-textures (safe 1x1 neutral fallback until async PNGs decode)
    this._vaporFallbackAlbedo = createNeutralVaporTex(186, 184, 180, 255, THREE.SRGBColorSpace);
    this._vaporFallbackNormal = createNeutralVaporTex(128, 128, 255, 255, THREE.NoColorSpace);
    this._vaporAlbedoTex = this._vaporFallbackAlbedo;
    this._vaporNormalTex = this._vaporFallbackNormal;
    this._ownedVaporTex = [];

    // Reusable scratch math objects (zero per-frame heap allocations)
    this._fwd = new THREE.Vector3(0, 0, -1);
    this._right = new THREE.Vector3(1, 0, 0);
    this._up = new THREE.Vector3(0, 1, 0);
    this._toBolt = new THREE.Vector3();
    this._boltStart = new THREE.Vector3();
    this._boltEnd = new THREE.Vector3();
    this._boltCenter = new THREE.Vector3();
    this._tleOrigin = new THREE.Vector3();
    this._tleAxis = new THREE.Vector3(0, 1, 0);
    this._bolidePrevPt = new THREE.Vector3();
    this._bolideCurPt = new THREE.Vector3();
    this._bolideNextPt = new THREE.Vector3();
    this._bolideVelDir = new THREE.Vector3(1, -0.25, 0).normalize();

    this._windAccumSpore = new THREE.Vector3();
    this._windAccumStreakA = new THREE.Vector3();
    this._windAccumStreakB = new THREE.Vector3();
    this._diamondAccumA = new THREE.Vector3();
    this._diamondAccumB = new THREE.Vector3();
    this._windAccumVirga = new THREE.Vector3();
    this._windAccumWisp = new THREE.Vector3();
    this._windAccumFogBank = new THREE.Vector3();
    this._windAccumThermal = new THREE.Vector3();
    this._windAccumHelix = new THREE.Vector3();
    this._windVel = new THREE.Vector3();

    this._camModSpore = new THREE.Vector3();
    this._camModStreak = new THREE.Vector3();
    this._camModDiamond = new THREE.Vector3();
    this._camModVirga = new THREE.Vector3();
    this._camModWisp = new THREE.Vector3();
    this._camModFogBank = new THREE.Vector3();
    this._camModThermal = new THREE.Vector3();
    this._camModHelix = new THREE.Vector3();
    this._biomeMistProfile = new THREE.Vector4();
    this._particleProfile = new THREE.Vector4();
    this._cosmosWeight = 0.0;

    this._zeroVel = new THREE.Vector3();
    this._defaultFwd = new THREE.Vector3(0, 0, -1);
    this._defaultSunDir = new THREE.Vector3(0.46, 0.56, -0.68).normalize();
    this._defaultLightColor = new THREE.Color(0x9be2ff);
    this._defaultCloudLit = new THREE.Color(0xf6dfc0);
    this._defaultCloudMid = new THREE.Color(0x9b6b49);
    this._defaultCloudShadow = new THREE.Color(0x2b1b15);
    this._defaultSunColor = new THREE.Color(0xffe1a6);
    this._defaultAmbientTop = new THREE.Color(0x6da4d6);
    this._defaultAmbientBottom = new THREE.Color(0x52301d);
    this._defaultFogColor = new THREE.Color(0x8a6d52);
    this._defaultAuroraA = new THREE.Color(0x22f2a6);
    this._defaultAccent = new THREE.Color(0x66d8ff);

    this._ringQuat = new THREE.Quaternion();
    this._zAxis = new THREE.Vector3(0, 0, 1);
    this._tmpColor = new THREE.Color();

    // Dielectric-walk snapshot pools (shared by superbolts, ambient crawlers, Red Sprites & Blue Jets — zero GC)
    this._trunkSnapshot = Array.from({ length: 208 }, () => new THREE.Vector3());
    this._trunkBSnapshot = Array.from({ length: 160 }, () => new THREE.Vector3());
    this._primarySnapshot = Array.from({ length: 64 }, () => new THREE.Vector3());
    this._secondarySnapshot = Array.from({ length: 36 }, () => new THREE.Vector3());
    this._tertiarySnapshot = Array.from({ length: 20 }, () => new THREE.Vector3());
    this._boltPhysOut = {
      trunkEnv: 0,
      branchEnv: 0,
      leaderHead: 0,
      returnStroke: 0,
      coolingPhase: 0,
    };

    // Storm & Event State
    this.lightningFlash = 0.0;
    this._spawnTimer = 3.2;
    this._tleSpawnTimer = 2.6;
    this._bolideTimer = randRange(24.0, 44.0); // Organic stratospheric grazing bolide timer (~36-68s cadence)
    this._diamondBurst = 0.0; // Temporary surge from triggerAtmosphericEvent
    this._auroraPulse = 0.0;  // Temporary 0..1 aurora surge exported in update()

    this._bolts = [];
    this._tles = [];
    this._activeBoltsOut = [];
    this._boltDescriptors = Array.from({ length: MAX_BOLTS }, () => ({
      pos: new THREE.Vector3(),
      color: new THREE.Color(0x9be2ff),
      intensity: 0,
    }));

    // Sonar state (shared with HDRPipeline + JovianEcosystem)
    this.sonar = {
      origin: new THREE.Vector3(),
      radius: 0,
      strength: 0,
      active: false,
    };
    this._sonarAge = 0;
    this._sonarForward = new THREE.Vector3(0, 0, -1);

    // Reusable update() payload
    this._updateResult = {
      activeBolts: this._activeBoltsOut,
      lightningFlash: 0,
      newBoltEvent: null,
      newBolideEvent: null,
      sonar: this.sonar,
      auroraPulse: 0,
    };
    this._boltEventOut = { distance: 0, pan: 0, intensity: 0 };
    this._bolideEventOut = { pos: new THREE.Vector3(), distance: 0, pan: 0, intensity: 0 };

    // Initialize all GPU subsystems
    this._initLightningPool();
    this._initTlePool();
    this._initBolide();
    this._initSonarVisuals();
    this._initBioSpores();
    this._initHelixSpores();
    this._initWindStreaks();
    this._initDiamondRain();
    this._initVirgaCurtains();
    this._initSmokeWisps();
    this._initFogBanks();
    this._initThermalPlumes();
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
      if (this._wispMat) this._wispMat.uniforms[uniformKey].value = tex;
      if (this._fogBankMat) this._fogBankMat.uniforms[uniformKey].value = tex;
      if (this._thermalMat) this._thermalMat.uniforms[uniformKey].value = tex;
    };

    loader.load(
      '/assets/textures/vapor-albedo.png',
      (tex) => applyTex('uVaporAlbedo', tex, THREE.SRGBColorSpace),
      undefined,
      () => {}
    );
    loader.load(
      '/assets/textures/vapor-normal.png',
      (tex) => applyTex('uVaporNormal', tex, THREE.NoColorSpace),
      undefined,
      () => {}
    );
  }

  // -------------------------------------------------------------------------
  // Shared Segment Ribbon Writer
  // -------------------------------------------------------------------------

  _appendRibbonSegment(buffers, segCursor, p0, p1, halfWidth, tier, metaX, metaY) {
    if (segCursor >= buffers.maxSegments) return segCursor;

    const vb = segCursor * VERTS_PER_SEG;
    const { posArr, otherArr, ribbonArr, metaArr } = buffers;
    const segLen = p0.distanceTo(p1);
    const seed = Math.random();

    for (let k = 0; k < 4; k++) {
      const vi = vb + k;
      const isEnd = k >= 2;
      const sideSign = (k & 1) === 0 ? -1.0 : 1.0;

      const pa = isEnd ? p1 : p0;
      const pb = isEnd ? p0 : p1;

      const p3 = vi * 3;
      posArr[p3 + 0] = pa.x;
      posArr[p3 + 1] = pa.y;
      posArr[p3 + 2] = pa.z;

      otherArr[p3 + 0] = pb.x;
      otherArr[p3 + 1] = pb.y;
      otherArr[p3 + 2] = pb.z;

      const p4 = vi * 4;
      ribbonArr[p4 + 0] = sideSign;
      ribbonArr[p4 + 1] = isEnd ? 1.0 : 0.0;
      ribbonArr[p4 + 2] = halfWidth;
      ribbonArr[p4 + 3] = tier;

      metaArr[p4 + 0] = metaX;
      metaArr[p4 + 1] = metaY;
      metaArr[p4 + 2] = segLen;
      metaArr[p4 + 3] = seed;
    }

    return segCursor + 1;
  }

  // -------------------------------------------------------------------------
  // Subsystem 1: 4-Slot Photoreal Lichtenberg HDR Lightning Pool
  // -------------------------------------------------------------------------

  _initLightningPool() {
    const puffGeo = new THREE.PlaneGeometry(1, 1);

    for (let i = 0; i < MAX_BOLTS; i++) {
      const buffers = createDynamicRibbonGeometry(MAX_SEGMENTS_PER_BOLT);

      const material = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: LIGHTNING_VERT,
        fragmentShader: LIGHTNING_FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        premultipliedAlpha: true,
        uniforms: {
          uTime: { value: 0 },
          uTrunkEnv: { value: 0 },
          uBranchEnv: { value: 0 },
          uReturnStroke: { value: 0 },
          uCoolingPhase: { value: 0 },
          uPeakPower: { value: 26.0 },
          uLeaderHead: { value: 0.0 },
          uSheetMode: { value: 0.0 },
          uBoltColor: { value: new THREE.Color(0x9be2ff) },
        },
      });

      const mesh = new THREE.Mesh(buffers.geo, material);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 20;
      this.scene.add(mesh);

      // Dual anisotropic horizontal cloud-base diffusion glows (aspect ~3.5:1 along cloud belly, ZERO round balls!)
      const createPuff = () => {
        const mat = new THREE.ShaderMaterial({
          glslVersion: THREE.GLSL3,
          vertexShader: BOLT_CLOUD_PUFF_VERT,
          fragmentShader: BOLT_CLOUD_PUFF_FRAG,
          transparent: true,
          depthWrite: false,
          depthTest: true,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          premultipliedAlpha: true,
          uniforms: {
            uCenter: { value: new THREE.Vector3() },
            uSize: { value: new THREE.Vector2(360, 100) },
            uHorizAxis: { value: new THREE.Vector3(1, 0, 0) },
            uVertAxis: { value: new THREE.Vector3(0, 1, 0) },
            uIntensity: { value: 0 },
            uSeed: { value: Math.random() },
            uBoltColor: { value: new THREE.Color(0x9be2ff) },
          },
        });
        const pMesh = new THREE.Mesh(puffGeo, mat);
        pMesh.frustumCulled = false;
        pMesh.visible = false;
        pMesh.renderOrder = 19;
        this.scene.add(pMesh);
        return { mat, mesh: pMesh };
      };

      const puffA = createPuff();
      const puffB = createPuff();

      this._bolts.push({
        active: false,
        age: 0,
        lifetime: 0.72,
        leaderDuration: 0.08,
        peakCoreHDR: 26.0,
        peakCloudLight: 14.0,
        sheetMode: 0.0,
        pos: new THREE.Vector3(),
        entryPos: new THREE.Vector3(),
        exitPos: new THREE.Vector3(),
        color: new THREE.Color(0x9be2ff),
        tRestrike1: 0.28,
        ampRestrike1: 0.85,
        tRestrike2: 0.54,
        ampRestrike2: 0.62,
        hasRestrike2: true,
        buffers,
        material,
        mesh,
        puffAMat: puffA.mat,
        puffAMesh: puffA.mesh,
        puffBMat: puffB.mat,
        puffBMesh: puffB.mesh,
        segCursor: 0,
      });
    }
  }

  /**
   * Emits a 4-tier spidery dendritic root web (Primary -> Secondary -> Tertiary -> Quaternary hairline spider-veins)
   * branching organically at authentic 18°–55° tree-root angles off a generated trunk snapshot.
   * `lateralAxis` is perpendicular to `mainDir` in the camera plane, so BOTH vertical superbolts
   * AND horizontal anvil crawlers fork & dogleg cleanly across the sky!
   */
  _emitSpideryBranchTree(slot, trunkPts, trunkSegs, trunkLen, mainDir, baseTrunkHalfWidth, primaryCount, maxSegsAllowed, lateralAxis, viewUp) {
    const startSegBudget = slot.segCursor;
    const segLimit = Math.min(MAX_SEGMENTS_PER_BOLT, startSegBudget + maxSegsAllowed);

    for (let b = 0; b < primaryCount; b++) {
      if (slot.segCursor + 24 >= segLimit) break;

      // Distribute branches organically from upper cloud emergence down through lower canopy
      const frac = clamp(
        0.06 + (b / Math.max(primaryCount, 1)) * 0.78 + randRange(-0.035, 0.035),
        0.04,
        0.86
      );
      const anchorIdx = Math.floor(frac * trunkSegs);
      const branchRoot = trunkPts[anchorIdx];

      // Organic tree-root branching angle (18°–55° laterally off main return channel!)
      const lateralSign = (b % 2 === 0 ? 1.0 : -1.0) * (Math.random() < 0.18 ? -1.0 : 1.0);
      const forkAngle = randRange(18.0, 55.0) * (Math.PI / 180);
      const sinA = Math.sin(forkAngle);
      const cosA = Math.cos(forkAngle);

      _tmpBranchDir
        .copy(mainDir)
        .multiplyScalar(cosA)
        .addScaledVector(lateralAxis, lateralSign * sinA * randRange(0.82, 1.15))
        .addScaledVector(this._fwd, randRange(-0.28, 0.28) * sinA)
        .normalize();

      const branchLen = trunkLen * (1.0 - frac * 0.42) * randRange(0.32, 0.66);
      const pSegTarget = Math.floor(randRange(30, 46));
      const pVerts = generateDielectricWalk(
        branchRoot,
        _tmpBranchDir,
        branchLen,
        pSegTarget,
        {
          crinkleMinDeg: 22,
          crinkleMaxDeg: 62,
          doglegProb: 0.08,
          driftPull: 0.28,
          viewRight: lateralAxis,
          viewUp,
          viewFwd: this._fwd,
          gravityAxis: mainDir,
          gravityPull: 0.22,
        },
        this._primarySnapshot
      );

      const pSegs = pVerts - 1;
      // Extreme trunk-vs-branch contrast: razor-fine primary forks (~0.24–0.38x trunk width!)
      const primaryStartWidth = baseTrunkHalfWidth * randRange(0.24, 0.38) * (1.0 - frac * 0.20);

      for (let s = 0; s < pSegs; s++) {
        if (slot.segCursor >= segLimit) break;
        const st = s / pSegs;
        const w = primaryStartWidth * (1.0 - st * 0.72) * _walkWidthMod[s];
        slot.segCursor = this._appendRibbonSegment(
          slot.buffers,
          slot.segCursor,
          this._primarySnapshot[s],
          this._primarySnapshot[s + 1],
          w,
          0.34,
          clamp(frac * 0.68 + st * 0.24, 0.0, 1.0),
          st
        );
      }

      // Tier 2: Secondary Spidery Forks (1–2 per primary × 18–26 crinkly walk segments)
      const secCount = Math.random() < 0.68 ? 2 : 1;
      for (let sc = 0; sc < secCount; sc++) {
        if (slot.segCursor + 18 >= segLimit) break;
        const sFrac = clamp(0.16 + sc * 0.36 + randRange(-0.07, 0.10), 0.10, 0.74);
        const sAnchorIdx = Math.floor(sFrac * pSegs);
        const sRoot = this._primarySnapshot[sAnchorIdx];

        const secSign = (sc + b) % 2 === 0 ? lateralSign : -lateralSign;
        const secAngle = randRange(22.0, 56.0) * (Math.PI / 180);
        _tmpBranchDir
          .subVectors(this._primarySnapshot[Math.min(pSegs, sAnchorIdx + 4)], sRoot)
          .normalize()
          .multiplyScalar(Math.cos(secAngle))
          .addScaledVector(lateralAxis, secSign * Math.sin(secAngle) * randRange(0.8, 1.2))
          .addScaledVector(mainDir, 0.25)
          .normalize();

        const secLen = branchLen * (1.0 - sFrac * 0.38) * randRange(0.34, 0.58);
        const sSegTarget = Math.floor(randRange(16, 25));
        const sVerts = generateDielectricWalk(
          sRoot,
          _tmpBranchDir,
          secLen,
          sSegTarget,
          {
            crinkleMinDeg: 26,
            crinkleMaxDeg: 65,
            doglegProb: 0.09,
            driftPull: 0.26,
            viewRight: lateralAxis,
            viewUp,
            viewFwd: this._fwd,
            gravityAxis: mainDir,
            gravityPull: 0.25,
          },
          this._secondarySnapshot
        );

        const sSegs = sVerts - 1;
        const secStartWidth = primaryStartWidth * randRange(0.52, 0.70) * (1.0 - sFrac * 0.30);

        for (let s = 0; s < sSegs; s++) {
          if (slot.segCursor >= segLimit) break;
          const st = s / sSegs;
          const w = secStartWidth * (1.0 - st * 0.74) * _walkWidthMod[s];
          slot.segCursor = this._appendRibbonSegment(
            slot.buffers,
            slot.segCursor,
            this._secondarySnapshot[s],
            this._secondarySnapshot[s + 1],
            w,
            0.62,
            clamp(frac * 0.68 + sFrac * 0.18 + st * 0.14, 0.0, 1.0),
            st
          );
        }

        // Tier 3: Tertiary Fine Dendritic Veins (1–2 per secondary × 10–14 crinkly segments)
        const tertCount = Math.random() < 0.72 ? 2 : 1;
        for (let tt = 0; tt < tertCount; tt++) {
          if (slot.segCursor + 10 >= segLimit) break;
          const tFrac = clamp(0.18 + tt * 0.38 + randRange(-0.08, 0.10), 0.12, 0.76);
          const tAnchorIdx = Math.floor(tFrac * sSegs);
          const tRoot = this._secondarySnapshot[tAnchorIdx];

          const tertSign = (tt + sc + b) % 2 === 0 ? 1.0 : -1.0;
          const tertAngle = randRange(24.0, 58.0) * (Math.PI / 180);
          _tmpBranchDir
            .subVectors(this._secondarySnapshot[sSegs], this._secondarySnapshot[0])
            .normalize()
            .multiplyScalar(Math.cos(tertAngle))
            .addScaledVector(lateralAxis, tertSign * Math.sin(tertAngle) * randRange(0.85, 1.25))
            .addScaledVector(mainDir, 0.22)
            .normalize();

          const tertLen = secLen * randRange(0.32, 0.56);
          const tSegTarget = Math.floor(randRange(9, 14));
          const tVerts = generateDielectricWalk(
            tRoot,
            _tmpBranchDir,
            tertLen,
            tSegTarget,
            {
              crinkleMinDeg: 28,
              crinkleMaxDeg: 66,
              doglegProb: 0.08,
              driftPull: 0.25,
              viewRight: lateralAxis,
              viewUp,
              viewFwd: this._fwd,
            },
            this._tertiarySnapshot
          );

          const tSegs = tVerts - 1;
          const tertStartWidth = secStartWidth * randRange(0.52, 0.70) * (1.0 - tFrac * 0.28);

          for (let s = 0; s < tSegs; s++) {
            if (slot.segCursor >= segLimit) break;
            const st = s / tSegs;
            const w = tertStartWidth * (1.0 - st * 0.76) * _walkWidthMod[s];
            slot.segCursor = this._appendRibbonSegment(
              slot.buffers,
              slot.segCursor,
              this._tertiarySnapshot[s],
              this._tertiarySnapshot[s + 1],
              w,
              0.82,
              clamp(frac * 0.68 + sFrac * 0.16 + tFrac * 0.10 + st * 0.08, 0.0, 1.0),
              st
            );
          }

          // Tier 4: Quaternary Hairline Spider-Veins (0.8–1.6px silver-violet gossamer threads!)
          if (slot.segCursor + 6 < segLimit && Math.random() < 0.78) {
            const qFrac = randRange(0.22, 0.68);
            const qRoot = this._tertiarySnapshot[Math.floor(qFrac * tSegs)];
            const qSign = Math.random() < 0.5 ? -1.0 : 1.0;
            _tmpBranchDir
              .subVectors(this._tertiarySnapshot[tSegs], this._tertiarySnapshot[0])
              .normalize()
              .addScaledVector(lateralAxis, qSign * randRange(0.55, 1.3))
              .addScaledVector(viewUp, randRange(-0.55, 0.35))
              .normalize();

            const qLen = tertLen * randRange(0.32, 0.60);
            const qVerts = generateDielectricWalk(
              qRoot,
              _tmpBranchDir,
              qLen,
              Math.floor(randRange(5, 9)),
              {
                crinkleMinDeg: 30,
                crinkleMaxDeg: 68,
                doglegProb: 0.06,
                driftPull: 0.24,
                viewRight: lateralAxis,
                viewUp,
                viewFwd: this._fwd,
              },
              _chainPool
            );

            const qSegs = qVerts - 1;
            const qStartWidth = tertStartWidth * randRange(0.48, 0.68);
            for (let s = 0; s < qSegs; s++) {
              if (slot.segCursor >= segLimit) break;
              const st = s / qSegs;
              const w = qStartWidth * (1.0 - st * 0.80) * _walkWidthMod[s];
              slot.segCursor = this._appendRibbonSegment(
                slot.buffers,
                slot.segCursor,
                _chainPool[s],
                _chainPool[s + 1],
                w,
                0.96,
                clamp(frac * 0.68 + sFrac * 0.16 + tFrac * 0.10 + qFrac * 0.05 + st * 0.04, 0.0, 1.0),
                st
              );
            }
          }
        }
      }
    }
  }

  _buildBoltGeometry(slot, startPos, endPos, viewRight, viewUp, isSuperbolt, widthMult = 1.0, isMultiTrunk = false) {
    slot.segCursor = 0;

    const mainDir = _tmpDir.subVectors(endPos, startPos);
    const trunkLen = Math.max(mainDir.length(), 10.0);
    mainDir.divideScalar(trunkLen);

    // Compute camera-plane lateral axis strictly orthogonal to mainDir so horizontal anvil crawlers
    // AND vertical superbolts both spread crinkly spidery forks & doglegs perpendicular to their path!
    _tmpLateralAxis.crossVectors(this._fwd, mainDir);
    if (_tmpLateralAxis.lengthSq() > 1e-4) {
      _tmpLateralAxis.normalize();
    } else {
      _tmpLateralAxis.copy(viewRight);
    }

    // Blazing incandescent return-stroke trunk (~3x wider glow envelope than primary spider forks!)
    // Ambient & crawler bolts stay razor-fine (1.75–2.75m) so every sky flash looks identically photoreal!
    const baseTrunkHalfWidth = (isSuperbolt ? randRange(2.5, 3.7) : randRange(1.75, 2.75)) * widthMult;

    if (!isMultiTrunk) {
      // SINGLE MEGA-SUPERBOLT OR HORIZONTAL ANVIL CRAWLER: 165–198 fine crinkly stochastic dielectric-walk segments!
      const trunkSegTarget = Math.floor(randRange(165, 198));
      const trunkVerts = generateDielectricWalk(
        startPos,
        mainDir,
        trunkLen,
        trunkSegTarget,
        {
          crinkleMinDeg: 20,
          crinkleMaxDeg: 56,
          doglegProb: 0.078,
          driftPull: 0.34,
          viewRight: _tmpLateralAxis,
          viewUp: mainDir,
          viewFwd: this._fwd,
        },
        this._trunkSnapshot
      );

      const trunkSegs = trunkVerts - 1;
      for (let i = 0; i < trunkSegs; i++) {
        const t = i / trunkSegs;
        // Slight organic width & brightness undulation along kinks
        const widthScale = (1.0 - t * 0.30) * _walkWidthMod[i];
        slot.segCursor = this._appendRibbonSegment(
          slot.buffers,
          slot.segCursor,
          this._trunkSnapshot[i],
          this._trunkSnapshot[i + 1],
          baseTrunkHalfWidth * widthScale,
          0.0,
          t * 0.68,
          t
        );
      }

      // Anchor horizontal cloud-belly diffusion glows at cloud entry & mid-cloud layer
      slot.entryPos.copy(this._trunkSnapshot[Math.floor(trunkSegs * randRange(0.05, 0.12))]);
      slot.pos.copy(this._trunkSnapshot[Math.floor(trunkSegs * randRange(0.32, 0.48))]);
      slot.exitPos.copy(this._trunkSnapshot[Math.floor(trunkSegs * randRange(0.45, 0.62))]);

      // 11–14 primary spidery forks expanding into 16–24+ major dendritic branches across 4 tiers!
      const primaryCount = isSuperbolt ? Math.floor(randRange(11, 15)) : Math.floor(randRange(10, 14));
      this._emitSpideryBranchTree(
        slot,
        this._trunkSnapshot,
        trunkSegs,
        trunkLen,
        mainDir,
        baseTrunkHalfWidth,
        primaryCount,
        MAX_SEGMENTS_PER_BOLT - slot.segCursor,
        _tmpLateralAxis,
        viewUp
      );
    } else {
      // MULTI-TRUNK ANVIL CLUSTER (Photo 3 — ~35% of storm superbolts!):
      // Two blazing trunks branching down from one wide horizontal cloud-belly hotspot + cross-webbing leader arcs!
      const separation = randRange(82.0, 152.0);
      const startA = _tmpRoot.copy(startPos).addScaledVector(viewRight, -separation * 0.5);
      const startB = _tmpBranchEnd.copy(startPos).addScaledVector(viewRight, separation * 0.5).addScaledVector(viewUp, randRange(-18, 18));

      const dirA = _tmpBranchDir.copy(mainDir).addScaledVector(viewRight, randRange(-0.18, -0.04)).normalize();
      const trunkASegTarget = Math.floor(randRange(135, 155));
      const trunkAVerts = generateDielectricWalk(
        startA,
        dirA,
        trunkLen * randRange(0.92, 1.06),
        trunkASegTarget,
        { crinkleMinDeg: 20, crinkleMaxDeg: 54, doglegProb: 0.075, driftPull: 0.34, viewRight: _tmpLateralAxis, viewUp, viewFwd: this._fwd },
        this._trunkSnapshot
      );
      const trunkASegs = trunkAVerts - 1;
      for (let i = 0; i < trunkASegs; i++) {
        const t = i / trunkASegs;
        slot.segCursor = this._appendRibbonSegment(
          slot.buffers,
          slot.segCursor,
          this._trunkSnapshot[i],
          this._trunkSnapshot[i + 1],
          baseTrunkHalfWidth * (1.0 - t * 0.30) * _walkWidthMod[i],
          0.0,
          t * 0.68,
          t
        );
      }

      const dirB = _tmpBranchDir.copy(mainDir).addScaledVector(viewRight, randRange(0.04, 0.22)).normalize();
      const trunkBSegTarget = Math.floor(randRange(130, 150));
      const trunkBVerts = generateDielectricWalk(
        startB,
        dirB,
        trunkLen * randRange(0.88, 1.04),
        trunkBSegTarget,
        { crinkleMinDeg: 20, crinkleMaxDeg: 56, doglegProb: 0.075, driftPull: 0.34, viewRight: _tmpLateralAxis, viewUp, viewFwd: this._fwd },
        this._trunkBSnapshot
      );
      const trunkBSegs = trunkBVerts - 1;
      const widthB = baseTrunkHalfWidth * randRange(0.76, 0.96);
      for (let i = 0; i < trunkBSegs; i++) {
        const t = i / trunkBSegs;
        slot.segCursor = this._appendRibbonSegment(
          slot.buffers,
          slot.segCursor,
          this._trunkBSnapshot[i],
          this._trunkBSnapshot[i + 1],
          widthB * (1.0 - t * 0.32) * _walkWidthMod[i],
          0.0,
          t * 0.68,
          t
        );
      }

      // 1–2 Wild Crinkled Horizontal Cross-Webbing Leader Arcs bridging Trunk A <-> Trunk B under the cloud belly!
      const bridgeCount = Math.random() < 0.65 ? 2 : 1;
      for (let br = 0; br < bridgeCount; br++) {
        const fracA = clamp(0.12 + br * 0.18 + randRange(-0.04, 0.05), 0.06, 0.44);
        const fracB = clamp(0.10 + br * 0.20 + randRange(-0.05, 0.06), 0.06, 0.46);
        const ptA = this._trunkSnapshot[Math.floor(fracA * trunkASegs)];
        const ptB = this._trunkBSnapshot[Math.floor(fracB * trunkBSegs)];
        const bridgeDist = ptA.distanceTo(ptB);
        _tmpBranchDir.subVectors(ptB, ptA).normalize();

        const brSegTarget = Math.floor(randRange(38, 56));
        const brVerts = generateDielectricWalk(
          ptA,
          _tmpBranchDir,
          bridgeDist,
          brSegTarget,
          {
            crinkleMinDeg: 24,
            crinkleMaxDeg: 62,
            doglegProb: 0.0,
            driftPull: 0.26,
            viewRight: _tmpLateralAxis,
            viewUp,
            viewFwd: this._fwd,
            targetPoint: ptB,
          },
          _chainPool
        );
        const brSegs = brVerts - 1;
        const brW = baseTrunkHalfWidth * (br === 0 ? randRange(0.42, 0.62) : randRange(0.26, 0.40));
        for (let s = 0; s < brSegs; s++) {
          const st = s / brSegs;
          slot.segCursor = this._appendRibbonSegment(
            slot.buffers,
            slot.segCursor,
            _chainPool[s],
            _chainPool[s + 1],
            brW * _walkWidthMod[s],
            br === 0 ? 0.14 : 0.36,
            clamp(fracA * 0.68 + st * 0.20, 0.0, 1.0),
            0.25 // stay continuously bright across bridge endpoints
          );
        }
      }

      // Anchor horizontal cloud-belly hotspot right across BOTH linked trunks' cloud emergence!
      slot.entryPos.addVectors(
        this._trunkSnapshot[Math.floor(trunkASegs * 0.08)],
        this._trunkBSnapshot[Math.floor(trunkBSegs * 0.08)]
      ).multiplyScalar(0.5);
      slot.pos.addVectors(
        this._trunkSnapshot[Math.floor(trunkASegs * 0.36)],
        this._trunkBSnapshot[Math.floor(trunkBSegs * 0.36)]
      ).multiplyScalar(0.5);
      slot.exitPos.addVectors(
        this._trunkSnapshot[Math.floor(trunkASegs * 0.26)],
        this._trunkBSnapshot[Math.floor(trunkBSegs * 0.26)]
      ).multiplyScalar(0.5);

      const remBudget = MAX_SEGMENTS_PER_BOLT - slot.segCursor;
      const halfBudget = Math.floor(remBudget * 0.52);
      this._emitSpideryBranchTree(slot, this._trunkSnapshot, trunkASegs, trunkLen, mainDir, baseTrunkHalfWidth, 7, halfBudget, _tmpLateralAxis, viewUp);
      this._emitSpideryBranchTree(slot, this._trunkBSnapshot, trunkBSegs, trunkLen, mainDir, widthB, 7, MAX_SEGMENTS_PER_BOLT - slot.segCursor, _tmpLateralAxis, viewUp);
    }

    const { geo, posAttr, otherAttr, ribbonAttr, metaAttr } = slot.buffers;
    posAttr.needsUpdate = true;
    otherAttr.needsUpdate = true;
    ribbonAttr.needsUpdate = true;
    metaAttr.needsUpdate = true;
    geo.setDrawRange(0, slot.segCursor * INDICES_PER_SEG);
  }

  _computeCameraBasis(forwardDir) {
    if (forwardDir && forwardDir.lengthSq() > 1e-6) {
      this._fwd.copy(forwardDir).normalize();
    } else {
      this._fwd.set(0, 0, -1);
    }

    if (Math.abs(this._fwd.y) < 0.94) {
      this._right.set(0, 1, 0).cross(this._fwd).negate().normalize();
    } else {
      this._right.set(1, 0, 0).cross(this._fwd).normalize();
    }
    this._up.crossVectors(this._right, this._fwd).normalize();
  }

  _selectBoltSlot() {
    let oldestIdx = 0;
    let oldestFrac = -1;
    for (let i = 0; i < MAX_BOLTS; i++) {
      if (!this._bolts[i].active) return this._bolts[i];
      const frac = this._bolts[i].age / Math.max(this._bolts[i].lifetime, 0.01);
      if (frac > oldestFrac) {
        oldestFrac = frac;
        oldestIdx = i;
      }
    }
    return this._bolts[oldestIdx];
  }

  _getBiomeId(biome) {
    if (!biome) return 0;
    if (biome.dominant && typeof biome.dominant.id === 'number') return biome.dominant.id;
    if (typeof biome.id === 'number') return biome.id;
    return 0;
  }

  _pickBoltStyle(biome, outColor) {
    const base = biome && biome.lightningColor ? biome.lightningColor : this._defaultLightColor;
    outColor.copy(base);
    const maxC = Math.max(outColor.r, outColor.g, outColor.b, 0.001);
    outColor.multiplyScalar(1.18 / maxC);

    const useAlt = Math.random() < 0.42;
    let widthScale = 1.0;

    // Smoothly weight-blend bolt hue & thickness across all 11 biomes (safely handles 10 or 11 weights!)
    const weights = biome && biome.weights;
    if (weights && weights.length > 0) {
      const count = Math.min(weights.length, BIOME_BOLT_PALETTES.length);
      let r = 0;
      let g = 0;
      let b = 0;
      let wSum = 0;
      widthScale = 0;
      for (let i = 0; i < count; i++) {
        const w = weights[i];
        if (w <= 0.001) continue;
        const pal = BIOME_BOLT_PALETTES[i];
        const rgb = useAlt ? pal.alt : pal.primary;
        r += rgb[0] * w;
        g += rgb[1] * w;
        b += rgb[2] * w;
        widthScale += pal.widthScale * w;
        wSum += w;
      }
      if (wSum > 0.001) {
        const inv = 1.0 / wSum;
        this._tmpColor.setRGB(r * inv, g * inv, b * inv);
        widthScale *= inv;
        outColor.lerp(this._tmpColor, 0.48);
        return widthScale;
      }
    }

    const biomeId = this._getBiomeId(biome);
    const pal = BIOME_BOLT_PALETTES[biomeId] || BIOME_BOLT_PALETTES[0];
    const rgb = useAlt ? pal.alt : pal.primary;
    this._tmpColor.setRGB(rgb[0], rgb[1], rgb[2]);
    outColor.lerp(this._tmpColor, 0.48);
    return pal.widthScale;
  }

  _spawnBoltInternal(cameraPos, forwardDir, biome, isSuperbolt) {
    this._computeCameraBasis(forwardDir);
    const slot = this._selectBoltSlot();

    let dist;
    let latSpread;
    let vertSpread;
    let boltLength;

    if (isSuperbolt) {
      dist = randRange(205.0, 445.0);
      latSpread = randRange(-0.34, 0.34) * dist;
      vertSpread = randRange(-0.14, 0.16) * dist;
      boltLength = randRange(360.0, 720.0);
    } else {
      const inFront = Math.random() < 0.72;
      dist = randRange(230.0, 880.0);
      if (inFront) {
        latSpread = randRange(-0.78, 0.78) * dist;
        vertSpread = randRange(-0.42, 0.42) * dist;
      } else {
        const sideSign = Math.random() < 0.5 ? -1 : 1;
        latSpread = sideSign * randRange(0.55, 1.15) * dist;
        vertSpread = randRange(-0.55, 0.55) * dist;
      }
      boltLength = randRange(300.0, 680.0);
    }

    this._boltCenter
      .copy(cameraPos)
      .addScaledVector(this._fwd, dist)
      .addScaledVector(this._right, latSpread)
      .addScaledVector(this._up, vertSpread);

    // Great Red Cyclone (id 1), Diamond Rain (id 9) & Cosmos Twilight (id 10) feature more sweeping sheared canyon arcs!
    const biomeId = this._getBiomeId(biome);
    const crawlerChance = (biomeId === 1 || biomeId === 9) ? 0.46 : (biomeId === 10 ? 0.42 : 0.30);
    const isHorizontalCrawler = !isSuperbolt && Math.random() < crawlerChance;
    const axisDir = _tmpDir;
    if (isHorizontalCrawler) {
      axisDir
        .copy(this._right)
        .multiplyScalar(Math.random() < 0.5 ? 1 : -1)
        .addScaledVector(this._up, randRange(-0.35, 0.35))
        .addScaledVector(this._fwd, randRange(-0.25, 0.25))
        .normalize();
    } else {
      axisDir
        .copy(this._up)
        .multiplyScalar(-1.0)
        .addScaledVector(this._right, randRange(-0.36, 0.36))
        .addScaledVector(this._fwd, randRange(-0.18, 0.18))
        .normalize();
    }

    this._boltStart.copy(this._boltCenter).addScaledVector(axisDir, -boltLength * 0.5);
    this._boltEnd.copy(this._boltCenter).addScaledVector(axisDir, boltLength * 0.5);

    const widthMult = this._pickBoltStyle(biome, slot.color);
    // ~35% of storm superbolts spawn as Multi-Trunk Anvil Clusters (2 linked trunks + cross-webbing leader arcs!)
    const isMultiTrunk = !isHorizontalCrawler && (isSuperbolt ? Math.random() < 0.38 : Math.random() < 0.32);
    this._buildBoltGeometry(slot, this._boltStart, this._boltEnd, this._right, this._up, isSuperbolt, widthMult, isMultiTrunk);

    // ~30% of procedural ambient storm flashes are deep in-cloud volumetric sheet-lightning flashes
    const isSheetFlash = !isSuperbolt && Math.random() < 0.30;
    slot.sheetMode = isSheetFlash ? randRange(0.68, 0.92) : 0.0;

    slot.active = true;
    slot.age = 0;
    slot.leaderDuration = isSuperbolt ? randRange(0.068, 0.084) : randRange(0.058, 0.085);
    slot.lifetime = isSuperbolt ? randRange(0.68, 0.90) : randRange(0.50, 0.80);
    slot.peakCoreHDR = isSuperbolt ? randRange(26.0, 40.0) : randRange(19.0, 30.0);
    slot.peakCloudLight = isSuperbolt
      ? randRange(14.5, 20.5)
      : (isSheetFlash ? randRange(12.0, 19.5) : randRange(7.5, 14.5));

    // Main-trunk dart-leader restrikes occur after the initial stepped-leader + return-stroke flash
    slot.tRestrike1 = randRange(0.26, 0.38) * slot.lifetime;
    slot.ampRestrike1 = randRange(0.76, 0.96);
    slot.hasRestrike2 = isSuperbolt ? Math.random() < 0.85 : Math.random() < 0.58;
    slot.tRestrike2 = randRange(0.52, 0.68) * slot.lifetime;
    slot.ampRestrike2 = randRange(0.48, 0.78);

    slot.material.uniforms.uBoltColor.value.copy(slot.color);
    slot.material.uniforms.uPeakPower.value = slot.peakCoreHDR;
    slot.material.uniforms.uSheetMode.value = slot.sheetMode;
    slot.material.uniforms.uTrunkEnv.value = 0.45;
    slot.material.uniforms.uBranchEnv.value = 0.52;
    slot.material.uniforms.uReturnStroke.value = 0.0;
    slot.material.uniforms.uCoolingPhase.value = 0.0;
    slot.material.uniforms.uLeaderHead.value = 0.12;
    slot.mesh.visible = true;

    // Position anisotropic ~3.5:1 horizontal cloud-base diffusion glow where bolt(s) pierce the cloud belly!
    const bellyScale = (isMultiTrunk ? 1.38 : 1.0) * (isSheetFlash ? 1.32 : (isSuperbolt ? 1.05 : 0.85));
    const puffAWidth = randRange(290, 410) * bellyScale;
    const puffAHeight = puffAWidth / randRange(3.2, 4.0); // ~3.5:1 horizontal cloud-belly sheet!
    slot.puffAMat.uniforms.uCenter.value.copy(slot.entryPos);
    slot.puffAMat.uniforms.uSize.value.set(puffAWidth, puffAHeight);
    slot.puffAMat.uniforms.uHorizAxis.value.copy(this._right);
    slot.puffAMat.uniforms.uVertAxis.value.copy(this._up);
    slot.puffAMat.uniforms.uSeed.value = Math.random();
    slot.puffAMat.uniforms.uBoltColor.value.copy(slot.color);
    slot.puffAMat.uniforms.uIntensity.value = isSheetFlash ? 1.15 : (isMultiTrunk ? 0.92 : 0.72);
    slot.puffAMesh.visible = true;

    const puffBWidth = randRange(210, 310) * bellyScale;
    const puffBHeight = puffBWidth / randRange(3.0, 3.8);
    slot.puffBMat.uniforms.uCenter.value.copy(slot.exitPos);
    slot.puffBMat.uniforms.uSize.value.set(puffBWidth, puffBHeight);
    slot.puffBMat.uniforms.uHorizAxis.value.copy(this._right);
    slot.puffBMat.uniforms.uVertAxis.value.copy(this._up);
    slot.puffBMat.uniforms.uSeed.value = Math.random();
    slot.puffBMat.uniforms.uBoltColor.value.copy(slot.color);
    slot.puffBMat.uniforms.uIntensity.value = isSheetFlash ? 0.95 : 0.45;
    slot.puffBMesh.visible = true;

    this._toBolt.subVectors(slot.pos, cameraPos);
    const actualDist = this._toBolt.length();
    const pan = actualDist > 0.01
      ? clamp(this._toBolt.dot(this._right) / actualDist, -1.0, 1.0)
      : 0.0;
    const proximityBoost = Math.exp(-actualDist / 680.0);
    const intensity = clamp(
      (isSuperbolt ? 0.78 : 0.42) + proximityBoost * (isSuperbolt ? 0.22 : 0.48),
      0.18,
      1.0
    );

    const fwdDot = actualDist > 0.01 ? Math.max(0.0, this._toBolt.dot(this._fwd) / actualDist) : 1.0;
    const flashKick = (isSuperbolt ? 0.44 : 0.28) * Math.exp(-actualDist / 520.0) * (0.45 + 0.55 * fwdDot);
    this.lightningFlash = Math.max(this.lightningFlash, clamp(flashKick, 0.0, 0.45));

    return { distance: actualDist, pan, intensity };
  }

  /**
   * Evaluates authentic slow-motion lightning physics:
   * 1) 0.00–0.085s: Stepped Leader races across the dendritic tree in electric violet
   * 2) 0.085–0.14s: Blinding Main Return Stroke surges down the trunk while branches flash & cool
   * 3) 0.15–0.85s: Dart-Leader Restrikes re-ignite mainly the PRIMARY TRUNK + beaded plasma afterglow!
   */
  _evalBoltPhysics(slot) {
    const t = slot.age;
    const life = slot.lifetime;
    const out = this._boltPhysOut;

    if (t >= life) {
      out.trunkEnv = 0;
      out.branchEnv = 0;
      out.leaderHead = 1.35;
      out.returnStroke = 0;
      out.coolingPhase = 1.0;
      return out;
    }

    const tLead = slot.leaderDuration;
    let trunkEnv = 0;
    let branchEnv = 0;
    let leaderHead = 1.35;
    let returnStroke = 0;
    let coolingPhase = 0;

    if (t < tLead) {
      // Phase 1: Stepped Leader visibly streaking downward & forking across clouds!
      const uLead = t / Math.max(tLead, 0.01);
      leaderHead = 0.06 + uLead * 1.04;
      trunkEnv = 0.30 + 0.28 * uLead;
      branchEnv = 0.42 + 0.34 * uLead;
      returnStroke = 0.0;
      coolingPhase = 0.0;
    } else {
      // Phase 2: Instant blinding Return Stroke surge down main channel!
      const dtR = t - tLead;
      const primaryReturn = Math.exp(-dtR * 12.5);
      returnStroke = primaryReturn;

      // Superheated main trunk retains a lingering glowing ionized channel for beaded afterglow
      trunkEnv = Math.max(primaryReturn, 0.28 * Math.exp(-dtR * 4.2));
      // Dendritic branches flash briefly on return stroke, then cool much faster than the main trunk
      branchEnv = Math.max(0.76 * Math.exp(-dtR * 18.0), 0.14 * Math.exp(-dtR * 5.8));
      leaderHead = 1.35;

      // Phase 3: Dart-Leader Restrikes flash predominantly along the PRIMARY TRUNK!
      if (t > slot.tRestrike1 - 0.012) {
        const dt1 = t - slot.tRestrike1;
        const pulse1 = dt1 < 0
          ? (1.0 + dt1 / 0.012) * slot.ampRestrike1
          : slot.ampRestrike1 * Math.exp(-dt1 * 13.5);
        trunkEnv = Math.max(trunkEnv, pulse1);
        branchEnv = Math.max(branchEnv, pulse1 * 0.16);
        returnStroke = Math.max(returnStroke, pulse1 * 0.85);
      }

      if (slot.hasRestrike2 && t > slot.tRestrike2 - 0.012) {
        const dt2 = t - slot.tRestrike2;
        const pulse2 = dt2 < 0
          ? (1.0 + dt2 / 0.012) * slot.ampRestrike2
          : slot.ampRestrike2 * Math.exp(-dt2 * 11.5);
        trunkEnv = Math.max(trunkEnv, pulse2);
        branchEnv = Math.max(branchEnv, pulse2 * 0.12);
        returnStroke = Math.max(returnStroke, pulse2 * 0.72);
      }

      // Cooling beaded plasma afterglow rises smoothly between & after return/restrike peaks
      coolingPhase = smoothstep(tLead + 0.04, life * 0.62, t) * (1.0 - returnStroke * 0.75);
    }

    const endFade = 1.0 - smoothstep(life * 0.74, life, t);
    out.trunkEnv = clamp(trunkEnv * endFade, 0.0, 1.0);
    out.branchEnv = clamp(branchEnv * endFade, 0.0, 1.0);
    out.leaderHead = leaderHead;
    out.returnStroke = clamp(returnStroke * endFade, 0.0, 1.0);
    out.coolingPhase = clamp(coolingPhase, 0.0, 1.0);
    return out;
  }

  triggerSuperbolt(cameraPos, forwardDir, biome) {
    const cam = cameraPos || this._zeroVel;
    const fwd = forwardDir || this._defaultFwd;
    return this._spawnBoltInternal(cam, fwd, biome, true);
  }

  // -------------------------------------------------------------------------
  // Subsystem 2: NASA Juno Red Sprites & Blue Jets (2-Slot TLE Pool)
  // -------------------------------------------------------------------------

  _initTlePool() {
    const haloGeo = new THREE.PlaneGeometry(1, 1);

    for (let i = 0; i < MAX_TLES; i++) {
      const buffers = createDynamicRibbonGeometry(MAX_SEGMENTS_PER_TLE);

      const material = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: TLE_RIBBON_VERT,
        fragmentShader: TLE_RIBBON_FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        premultipliedAlpha: true,
        uniforms: {
          uTime: { value: 0 },
          uEnvelope: { value: 0 },
          uPeakPower: { value: 14.0 },
          uKind: { value: 0.0 },
          uColorLow: { value: new THREE.Color(0x9a28ff) },
          uColorMid: { value: new THREE.Color(0xff1848) },
          uColorHigh: { value: new THREE.Color(0xff9eb8) },
        },
      });

      const mesh = new THREE.Mesh(buffers.geo, material);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 21;
      this.scene.add(mesh);

      const haloMat = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: TLE_HALO_VERT,
        fragmentShader: TLE_HALO_FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        premultipliedAlpha: true,
        uniforms: {
          uOrigin: { value: new THREE.Vector3() },
          uAxis: { value: new THREE.Vector3(0, 1, 0) },
          uSize: { value: new THREE.Vector2(180, 110) },
          uTime: { value: 0 },
          uIntensity: { value: 0 },
          uKind: { value: 0.0 },
          uColorA: { value: new THREE.Color(0xff2258) },
          uColorB: { value: new THREE.Color(0xff98c4) },
        },
      });

      const haloMesh = new THREE.Mesh(haloGeo, haloMat);
      haloMesh.frustumCulled = false;
      haloMesh.visible = false;
      haloMesh.renderOrder = 20;
      this.scene.add(haloMesh);

      this._tles.push({
        active: false,
        kind: 0, // 0 = Red Sprite, 1 = Blue Jet
        age: 0,
        lifetime: 0.85,
        pos: new THREE.Vector3(),
        cloudColor: new THREE.Color(0xff285a),
        peakCloudLight: 9.0,
        buffers,
        material,
        mesh,
        haloMat,
        haloMesh,
        segCursor: 0,
      });
    }
  }

  _selectTleSlot() {
    let oldestIdx = 0;
    let oldestFrac = -1;
    for (let i = 0; i < MAX_TLES; i++) {
      if (!this._tles[i].active) return this._tles[i];
      const frac = this._tles[i].age / Math.max(this._tles[i].lifetime, 0.01);
      if (frac > oldestFrac) {
        oldestFrac = frac;
        oldestIdx = i;
      }
    }
    return this._tles[oldestIdx];
  }

  /**
   * Emits a 3-tier crinkly stochastic dielectric-walk capillary subtree (Tier 1 -> Tier 2 -> Tier 3 spider hairs)
   * cascading downward & outward for Red Sprites within `segLimit`.
   */
  _emitSpriteCapillaryTree(slot, rootPt, initDir, pLen, pStartW, startHeightGrad, lateralSign, segLimit, viewRight, viewUp) {
    if (slot.segCursor + 12 >= segLimit) return;

    const pSegTarget = Math.min(Math.floor(randRange(18, 27)), segLimit - slot.segCursor);
    const pVerts = generateDielectricWalk(
      rootPt,
      initDir,
      pLen,
      pSegTarget,
      {
        crinkleMinDeg: 22,
        crinkleMaxDeg: 60,
        doglegProb: 0.075,
        driftPull: 0.28,
        viewRight,
        viewUp,
        viewFwd: this._fwd,
        gravityAxis: _tmpDownAxis,
        gravityPull: 0.36,
      },
      this._primarySnapshot
    );
    const pSegs = pVerts - 1;
    const pEndH = clamp(startHeightGrad - randRange(0.42, 0.68), 0.06, startHeightGrad);

    for (let s = 0; s < pSegs; s++) {
      if (slot.segCursor >= segLimit) break;
      const st = s / pSegs;
      const w = pStartW * (1.0 - st * 0.74) * _walkWidthMod[s];
      slot.segCursor = this._appendRibbonSegment(
        slot.buffers,
        slot.segCursor,
        this._primarySnapshot[s],
        this._primarySnapshot[s + 1],
        w,
        0.40,
        clamp(startHeightGrad + (pEndH - startHeightGrad) * st, 0.0, 1.0),
        st
      );
    }

    // Tier 2: 1–2 Fine Violet-Magenta Spider Capillaries branching off each primary capillary
    const secCount = slot.segCursor + 26 < segLimit ? 2 : 1;
    for (let sc = 0; sc < secCount; sc++) {
      if (slot.segCursor + 10 >= segLimit) break;
      const sFrac = clamp(0.18 + sc * 0.38 + randRange(-0.07, 0.09), 0.12, 0.76);
      const sAnchorIdx = Math.floor(sFrac * pSegs);
      const sRoot = this._primarySnapshot[sAnchorIdx];
      const sSign = sc % 2 === 0 ? lateralSign : -lateralSign;
      const sAngle = randRange(22.0, 56.0) * (Math.PI / 180);

      _tmpBranchDir
        .subVectors(this._primarySnapshot[Math.min(pSegs, sAnchorIdx + 3)], sRoot)
        .normalize()
        .multiplyScalar(Math.cos(sAngle))
        .addScaledVector(viewRight, sSign * Math.sin(sAngle) * randRange(0.82, 1.25))
        .addScaledVector(_tmpDownAxis, 0.32)
        .addScaledVector(this._fwd, randRange(-0.24, 0.24))
        .normalize();

      const sLen = pLen * (1.0 - sFrac * 0.34) * randRange(0.36, 0.62);
      const sSegTarget = Math.min(Math.floor(randRange(10, 16)), segLimit - slot.segCursor);
      const sVerts = generateDielectricWalk(
        sRoot,
        _tmpBranchDir,
        sLen,
        sSegTarget,
        {
          crinkleMinDeg: 26,
          crinkleMaxDeg: 65,
          doglegProb: 0.08,
          driftPull: 0.24,
          viewRight,
          viewUp,
          viewFwd: this._fwd,
          gravityAxis: _tmpDownAxis,
          gravityPull: 0.34,
        },
        this._secondarySnapshot
      );

      const sSegs = sVerts - 1;
      const sStartW = pStartW * randRange(0.48, 0.66) * (1.0 - sFrac * 0.28);
      const sStartH = clamp(startHeightGrad + (pEndH - startHeightGrad) * sFrac, 0.05, 0.85);
      const sEndH = clamp(sStartH - randRange(0.24, 0.44), 0.02, sStartH);

      for (let s = 0; s < sSegs; s++) {
        if (slot.segCursor >= segLimit) break;
        const st = s / sSegs;
        const w = sStartW * (1.0 - st * 0.76) * _walkWidthMod[s];
        slot.segCursor = this._appendRibbonSegment(
          slot.buffers,
          slot.segCursor,
          this._secondarySnapshot[s],
          this._secondarySnapshot[s + 1],
          w,
          0.72,
          clamp(sStartH + (sEndH - sStartH) * st, 0.0, 1.0),
          st
        );
      }

      // Tier 3: Ultra-Fine Gossamer Violet Hairline Spider Capillaries (0.8–1.5px!)
      if (slot.segCursor + 6 < segLimit && Math.random() < 0.84) {
        const tFrac = randRange(0.22, 0.68);
        const tRoot = this._secondarySnapshot[Math.floor(tFrac * sSegs)];
        const tSign = Math.random() < 0.5 ? 1.0 : -1.0;

        _tmpBranchDir
          .subVectors(this._secondarySnapshot[sSegs], this._secondarySnapshot[0])
          .normalize()
          .addScaledVector(viewRight, tSign * randRange(0.50, 1.25))
          .addScaledVector(_tmpDownAxis, randRange(0.25, 0.65))
          .normalize();

        const tLen = sLen * randRange(0.36, 0.64);
        const tSegTarget = Math.min(Math.floor(randRange(5, 9)), segLimit - slot.segCursor);
        const tVerts = generateDielectricWalk(
          tRoot,
          _tmpBranchDir,
          tLen,
          tSegTarget,
          {
            crinkleMinDeg: 30,
            crinkleMaxDeg: 68,
            doglegProb: 0.06,
            driftPull: 0.22,
            viewRight,
            viewUp,
            viewFwd: this._fwd,
            gravityAxis: _tmpDownAxis,
            gravityPull: 0.28,
          },
          _chainPool
        );

        const tSegs = tVerts - 1;
        const tStartW = sStartW * randRange(0.50, 0.68);
        const tStartH = clamp(sStartH + (sEndH - sStartH) * tFrac, 0.02, 0.50);
        for (let s = 0; s < tSegs; s++) {
          if (slot.segCursor >= segLimit) break;
          const st = s / tSegs;
          const w = tStartW * (1.0 - st * 0.82) * _walkWidthMod[s];
          slot.segCursor = this._appendRibbonSegment(
            slot.buffers,
            slot.segCursor,
            _chainPool[s],
            _chainPool[s + 1],
            w,
            0.94,
            clamp(tStartH * (1.0 - st * 0.85), 0.0, 1.0),
            st
          );
        }
      }
    }
  }

  _buildRedSpriteGeometry(slot, crownCenter, viewRight, viewUp) {
    slot.segCursor = 0;
    const spriteHeight = randRange(220.0, 330.0);
    const crownSpread = randRange(82.0, 142.0);
    _tmpDownAxis.copy(viewUp).negate();

    // Pass A: 5–7 Delicate Ascending Ruby Crown Wisps rising into the horizontal mesospheric halo
    const crownWisps = Math.floor(randRange(5, 8));
    for (let wIdx = 0; wIdx < crownWisps; wIdx++) {
      const uFrac = (wIdx / Math.max(crownWisps - 1, 1)) * 2.0 - 1.0;
      const lat = uFrac * crownSpread * 0.56 + randGauss() * 9.0;
      _tmpRoot
        .copy(crownCenter)
        .addScaledVector(viewRight, lat)
        .addScaledVector(this._fwd, randGauss() * 14.0)
        .addScaledVector(viewUp, randRange(-4.0, 14.0));

      _tmpBranchDir
        .copy(viewUp)
        .addScaledVector(viewRight, uFrac * randRange(0.18, 0.42) + randGauss() * 0.14)
        .addScaledVector(this._fwd, randGauss() * 0.16)
        .normalize();

      const wLen = randRange(36.0, 80.0);
      const verts = generateDielectricWalk(
        _tmpRoot,
        _tmpBranchDir,
        wLen,
        Math.floor(randRange(10, 15)),
        {
          crinkleMinDeg: 18,
          crinkleMaxDeg: 48,
          doglegProb: 0.04,
          driftPull: 0.38,
          viewRight,
          viewUp,
          viewFwd: this._fwd,
        },
        _chainPool
      );
      const segs = verts - 1;
      const baseW = randRange(0.75, 1.35);
      for (let s = 0; s < segs; s++) {
        if (slot.segCursor >= MAX_SEGMENTS_PER_TLE) break;
        const st = s / segs;
        slot.segCursor = this._appendRibbonSegment(
          slot.buffers,
          slot.segCursor,
          _chainPool[s],
          _chainPool[s + 1],
          baseW * (1.0 - st * 0.78) * _walkWidthMod[s],
          0.48,
          clamp(0.86 + st * 0.14, 0.0, 1.0),
          st
        );
      }
    }

    // Pass B: 4–6 Crisp Vertical Ruby-Crimson Carrot Core Streamers + Anchored 3-Tier Dendritic Capillaries!
    const wingReserve = 192;
    const coreBudgetEnd = MAX_SEGMENTS_PER_TLE - wingReserve;
    const coreCols = Math.floor(randRange(4, 7));

    for (let c = 0; c < coreCols; c++) {
      const remainingCores = coreCols - c;
      const coreSegLimit = Math.min(
        coreBudgetEnd,
        slot.segCursor + Math.floor((coreBudgetEnd - slot.segCursor) / Math.max(remainingCores, 1))
      );
      if (slot.segCursor + 36 >= coreSegLimit) break;

      const uFrac = (c / Math.max(coreCols - 1, 1)) * 2.0 - 1.0;
      const radialEnv = Math.sqrt(Math.max(0.36, 1.0 - uFrac * uFrac * 0.52));
      const lat = uFrac * crownSpread * 0.56 + randGauss() * 10.0;
      const depthOff = randGauss() * 16.0;

      _tmpRoot
        .copy(crownCenter)
        .addScaledVector(viewRight, lat)
        .addScaledVector(this._fwd, depthOff)
        .addScaledVector(viewUp, randRange(-8.0, 16.0));

      _tmpBranchDir
        .copy(_tmpDownAxis)
        .addScaledVector(viewRight, uFrac * randRange(0.06, 0.18) + randGauss() * 0.08)
        .addScaledVector(this._fwd, randGauss() * 0.10)
        .normalize();

      const coreLen = spriteHeight * radialEnv * randRange(0.56, 0.84);
      const coreSegTarget = Math.floor(randRange(38, 50));
      const coreVerts = generateDielectricWalk(
        _tmpRoot,
        _tmpBranchDir,
        coreLen,
        coreSegTarget,
        {
          crinkleMinDeg: 15,
          crinkleMaxDeg: 44,
          doglegProb: 0.05,
          driftPull: 0.42,
          viewRight,
          viewUp,
          viewFwd: this._fwd,
          gravityAxis: _tmpDownAxis,
          gravityPull: 0.30,
        },
        this._trunkSnapshot
      );

      const coreSegs = coreVerts - 1;
      // Crisp slender ruby-crimson carrot cores (1.4–2.4m — ZERO thick pink sticks!)
      const baseCoreW = randRange(1.4, 2.4);
      for (let s = 0; s < coreSegs; s++) {
        if (slot.segCursor >= coreSegLimit) break;
        const st = s / coreSegs;
        slot.segCursor = this._appendRibbonSegment(
          slot.buffers,
          slot.segCursor,
          this._trunkSnapshot[s],
          this._trunkSnapshot[s + 1],
          baseCoreW * (1.0 - st * 0.58) * _walkWidthMod[s],
          0.0,
          clamp(1.0 - st * 0.62, 0.25, 1.0),
          st
        );
      }

      // 2–3 Primary Branching Dendritic Capillaries cascading downward & outward off each carrot core
      const capCount = coreSegLimit - slot.segCursor >= 120 ? 3 : 2;
      for (let k = 0; k < capCount; k++) {
        const capSegLimit = Math.min(
          coreSegLimit,
          slot.segCursor + Math.floor((coreSegLimit - slot.segCursor) / Math.max(capCount - k, 1))
        );
        if (slot.segCursor + 16 >= capSegLimit) break;

        // Distribute branches from mid-crown down to the trailing tip of the carrot core
        const frac = k === capCount - 1
          ? randRange(0.76, 0.94)
          : clamp(0.18 + k * 0.30 + randRange(-0.06, 0.08), 0.14, 0.72);
        const anchorIdx = Math.floor(frac * coreSegs);
        const anchorPt = this._trunkSnapshot[anchorIdx];
        const sideSign = k === capCount - 1
          ? (uFrac >= 0 ? 1.0 : -1.0)
          : (((c + k) % 2 === 0 ? 1.0 : -1.0) * (Math.abs(uFrac) > 0.55 ? (uFrac > 0 ? 1.0 : -1.0) : 1.0));
        const forkAngle = randRange(18.0, 50.0) * (Math.PI / 180);

        _tmpBranchDir
          .copy(_tmpDownAxis)
          .multiplyScalar(Math.cos(forkAngle))
          .addScaledVector(viewRight, sideSign * Math.sin(forkAngle) * randRange(0.85, 1.18))
          .addScaledVector(this._fwd, randRange(-0.24, 0.24))
          .normalize();

        const pLen = spriteHeight * radialEnv * randRange(0.28, 0.52);
        const pStartW = baseCoreW * randRange(0.34, 0.50) * (1.0 - frac * 0.20);
        const startH = clamp(1.0 - frac * 0.62, 0.28, 0.94);

        this._emitSpriteCapillaryTree(
          slot,
          anchorPt,
          _tmpBranchDir,
          pLen,
          pStartW,
          startH,
          sideSign,
          capSegLimit,
          viewRight,
          viewUp
        );
      }
    }

    // Pass C: 4 Outer Crown Wing Capillary Trees (2 left, 2 right) for full majestic jellyfish canopy width!
    const wingFracs = [-0.94, -0.72, 0.72, 0.94];
    for (let wIdx = 0; wIdx < wingFracs.length; wIdx++) {
      const wingLimit = Math.min(
        MAX_SEGMENTS_PER_TLE,
        slot.segCursor + Math.floor((MAX_SEGMENTS_PER_TLE - slot.segCursor) / Math.max(wingFracs.length - wIdx, 1))
      );
      if (slot.segCursor + 16 >= wingLimit) break;

      const uFrac = wingFracs[wIdx];
      const sideSign = uFrac < 0 ? -1.0 : 1.0;
      const wingScale = Math.abs(uFrac) > 0.85 ? 0.68 : 0.84;

      _tmpRoot
        .copy(crownCenter)
        .addScaledVector(viewRight, uFrac * crownSpread * 0.68 + randGauss() * 8.0)
        .addScaledVector(this._fwd, randGauss() * 18.0)
        .addScaledVector(viewUp, randRange(-14.0, 4.0));

      const wingAngle = randRange(16.0, 38.0) * (Math.PI / 180);
      _tmpBranchDir
        .copy(_tmpDownAxis)
        .multiplyScalar(Math.cos(wingAngle))
        .addScaledVector(viewRight, sideSign * Math.sin(wingAngle))
        .addScaledVector(this._fwd, randGauss() * 0.18)
        .normalize();

      this._emitSpriteCapillaryTree(
        slot,
        _tmpRoot,
        _tmpBranchDir,
        spriteHeight * wingScale * randRange(0.50, 0.74),
        randRange(0.72, 1.18),
        0.84,
        sideSign,
        wingLimit,
        viewRight,
        viewUp
      );
    }

    const { geo, posAttr, otherAttr, ribbonAttr, metaAttr } = slot.buffers;
    posAttr.needsUpdate = true;
    otherAttr.needsUpdate = true;
    ribbonAttr.needsUpdate = true;
    metaAttr.needsUpdate = true;
    geo.setDrawRange(0, slot.segCursor * INDICES_PER_SEG);
    // Wide, soft horizontal ruby-red diffuse mesospheric sprite halo (~3.4:1 aspect!)
    const haloW = crownSpread * randRange(2.55, 3.05);
    return { width: haloW, height: haloW / randRange(3.1, 3.7) };
  }

  _buildBlueJetGeometry(slot, baseCenter, jetAxis, viewRight) {
    slot.segCursor = 0;
    const jetHeight = randRange(360.0, 540.0);
    const flareRadius = jetHeight * randRange(0.14, 0.22);

    // 3D orthonormal cone basis around jetAxis for authentic upward-flaring conical plasma fountain
    _tmpConeFwd.crossVectors(viewRight, jetAxis);
    if (_tmpConeFwd.lengthSq() > 1e-4) {
      _tmpConeFwd.normalize();
    } else {
      _tmpConeFwd.copy(this._fwd);
    }
    _tmpConeRight.crossVectors(jetAxis, _tmpConeFwd).normalize();

    // Tier 0: Tight Bundled Upward Core Fountain (2–3 intertwined razor-crisp incandescent cyan-white core filaments!)
    const coreCount = Math.random() < 0.65 ? 3 : 2;
    for (let c = 0; c < coreCount; c++) {
      const coreSegLimit = Math.min(
        MAX_SEGMENTS_PER_TLE,
        slot.segCursor + Math.floor((MAX_SEGMENTS_PER_TLE - slot.segCursor) / Math.max(coreCount - c, 1))
      );
      if (slot.segCursor + 60 >= coreSegLimit) break;

      const coreAz = (c / coreCount) * Math.PI * 2.0 + randRange(-0.4, 0.4);
      const exitRad = c === 0 ? randRange(0.0, 1.4) : randRange(1.4, 3.4);
      _tmpRoot
        .copy(baseCenter)
        .addScaledVector(_tmpConeRight, Math.cos(coreAz) * exitRad)
        .addScaledVector(_tmpConeFwd, Math.sin(coreAz) * exitRad);

      const coreTilt = c === 0 ? randRange(0.01, 0.035) : randRange(0.035, 0.075);
      _tmpBranchDir
        .copy(jetAxis)
        .addScaledVector(_tmpConeRight, Math.cos(coreAz) * coreTilt)
        .addScaledVector(_tmpConeFwd, Math.sin(coreAz) * coreTilt)
        .normalize();

      const coreLen = jetHeight * (c === 0 ? randRange(0.94, 1.06) : randRange(0.80, 0.96));
      const coreSegTarget = Math.floor(randRange(72, 90));
      const coreVerts = generateDielectricWalk(
        _tmpRoot,
        _tmpBranchDir,
        coreLen,
        coreSegTarget,
        {
          crinkleMinDeg: 14,
          crinkleMaxDeg: 40,
          doglegProb: 0.045,
          driftPull: 0.44,
          viewRight: _tmpConeRight,
          viewUp: jetAxis,
          viewFwd: _tmpConeFwd,
          gravityAxis: jetAxis,
          gravityPull: 0.26,
        },
        this._trunkSnapshot
      );

      const coreSegs = coreVerts - 1;
      // Razor-crisp bundled incandescent cyan-white core filaments (1.6–2.6m — down from coarse 6.5–9.5m!)
      const baseCoreW = c === 0 ? randRange(1.8, 2.6) : randRange(1.4, 2.1);
      const coreTier = c === 0 ? 0.0 : 0.08;
      for (let s = 0; s < coreSegs; s++) {
        if (slot.segCursor >= coreSegLimit) break;
        const st = s / coreSegs;
        slot.segCursor = this._appendRibbonSegment(
          slot.buffers,
          slot.segCursor,
          this._trunkSnapshot[s],
          this._trunkSnapshot[s + 1],
          baseCoreW * (0.95 - st * 0.56) * _walkWidthMod[s],
          coreTier,
          st, // 0 = incandescent cyan-white exit -> 0.5 = electric cobalt -> 1.0 = UV summit
          st
        );
      }

      // Tier 1 -> Tier 2 -> Tier 3: Upward-Flaring Electric-Blue & Ultraviolet Dendritic Tendrils!
      const branchCount = coreCount === 2 ? Math.floor(randRange(6, 8)) : Math.floor(randRange(4, 6));
      for (let b = 0; b < branchCount; b++) {
        const branchSegLimit = Math.min(
          coreSegLimit,
          slot.segCursor + Math.floor((coreSegLimit - slot.segCursor) / Math.max(branchCount - b, 1))
        );
        if (slot.segCursor + 18 >= branchSegLimit) break;

        // Concentrate flaring dendritic branches in the mid-to-upper conical plasma fountain
        const frac = clamp(
          0.18 + (b / Math.max(branchCount, 1)) * 0.68 + randRange(-0.04, 0.05),
          0.14,
          0.88
        );
        const anchorIdx = Math.floor(frac * coreSegs);
        const anchorPt = this._trunkSnapshot[anchorIdx];

        const az = ((b + c * 0.37) / Math.max(branchCount, 1)) * Math.PI * 2.0 + randRange(-0.38, 0.38);
        const flareAngle = randRange(12.0, 28.0) * (Math.PI / 180) * (0.75 + frac * 0.55);
        const sinF = Math.sin(flareAngle);
        const cosF = Math.cos(flareAngle);

        _tmpBranchDir
          .copy(jetAxis)
          .multiplyScalar(cosF)
          .addScaledVector(_tmpConeRight, Math.cos(az) * sinF)
          .addScaledVector(_tmpConeFwd, Math.sin(az) * sinF)
          .normalize();

        const pLen = jetHeight * (0.18 + (1.0 - frac) * 0.26) * randRange(0.76, 1.16);
        const pSegTarget = Math.min(Math.floor(randRange(20, 30)), branchSegLimit - slot.segCursor);
        const pVerts = generateDielectricWalk(
          anchorPt,
          _tmpBranchDir,
          pLen,
          pSegTarget,
          {
            crinkleMinDeg: 22,
            crinkleMaxDeg: 58,
            doglegProb: 0.065,
            driftPull: 0.30,
            viewRight: _tmpConeRight,
            viewUp: jetAxis,
            viewFwd: _tmpConeFwd,
            gravityAxis: jetAxis,
            gravityPull: 0.22,
          },
          this._primarySnapshot
        );

        const pSegs = pVerts - 1;
        const pStartW = baseCoreW * randRange(0.28, 0.44) * (1.0 - frac * 0.22);
        const pH0 = frac;
        const pH1 = clamp(pH0 + (pLen / jetHeight) * 0.92, pH0 + 0.08, 1.0);

        for (let s = 0; s < pSegs; s++) {
          if (slot.segCursor >= branchSegLimit) break;
          const st = s / pSegs;
          slot.segCursor = this._appendRibbonSegment(
            slot.buffers,
            slot.segCursor,
            this._primarySnapshot[s],
            this._primarySnapshot[s + 1],
            pStartW * (1.0 - st * 0.72) * _walkWidthMod[s],
            0.40,
            clamp(pH0 + (pH1 - pH0) * st, 0.0, 1.0),
            st
          );
        }

        // Tier 2: 1–2 Upper Cobalt-Ultraviolet Dendritic Sub-Branches
        const secCount = branchSegLimit - slot.segCursor >= 28 ? 2 : 1;
        for (let sc = 0; sc < secCount; sc++) {
          if (slot.segCursor + 10 >= branchSegLimit) break;
          const sFrac = clamp(0.20 + sc * 0.38 + randRange(-0.07, 0.09), 0.14, 0.76);
          const sAnchorIdx = Math.floor(sFrac * pSegs);
          const sRoot = this._primarySnapshot[sAnchorIdx];
          const sAz = az + (sc % 2 === 0 ? 1.0 : -1.0) * randRange(0.45, 1.15);
          const sAngle = randRange(18.0, 44.0) * (Math.PI / 180);

          _tmpBranchDir
            .subVectors(this._primarySnapshot[Math.min(pSegs, sAnchorIdx + 3)], sRoot)
            .normalize()
            .multiplyScalar(Math.cos(sAngle))
            .addScaledVector(_tmpConeRight, Math.cos(sAz) * Math.sin(sAngle))
            .addScaledVector(_tmpConeFwd, Math.sin(sAz) * Math.sin(sAngle))
            .addScaledVector(jetAxis, 0.26)
            .normalize();

          const sLen = pLen * (1.0 - sFrac * 0.34) * randRange(0.36, 0.62);
          const sSegTarget = Math.min(Math.floor(randRange(11, 17)), branchSegLimit - slot.segCursor);
          const sVerts = generateDielectricWalk(
            sRoot,
            _tmpBranchDir,
            sLen,
            sSegTarget,
            {
              crinkleMinDeg: 26,
              crinkleMaxDeg: 64,
              doglegProb: 0.075,
              driftPull: 0.26,
              viewRight: _tmpConeRight,
              viewUp: jetAxis,
              viewFwd: _tmpConeFwd,
              gravityAxis: jetAxis,
              gravityPull: 0.16,
            },
            this._secondarySnapshot
          );

          const sSegs = sVerts - 1;
          const sStartW = pStartW * randRange(0.48, 0.66) * (1.0 - sFrac * 0.26);
          const sH0 = clamp(pH0 + (pH1 - pH0) * sFrac, 0.20, 0.96);
          const sH1 = clamp(sH0 + 0.24, sH0 + 0.04, 1.0);

          for (let s = 0; s < sSegs; s++) {
            if (slot.segCursor >= branchSegLimit) break;
            const st = s / sSegs;
            slot.segCursor = this._appendRibbonSegment(
              slot.buffers,
              slot.segCursor,
              this._secondarySnapshot[s],
              this._secondarySnapshot[s + 1],
              sStartW * (1.0 - st * 0.76) * _walkWidthMod[s],
              0.72,
              clamp(sH0 + (sH1 - sH0) * st, 0.0, 1.0),
              st
            );
          }

          // Tier 3: Hairline Ultraviolet Spider Summit Tips (0.8–1.5px!)
          if (slot.segCursor + 6 < branchSegLimit && Math.random() < 0.84) {
            const tFrac = randRange(0.24, 0.68);
            const tRoot = this._secondarySnapshot[Math.floor(tFrac * sSegs)];
            const tAz = sAz + (Math.random() < 0.5 ? 1.0 : -1.0) * randRange(0.55, 1.35);

            _tmpBranchDir
              .subVectors(this._secondarySnapshot[sSegs], this._secondarySnapshot[0])
              .normalize()
              .addScaledVector(_tmpConeRight, Math.cos(tAz) * randRange(0.50, 1.15))
              .addScaledVector(_tmpConeFwd, Math.sin(tAz) * randRange(0.50, 1.15))
              .addScaledVector(jetAxis, randRange(0.20, 0.55))
              .normalize();

            const tLen = sLen * randRange(0.36, 0.62);
            const tSegTarget = Math.min(Math.floor(randRange(5, 9)), branchSegLimit - slot.segCursor);
            const tVerts = generateDielectricWalk(
              tRoot,
              _tmpBranchDir,
              tLen,
              tSegTarget,
              {
                crinkleMinDeg: 30,
                crinkleMaxDeg: 68,
                doglegProb: 0.06,
                driftPull: 0.24,
                viewRight: _tmpConeRight,
                viewUp: jetAxis,
                viewFwd: _tmpConeFwd,
                gravityAxis: jetAxis,
                gravityPull: 0.14,
              },
              _chainPool
            );

            const tSegs = tVerts - 1;
            const tStartW = sStartW * randRange(0.50, 0.68);
            const tH0 = clamp(sH0 + (sH1 - sH0) * tFrac, 0.45, 0.98);
            for (let s = 0; s < tSegs; s++) {
              if (slot.segCursor >= branchSegLimit) break;
              const st = s / tSegs;
              slot.segCursor = this._appendRibbonSegment(
                slot.buffers,
                slot.segCursor,
                _chainPool[s],
                _chainPool[s + 1],
                tStartW * (1.0 - st * 0.80) * _walkWidthMod[s],
                0.94,
                clamp(tH0 + st * 0.14, 0.0, 1.0),
                st
              );
            }
          }
        }
      }
    }

    const { geo, posAttr, otherAttr, ribbonAttr, metaAttr } = slot.buffers;
    posAttr.needsUpdate = true;
    otherAttr.needsUpdate = true;
    ribbonAttr.needsUpdate = true;
    metaAttr.needsUpdate = true;
    geo.setDrawRange(0, slot.segCursor * INDICES_PER_SEG);
    return { width: flareRadius * 2.55, height: jetHeight * 1.14 };
  }

  _spawnTleInternal(cameraPos, forwardDir, kind, isForcedCenter = false) {
    this._computeCameraBasis(forwardDir);
    const slot = this._selectTleSlot();
    const isBlueJet = kind === 1;

    const dist = isForcedCenter ? randRange(330.0, 490.0) : randRange(380.0, 780.0);
    const latOffset = isForcedCenter
      ? randRange(-0.26, 0.26) * dist
      : randRange(-0.56, 0.56) * dist;
    // Elevate Red Sprites ~60–120m higher above the cloud horizon so they tower like NASA Juno upper-atmosphere discharges
    const vertOffset = isBlueJet
      ? randRange(-0.22, -0.04) * dist
      : randRange(0.24, 0.36) * dist + randRange(50.0, 95.0);

    this._tleOrigin
      .copy(cameraPos)
      .addScaledVector(this._fwd, dist)
      .addScaledVector(this._right, latOffset)
      .addScaledVector(this._up, vertOffset);

    this._tleAxis
      .copy(this._up)
      .addScaledVector(this._right, randRange(-0.18, 0.18))
      .normalize();

    let haloSize;
    if (!isBlueJet) {
      haloSize = this._buildRedSpriteGeometry(slot, this._tleOrigin, this._right, this._up);
      slot.pos.copy(this._tleOrigin);
      slot.cloudColor.setRGB(1.42, 0.07, 0.22);
      slot.peakCloudLight = 9.5;
      slot.material.uniforms.uColorLow.value.setRGB(0.52, 0.04, 1.24);  // deep violet-magenta spider capillaries
      slot.material.uniforms.uColorMid.value.setRGB(1.52, 0.035, 0.15); // pure saturated ruby-crimson carrot core
      slot.material.uniforms.uColorHigh.value.setRGB(1.62, 0.18, 0.26); // blazing ruby-scarlet crown
      slot.material.uniforms.uPeakPower.value = randRange(11.5, 16.5);
      slot.haloMat.uniforms.uOrigin.value.copy(this._tleOrigin).addScaledVector(this._up, 22.0);
      slot.haloMat.uniforms.uColorA.value.setRGB(1.38, 0.04, 0.16);
      slot.haloMat.uniforms.uColorB.value.setRGB(1.52, 0.18, 0.28);
    } else {
      haloSize = this._buildBlueJetGeometry(slot, this._tleOrigin, this._tleAxis, this._right);
      slot.pos.copy(this._tleOrigin).addScaledVector(this._tleAxis, haloSize.height * 0.42);
      slot.cloudColor.setRGB(0.22, 0.66, 1.58);
      slot.peakCloudLight = 11.5;
      slot.material.uniforms.uColorLow.value.setRGB(0.76, 1.38, 1.68);  // incandescent cyan-white anvil exit
      slot.material.uniforms.uColorMid.value.setRGB(0.16, 0.58, 1.62);  // electric cobalt-sapphire column
      slot.material.uniforms.uColorHigh.value.setRGB(0.44, 0.24, 1.54); // flaring ultraviolet dendritic summit
      slot.material.uniforms.uPeakPower.value = randRange(18.0, 26.0);
      slot.haloMat.uniforms.uOrigin.value.copy(this._tleOrigin).addScaledVector(this._tleAxis, haloSize.height * 0.40);
      slot.haloMat.uniforms.uColorA.value.setRGB(0.24, 0.88, 1.58);
      slot.haloMat.uniforms.uColorB.value.setRGB(0.36, 0.24, 1.50);
    }

    slot.active = true;
    slot.kind = kind;
    slot.age = 0;
    slot.lifetime = isBlueJet ? randRange(0.75, 1.18) : randRange(0.62, 1.08);

    slot.material.uniforms.uKind.value = kind;
    slot.material.uniforms.uEnvelope.value = 1.0;
    slot.mesh.visible = true;

    slot.haloMat.uniforms.uAxis.value.copy(this._tleAxis);
    slot.haloMat.uniforms.uSize.value.set(haloSize.width, haloSize.height);
    slot.haloMat.uniforms.uKind.value = kind;
    slot.haloMat.uniforms.uIntensity.value = isBlueJet ? 1.05 : 0.85;
    slot.haloMesh.visible = true;

    this._toBolt.subVectors(slot.pos, cameraPos);
    const actualDist = this._toBolt.length();
    const pan = actualDist > 0.01 ? clamp(this._toBolt.dot(this._right) / actualDist, -1.0, 1.0) : 0.0;
    const intensity = clamp(0.45 + Math.exp(-actualDist / 720.0) * 0.42, 0.25, 0.9);
    return { distance: actualDist, pan, intensity };
  }

  _evalTleEnvelope(slot) {
    const u = slot.age / Math.max(slot.lifetime, 0.01);
    if (u >= 1.0) return 0.0;
    const attack = smoothstep(0.0, 0.07, u);
    const decay = Math.pow(1.0 - smoothstep(0.18, 1.0, u), 1.45);
    // Shimmering high-altitude mesospheric discharge flutter
    const flutter = 0.78 + 0.22 * Math.sin(slot.age * 38.0 + slot.kind * 2.1);
    return clamp(attack * decay * flutter, 0.0, 1.0);
  }

  // Public V2/V8 API: Trigger an iconic biome-tailored atmospheric spectacle!
  triggerAtmosphericEvent(cameraPos, forwardDir, biome) {
    const cam = cameraPos || this._zeroVel;
    const fwd = forwardDir || this._defaultFwd;
    const spriteStorm = biome?.spriteStorm ?? 0;
    const diamondRain = biome?.diamondRain ?? 0;
    const auroraStrength = biome?.auroraStrength ?? 0;
    const stormChance = biome?.stormChance ?? 0.35;
    const bid = this._getBiomeId(biome);

    // In Cosmos Twilight Canyon (10), high Stratosphere/Exosphere (> 280m), or ~28% chance on sunlit decks:
    // launch a breathtaking hypersonic stratospheric grazing bolide!
    if (bid === 10 || cam.y > 280.0 || (spriteStorm < 0.35 && diamondRain < 0.35 && auroraStrength < 0.35 && stormChance < 0.65 && Math.random() < 0.38)) {
      const bolideEvt = this.triggerBolide(cam, fwd, biome);
      return { type: 'bolide', ...bolideEvt };
    }

    if (spriteStorm >= 0.35) {
      // Crimson Plasma Squall & Sprite Storms: Red Sprite + Blue Jet + thunderbolt!
      const spriteEvt = this._spawnTleInternal(cam, fwd, 0, true);
      this._spawnTleInternal(cam, fwd, 1, false);
      this._spawnBoltInternal(cam, fwd, biome, false);
      return { type: 'sprite', ...spriteEvt };
    }

    if (diamondRain >= 0.35) {
      // Crystal Diamond Rain & Turquoise Stratosphere: Prismatic Diamond Cascade Surge + electric bolt!
      this._diamondBurst = 1.15;
      const boltEvt = this._spawnBoltInternal(cam, fwd, biome, true);
      this._spawnTleInternal(cam, fwd, 1, false);
      return { type: 'diamond', ...boltEvt };
    }

    if (auroraStrength >= 0.35) {
      // Sulfur Aurora Belt: 6-second Aurora Surge + upward cobalt Blue Jet!
      this._auroraPulse = 1.0;
      const jetEvt = this._spawnTleInternal(cam, fwd, 1, true);
      return { type: 'aurora', ...jetEvt };
    }

    if (stormChance >= 0.65) {
      // Obsidian Supercell / Great Red Cyclone: Twin Superbolt + Blue Jet!
      const boltEvt = this._spawnBoltInternal(cam, fwd, biome, true);
      this._spawnTleInternal(cam, fwd, 1, true);
      return { type: 'superbolt', ...boltEvt };
    }

    // All other sunlit/abyssal biomes: Majestic Red Sprite + companion bolt + brief diamond glint!
    const spriteEvt = this._spawnTleInternal(cam, fwd, 0, true);
    this._diamondBurst = Math.max(this._diamondBurst, 0.45);
    this._auroraPulse = Math.max(this._auroraPulse, 0.55);
    this._spawnBoltInternal(cam, fwd, biome, false);
    return { type: 'sprite', ...spriteEvt };
  }

  // -------------------------------------------------------------------------
  // Subsystem 9: Stratospheric Grazing Meteor Fireball (Bolide Head + Curled Ablation Wake)
  // -------------------------------------------------------------------------

  _initBolide() {
    const headGeo = new THREE.PlaneGeometry(1, 1);
    const headMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: BOLIDE_HEAD_VERT,
      fragmentShader: BOLIDE_HEAD_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      premultipliedAlpha: true,
      uniforms: {
        uHeadPos: { value: new THREE.Vector3() },
        uHeadDir: { value: new THREE.Vector3(1, -0.25, 0).normalize() },
        uHeadSize: { value: new THREE.Vector2(62, 22) },
        uTime: { value: 0 },
        uHeadEnv: { value: 0 },
        uFlare: { value: 0 },
        uSeed: { value: 0.37 },
      },
    });

    const headMesh = new THREE.Mesh(headGeo, headMat);
    headMesh.frustumCulled = false;
    headMesh.visible = false;
    headMesh.renderOrder = 22;
    this.scene.add(headMesh);

    const wakeBuffers = createDynamicRibbonGeometry(BOLIDE_WAKE_SEGS);
    const wakeMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: BOLIDE_WAKE_VERT,
      fragmentShader: BOLIDE_WAKE_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      premultipliedAlpha: true,
      uniforms: {
        uTime: { value: 0 },
        uBolideAge: { value: 0 },
        uFlightDuration: { value: 2.8 },
        uWakeDuration: { value: 6.2 },
        uWindDrift: { value: new THREE.Vector3(18, 1.5, 6) },
        uSeed: { value: 0.37 },
      },
    });

    const wakeMesh = new THREE.Mesh(wakeBuffers.geo, wakeMat);
    wakeMesh.frustumCulled = false;
    wakeMesh.visible = false;
    wakeMesh.renderOrder = 21;
    this.scene.add(wakeMesh);

    this._bolide = {
      active: false,
      age: 0,
      flightDuration: 2.8,
      wakeDuration: 6.2,
      startPos: new THREE.Vector3(),
      endPos: new THREE.Vector3(),
      arcLift: 32.0,
      flare1U: 0.48,
      flare2U: 0.78,
      seed: 0.37,
      headPos: new THREE.Vector3(),
      cloudColor: new THREE.Color(0x9ef6e4),
      headMat,
      headMesh,
      wakeBuffers,
      wakeMat,
      wakeMesh,
    };
  }

  _evalBolidePoint(u, outPt) {
    const b = this._bolide;
    const uc = clamp(u, 0.0, 1.0);
    // Subtle atmospheric drag deceleration along the hypersonic grazing trajectory
    const s = uc * (1.08 - 0.08 * uc);
    outPt.lerpVectors(b.startPos, b.endPos, s);
    // Gentle planetary-limb grazing arc
    outPt.y += 4.0 * s * (1.0 - s) * b.arcLift;
    return outPt;
  }

  _evalBolideFlare(u) {
    const b = this._bolide;
    const d1 = (u - b.flare1U) / 0.055;
    const d2 = (u - b.flare2U) / 0.048;
    return clamp(Math.exp(-(d1 * d1)) * 0.72 + Math.exp(-(d2 * d2)) * 1.15, 0.0, 1.25);
  }

  _spawnBolideInternal(cameraPos, forwardDir) {
    this._computeCameraBasis(forwardDir);
    const b = this._bolide;

    // Frame gracefully across the upper sky / high canyon horizon (~440–690m forward, +105–230m up)
    const dist = randRange(440.0, 690.0);
    const elev = randRange(105.0, 225.0);
    const sweepSign = Math.random() < 0.5 ? 1.0 : -1.0;
    const totalLen = randRange(960.0, 1380.0);
    const descentDrop = totalLen * randRange(0.20, 0.36);
    const depthSkew = randRange(-0.22, 0.22) * totalLen;

    b.startPos
      .copy(cameraPos)
      .addScaledVector(this._fwd, dist - depthSkew * 0.5)
      .addScaledVector(this._right, -sweepSign * totalLen * 0.48)
      .addScaledVector(this._up, elev + descentDrop * 0.52);

    b.endPos
      .copy(cameraPos)
      .addScaledVector(this._fwd, dist + depthSkew * 0.5)
      .addScaledVector(this._right, sweepSign * totalLen * 0.52)
      .addScaledVector(this._up, elev - descentDrop * 0.48);

    b.active = true;
    b.age = 0.0;
    b.flightDuration = randRange(2.55, 3.05);
    b.wakeDuration = randRange(5.8, 6.6);
    b.arcLift = randRange(22.0, 44.0);
    b.flare1U = randRange(0.40, 0.56);
    b.flare2U = randRange(0.72, 0.86);
    b.seed = Math.random();

    // Pre-populate the 96-segment tapered dynamic ablation wake ribbon along the exact grazing arc (zero per-frame rebuild!)
    let segCursor = 0;
    const baseW = randRange(1.5, 2.35);
    this._evalBolidePoint(0.0, this._bolidePrevPt);
    for (let i = 0; i < BOLIDE_WAKE_SEGS; i++) {
      const u0 = i / BOLIDE_WAKE_SEGS;
      const u1 = (i + 1) / BOLIDE_WAKE_SEGS;
      this._evalBolidePoint(u1, this._bolideCurPt);
      const flare = this._evalBolideFlare((u0 + u1) * 0.5);
      const profileW = baseW * (0.58 + 0.55 * Math.sin(u0 * Math.PI)) * (1.0 + flare * 0.45);
      const birthAge = u0 * b.flightDuration;

      segCursor = this._appendRibbonSegment(
        b.wakeBuffers,
        segCursor,
        this._bolidePrevPt,
        this._bolideCurPt,
        profileW,
        birthAge, // aRibbon.w = exact passage timestamp for GPU jet-stream curl cooling!
        u0,       // aMeta.x = pathFrac (0..1)
        flare     // aMeta.y = local fragmentation flare swell
      );
      this._bolidePrevPt.copy(this._bolideCurPt);
    }

    const { geo, posAttr, otherAttr, ribbonAttr, metaAttr } = b.wakeBuffers;
    posAttr.needsUpdate = true;
    otherAttr.needsUpdate = true;
    ribbonAttr.needsUpdate = true;
    metaAttr.needsUpdate = true;
    geo.setDrawRange(0, segCursor * INDICES_PER_SEG);

    b.headPos.copy(b.startPos);
    b.headMat.uniforms.uHeadPos.value.copy(b.startPos);
    b.headMat.uniforms.uHeadEnv.value = 0.25;
    b.headMat.uniforms.uFlare.value = 0.0;
    b.headMat.uniforms.uSeed.value = b.seed;
    b.headMesh.visible = true;

    b.wakeMat.uniforms.uBolideAge.value = 0.0;
    b.wakeMat.uniforms.uFlightDuration.value = b.flightDuration;
    b.wakeMat.uniforms.uWakeDuration.value = b.wakeDuration;
    b.wakeMat.uniforms.uWindDrift.value.copy(this._windVel);
    b.wakeMat.uniforms.uSeed.value = b.seed;
    b.wakeMesh.visible = true;

    // Report mid-sky acoustic epicenter for distance-delayed sonic boom audio
    this._evalBolidePoint(0.55, this._bolideEventOut.pos);
    this._toBolt.subVectors(this._bolideEventOut.pos, cameraPos);
    const actualDist = this._toBolt.length();
    const pan = actualDist > 0.01 ? clamp(this._toBolt.dot(this._right) / actualDist, -1.0, 1.0) : 0.0;
    const intensity = clamp(0.65 + Math.exp(-actualDist / 900.0) * 0.35, 0.45, 1.0);
    this._bolideEventOut.distance = actualDist;
    this._bolideEventOut.pan = pan;
    this._bolideEventOut.intensity = intensity;
    return this._bolideEventOut;
  }

  triggerBolide(cameraPos, forwardDir, biome) {
    const cam = cameraPos || this._zeroVel;
    const fwd = forwardDir || this._defaultFwd;
    return this._spawnBolideInternal(cam, fwd, biome);
  }

  _updateBolide(dt, elapsed) {
    const b = this._bolide;
    if (!b || !b.active) return 0.0;

    b.age += dt;
    const totalLife = b.flightDuration + b.wakeDuration;
    if (b.age >= totalLife) {
      b.active = false;
      b.headMesh.visible = false;
      b.wakeMesh.visible = false;
      return 0.0;
    }

    b.wakeMat.uniforms.uTime.value = elapsed;
    b.wakeMat.uniforms.uBolideAge.value = b.age;
    b.wakeMat.uniforms.uWindDrift.value.copy(this._windVel);

    if (b.age <= b.flightDuration) {
      const u = clamp(b.age / Math.max(b.flightDuration, 0.05), 0.0, 1.0);
      this._evalBolidePoint(u, b.headPos);
      this._evalBolidePoint(Math.max(0.0, u - 0.008), this._bolidePrevPt);
      this._evalBolidePoint(Math.min(1.0, u + 0.008), this._bolideNextPt);
      this._bolideVelDir.subVectors(this._bolideNextPt, this._bolidePrevPt);
      if (this._bolideVelDir.lengthSq() > 1e-6) this._bolideVelDir.normalize();

      const flare = this._evalBolideFlare(u);
      const headEnv = smoothstep(0.0, 0.07, u) * (1.0 - smoothstep(0.86, 1.0, u));
      const sizeBoost = 1.0 + flare * 0.58;

      const hu = b.headMat.uniforms;
      hu.uTime.value = elapsed;
      hu.uHeadPos.value.copy(b.headPos);
      hu.uHeadDir.value.copy(this._bolideVelDir);
      hu.uHeadSize.value.set(66.0 * sizeBoost, 22.0 * sizeBoost);
      hu.uHeadEnv.value = headEnv;
      hu.uFlare.value = flare;
      b.headMesh.visible = headEnv > 0.004;
      return headEnv * (1.0 + flare * 0.75);
    } else {
      b.headMesh.visible = false;
      return 0.0;
    }
  }

  // -------------------------------------------------------------------------
  // Subsystem 3: Expanding 3D Bioluminescent Sonar Shell & Filament Rings
  // -------------------------------------------------------------------------

  _initSonarVisuals() {
    const sphereGeo = new THREE.SphereGeometry(1, 56, 40);
    this._sonarShellMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: SONAR_SHELL_VERT,
      fragmentShader: SONAR_SHELL_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      premultipliedAlpha: true,
      uniforms: {
        uTime: { value: 0 },
        uRadius: { value: 1 },
        uStrength: { value: 0 },
        uProgress: { value: 0 },
        uForwardDir: { value: new THREE.Vector3(0, 0, -1) },
      },
    });

    this._sonarShellMesh = new THREE.Mesh(sphereGeo, this._sonarShellMat);
    this._sonarShellMesh.frustumCulled = false;
    this._sonarShellMesh.visible = false;
    this._sonarShellMesh.renderOrder = 17;
    this.scene.add(this._sonarShellMesh);

    const ringGeo = createSonarRingGeometry(96);
    this._sonarRings = [];
    const ringConfigs = [
      { angleStart: 0.16, angleEnd: 0.36, opacityScale: 0.46, thicknessScale: 0.022 },
      { angleStart: 0.25, angleEnd: 0.50, opacityScale: 0.34, thicknessScale: 0.017 },
      { angleStart: 0.34, angleEnd: 0.64, opacityScale: 0.22, thicknessScale: 0.014 },
    ];

    for (let i = 0; i < ringConfigs.length; i++) {
      const cfg = ringConfigs[i];
      const mat = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: SONAR_RING_VERT,
        fragmentShader: SONAR_RING_FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        premultipliedAlpha: true,
        uniforms: {
          uTime: { value: 0 },
          uRingRadius: { value: 1 },
          uRingThickness: { value: 2 },
          uStrength: { value: 0 },
          uOpacityScale: { value: cfg.opacityScale },
        },
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 18;
      this.scene.add(mesh);
      this._sonarRings.push({ mesh, mat, ...cfg });
    }
  }

  triggerSonar(originPos, forwardDir) {
    if (originPos) {
      this.sonar.origin.copy(originPos);
    } else {
      this.sonar.origin.set(0, 0, 0);
    }

    if (forwardDir && forwardDir.lengthSq() > 1e-6) {
      this._sonarForward.copy(forwardDir).normalize();
    } else {
      this._sonarForward.set(0, 0, -1);
    }

    this._sonarAge = 0.0;
    this.sonar.radius = 2.0;
    this.sonar.strength = 0.15;
    this.sonar.active = true;

    this._sonarShellMat.uniforms.uForwardDir.value.copy(this._sonarForward);
    this._sonarShellMesh.position.copy(this.sonar.origin);
    this._sonarShellMesh.visible = true;

    this._ringQuat.setFromUnitVectors(this._zAxis, this._sonarForward);
    for (let i = 0; i < this._sonarRings.length; i++) {
      const ring = this._sonarRings[i];
      ring.mesh.quaternion.copy(this._ringQuat);
      ring.mesh.visible = true;
    }
  }

  _updateSonar(dt, elapsed) {
    if (!this.sonar.active) return;

    this._sonarAge += dt;
    if (this._sonarAge >= SONAR_DURATION) {
      this.sonar.active = false;
      this.sonar.radius = 0;
      this.sonar.strength = 0;
      this._sonarShellMesh.visible = false;
      for (let i = 0; i < this._sonarRings.length; i++) {
        this._sonarRings[i].mesh.visible = false;
      }
      return;
    }

    const u = this._sonarAge / SONAR_DURATION;
    const radius = SONAR_MAX_RADIUS * (0.28 * u + 0.72 * (1.0 - Math.pow(1.0 - u, 1.38)));
    const attack = smoothstep(0.0, 0.065, u);
    const decay = Math.pow(1.0 - smoothstep(0.16, 1.0, u), 1.35);
    const strength = attack * decay * 1.25;

    this.sonar.radius = radius;
    this.sonar.strength = strength;

    this._sonarShellMesh.position.copy(this.sonar.origin);
    this._sonarShellMesh.scale.setScalar(Math.max(radius, 1.0));
    this._sonarShellMat.uniforms.uTime.value = elapsed;
    this._sonarShellMat.uniforms.uRadius.value = radius;
    this._sonarShellMat.uniforms.uStrength.value = strength;
    this._sonarShellMat.uniforms.uProgress.value = u;

    const angEase = smoothstep(0.0, 0.85, u);
    for (let i = 0; i < this._sonarRings.length; i++) {
      const ring = this._sonarRings[i];
      const angle = ring.angleStart + (ring.angleEnd - ring.angleStart) * angEase;
      const capFrac = Math.cos(angle);
      const ringRadius = radius * Math.sin(angle);
      const thickness = clamp(radius * ring.thicknessScale, 1.4, 24.0);

      ring.mesh.position
        .copy(this.sonar.origin)
        .addScaledVector(this._sonarForward, radius * capFrac);
      ring.mat.uniforms.uTime.value = elapsed + i * 1.4;
      ring.mat.uniforms.uRingRadius.value = ringRadius;
      ring.mat.uniforms.uRingThickness.value = thickness;
      ring.mat.uniforms.uStrength.value = strength;
    }
  }

  // -------------------------------------------------------------------------
  // Subsystem 4: Glowing Bioluminescent Spores / "Sinkers" (2,800 particles)
  // -------------------------------------------------------------------------

  _initBioSpores() {
    const geo = createQuadBaseGeometry();
    const basePos = new Float32Array(SPORE_COUNT * 3);
    const props = new Float32Array(SPORE_COUNT * 4);

    for (let i = 0; i < SPORE_COUNT; i++) {
      const i3 = i * 3;
      basePos[i3 + 0] = Math.random() * SPORE_BOX_SIZE;
      basePos[i3 + 1] = Math.random() * SPORE_BOX_SIZE;
      basePos[i3 + 2] = Math.random() * SPORE_BOX_SIZE;

      const i4 = i * 4;
      const sizeRoll = Math.random();
      const size = sizeRoll > 0.90 ? randRange(0.75, 1.35) : randRange(0.24, 0.65);
      props[i4 + 0] = size;
      props[i4 + 1] = Math.random();
      props[i4 + 2] = Math.random();
      props[i4 + 3] = randRange(0.35, 1.45);
    }

    geo.setAttribute('aBasePos', new THREE.InstancedBufferAttribute(basePos, 3));
    geo.setAttribute('aProps', new THREE.InstancedBufferAttribute(props, 4));
    geo.instanceCount = SPORE_COUNT;

    this._sporeMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: SPORE_VERT,
      fragmentShader: SPORE_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      premultipliedAlpha: true,
      uniforms: {
        uTime: { value: 0 },
        uCameraPos: { value: new THREE.Vector3() },
        uCamMod: { value: new THREE.Vector3() },
        uWindMod: { value: new THREE.Vector3() },
        uBoxSize: { value: SPORE_BOX_SIZE },
        uBiolumBoost: { value: 1.0 },
        uLightningFlash: { value: 0 },
        uLightningColor: { value: new THREE.Color(0x9be2ff) },
        uAccentColor: { value: new THREE.Color(0x66d8ff) },
        uAccentMix: { value: 0.0 },
        uParticleProfile: { value: new THREE.Vector4() },
        uSonarOrigin: { value: new THREE.Vector3() },
        uSonarRadius: { value: 0 },
        uSonarStrength: { value: 0 },
      },
    });

    this._sporeMesh = new THREE.Mesh(geo, this._sporeMat);
    this._sporeMesh.frustumCulled = false;
    this._sporeMesh.renderOrder = 14;
    this.scene.add(this._sporeMesh);
  }

  // -------------------------------------------------------------------------
  // Subsystem 10: Rising Helical Bioluminescent Spore Thermals (480 particles, 4 helices)
  // -------------------------------------------------------------------------

  _initHelixSpores() {
    const geo = createQuadBaseGeometry();
    const helixInfo = new Float32Array(HELIX_SPORE_COUNT * 4);
    const props = new Float32Array(HELIX_SPORE_COUNT * 4);

    // 6 widely spaced 45m-wide rising canyon helix anchors staggered cleanly across [0, 512)^2
    const centers = [
      [58.0, 76.0],
      [236.0, 118.0],
      [418.0, 84.0],
      [116.0, 318.0],
      [298.0, 356.0],
      [448.0, 396.0],
    ];
    const perHelix = Math.floor(HELIX_SPORE_COUNT / HELIX_COUNT);

    for (let i = 0; i < HELIX_SPORE_COUNT; i++) {
      const hIdx = Math.min(HELIX_COUNT - 1, Math.floor(i / perHelix));
      const localIdx = i - hIdx * perHelix;
      const cx = centers[hIdx][0];
      const cz = centers[hIdx][1];

      // Intertwined double-helix strands with gentle organic radial scatter (~45m diameter!)
      const strandAngle = (localIdx % 2 === 0 ? 0.0 : Math.PI) + randRange(-0.28, 0.28);
      const yPhase = (localIdx / perHelix) + randRange(-0.008, 0.008);

      const i4 = i * 4;
      helixInfo[i4 + 0] = cx;
      helixInfo[i4 + 1] = cz;
      helixInfo[i4 + 2] = strandAngle;
      helixInfo[i4 + 3] = posMod(yPhase, 1.0);

      const isLarger = Math.random() > 0.86;
      props[i4 + 0] = isLarger ? randRange(0.68, 1.05) : randRange(0.32, 0.64); // restrained spore size
      props[i4 + 1] = randRange(16.5, 24.5);                                    // radius (~33–49m wide helices)
      props[i4 + 2] = Math.random();                                            // warm gold -> soft seafoam
      // Encode spin direction (< 0.5 clockwise, >= 0.5 counter-clockwise) + pulse seed
      props[i4 + 3] = (hIdx % 2 === 0 ? 0.0 : 0.5) + Math.random() * 0.49;
    }

    geo.setAttribute('aHelixInfo', new THREE.InstancedBufferAttribute(helixInfo, 4));
    geo.setAttribute('aProps', new THREE.InstancedBufferAttribute(props, 4));
    geo.instanceCount = HELIX_SPORE_COUNT;

    this._helixMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: HELIX_SPORE_VERT,
      fragmentShader: HELIX_SPORE_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      premultipliedAlpha: true,
      uniforms: {
        uTime: { value: 0 },
        uCameraPos: { value: new THREE.Vector3() },
        uCamMod: { value: new THREE.Vector3() },
        uWindMod: { value: new THREE.Vector3() },
        uBoxSize: { value: HELIX_BOX_SIZE },
        uHelixOpacity: { value: 0.72 },
        uBiolumBoost: { value: 1.0 },
        uLightningFlash: { value: 0 },
        uLightningColor: { value: new THREE.Color(0x9be2ff) },
        uSonarOrigin: { value: new THREE.Vector3() },
        uSonarRadius: { value: 0 },
        uSonarStrength: { value: 0 },
      },
    });

    this._helixMesh = new THREE.Mesh(geo, this._helixMat);
    this._helixMesh.frustumCulled = false;
    this._helixMesh.renderOrder = 14;
    this.scene.add(this._helixMesh);
  }

  // -------------------------------------------------------------------------
  // Subsystem 5: Jovian Wind Dust, Ammonia Ice Crystals & Storm Rain (3,600)
  // -------------------------------------------------------------------------

  _initWindStreaks() {
    const geo = createQuadBaseGeometry();
    const basePos = new Float32Array(STREAK_COUNT * 3);
    const props = new Float32Array(STREAK_COUNT * 4);

    for (let i = 0; i < STREAK_COUNT; i++) {
      const i3 = i * 3;
      basePos[i3 + 0] = Math.random() * STREAK_BOX_SIZE;
      basePos[i3 + 1] = Math.random() * STREAK_BOX_SIZE;
      basePos[i3 + 2] = Math.random() * STREAK_BOX_SIZE;

      const i4 = i * 4;
      props[i4 + 0] = randRange(0.14, 0.42);
      props[i4 + 1] = Math.random();
      props[i4 + 2] = Math.random();
      props[i4 + 3] = Math.random();
    }

    geo.setAttribute('aBasePos', new THREE.InstancedBufferAttribute(basePos, 3));
    geo.setAttribute('aProps', new THREE.InstancedBufferAttribute(props, 4));
    geo.instanceCount = STREAK_COUNT;

    this._streakMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: STREAK_VERT,
      fragmentShader: STREAK_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      premultipliedAlpha: true,
      uniforms: {
        uTime: { value: 0 },
        uCameraPos: { value: new THREE.Vector3() },
        uCamMod: { value: new THREE.Vector3() },
        uWindModA: { value: new THREE.Vector3() },
        uWindModB: { value: new THREE.Vector3() },
        uWindVel: { value: new THREE.Vector3(18, -2, 6) },
        uCameraVel: { value: new THREE.Vector3() },
        uBoxSize: { value: STREAK_BOX_SIZE },
        uStormIntensity: { value: 0.45 },
        uRainDensity: { value: 0.0 },
        uFallSpeed: { value: 0 },
        uRainProfile: { value: new THREE.Vector3() },
        uEddyPower: { value: 0 },
        uAirVisibility: { value: 1 },
        uBoostAmount: { value: 0 },
        uGlintBoost: { value: 0.55 },
        uSunDir: { value: new THREE.Vector3(0.46, 0.56, -0.68) },
        uCloudLit: { value: new THREE.Color(0xf6dfc0) },
        uSunColor: { value: new THREE.Color(0xffe1a6) },
        uLightningColor: { value: new THREE.Color(0x9be2ff) },
        uLightningFlash: { value: 0 },
        uParticleProfile: { value: new THREE.Vector4() },
        uSonarOrigin: { value: new THREE.Vector3() },
        uSonarRadius: { value: 0 },
        uSonarStrength: { value: 0 },
      },
    });

    this._streakMesh = new THREE.Mesh(geo, this._streakMat);
    this._streakMesh.frustumCulled = false;
    this._streakMesh.renderOrder = 15;
    this.scene.add(this._streakMesh);
  }

  // -------------------------------------------------------------------------
  // Subsystem 6: Glittering Prismatic Diamond Rain Cascades (3,200 shards)
  // -------------------------------------------------------------------------

  _initDiamondRain() {
    const geo = createQuadBaseGeometry();
    const basePos = new Float32Array(DIAMOND_COUNT * 3);
    const props = new Float32Array(DIAMOND_COUNT * 4);

    for (let i = 0; i < DIAMOND_COUNT; i++) {
      const i3 = i * 3;
      basePos[i3 + 0] = Math.random() * DIAMOND_BOX_SIZE;
      basePos[i3 + 1] = Math.random() * DIAMOND_BOX_SIZE;
      basePos[i3 + 2] = Math.random() * DIAMOND_BOX_SIZE;

      const i4 = i * 4;
      const bigCrystal = Math.random() > 0.86;
      props[i4 + 0] = bigCrystal ? randRange(0.55, 1.15) : randRange(0.22, 0.54);
      props[i4 + 1] = Math.random(); // tumbleSpeed
      props[i4 + 2] = Math.random(); // phase
      props[i4 + 3] = Math.random(); // spectralSeed + band select
    }

    geo.setAttribute('aBasePos', new THREE.InstancedBufferAttribute(basePos, 3));
    geo.setAttribute('aProps', new THREE.InstancedBufferAttribute(props, 4));
    geo.instanceCount = DIAMOND_COUNT;

    this._diamondMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: DIAMOND_VERT,
      fragmentShader: DIAMOND_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      premultipliedAlpha: true,
      uniforms: {
        uTime: { value: 0 },
        uCameraPos: { value: new THREE.Vector3() },
        uCamMod: { value: new THREE.Vector3() },
        uFallModA: { value: new THREE.Vector3() },
        uFallModB: { value: new THREE.Vector3() },
        uBoxSize: { value: DIAMOND_BOX_SIZE },
        uDiamondAmount: { value: 0.0 },
        uSunColor: { value: new THREE.Color(0xffe1a6) },
        uAccentColor: { value: new THREE.Color(0x98b4ff) },
        uLightningColor: { value: new THREE.Color(0x9be2ff) },
        uLightningFlash: { value: 0 },
        uSonarOrigin: { value: new THREE.Vector3() },
        uSonarRadius: { value: 0 },
        uSonarStrength: { value: 0 },
      },
    });

    this._diamondMesh = new THREE.Mesh(geo, this._diamondMat);
    this._diamondMesh.frustumCulled = false;
    this._diamondMesh.visible = false;
    this._diamondMesh.renderOrder = 16;
    this.scene.add(this._diamondMesh);
  }

  // -------------------------------------------------------------------------
  // Subsystem 7: Diagonal Volumetric Ammonia Rain / Virga Curtains (48 sheets)
  // -------------------------------------------------------------------------

  _initVirgaCurtains() {
    const geo = createQuadBaseGeometry();
    const basePos = new Float32Array(VIRGA_COUNT * 3);
    const props = new Float32Array(VIRGA_COUNT * 4);

    for (let i = 0; i < VIRGA_COUNT; i++) {
      const i3 = i * 3;
      basePos[i3 + 0] = Math.random() * VIRGA_BOX_SIZE;
      basePos[i3 + 1] = Math.random() * VIRGA_BOX_SIZE;
      basePos[i3 + 2] = Math.random() * VIRGA_BOX_SIZE;

      const i4 = i * 4;
      props[i4 + 0] = randRange(48.0, 102.0);  // curtain width
      props[i4 + 1] = randRange(95.0, 185.0);  // curtain height
      props[i4 + 2] = Math.random();           // phase
      props[i4 + 3] = randRange(0.62, 1.15);   // density variation
    }

    geo.setAttribute('aBasePos', new THREE.InstancedBufferAttribute(basePos, 3));
    geo.setAttribute('aProps', new THREE.InstancedBufferAttribute(props, 4));
    geo.instanceCount = VIRGA_COUNT;

    this._virgaMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VIRGA_VERT,
      fragmentShader: VIRGA_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uCameraPos: { value: new THREE.Vector3() },
        uCamMod: { value: new THREE.Vector3() },
        uWindMod: { value: new THREE.Vector3() },
        uWindVel: { value: new THREE.Vector3(20, -4, 8) },
        uBoxSize: { value: VIRGA_BOX_SIZE },
        uRainAmount: { value: 0.0 },
        uRainProfile: { value: new THREE.Vector3() },
        uCloudLit: { value: new THREE.Color(0xf6dfc0) },
        uCloudShadow: { value: new THREE.Color(0x2b1b15) },
        uFogColor: { value: new THREE.Color(0x8a6d52) },
        uLightningColor: { value: new THREE.Color(0x9be2ff) },
        uLightningFlash: { value: 0 },
      },
    });

    this._virgaMesh = new THREE.Mesh(geo, this._virgaMat);
    this._virgaMesh.frustumCulled = false;
    this._virgaMesh.visible = false;
    this._virgaMesh.renderOrder = 12;
    this.scene.add(this._virgaMesh);
  }

  // -------------------------------------------------------------------------
  // Subsystem 8A: Close/Mid-Range Rolling Curl-Smoke Plumes (96 wisps, 28m–82m)
  // -------------------------------------------------------------------------

  _initSmokeWisps() {
    const geo = createQuadBaseGeometry();
    const basePos = new Float32Array(WISP_COUNT * 3);
    const props = new Float32Array(WISP_COUNT * 4);

    for (let i = 0; i < WISP_COUNT; i++) {
      const i3 = i * 3;
      basePos[i3 + 0] = Math.random() * WISP_BOX_SIZE;
      basePos[i3 + 1] = Math.random() * WISP_BOX_SIZE;
      basePos[i3 + 2] = Math.random() * WISP_BOX_SIZE;

      const i4 = i * 4;
      // Span fast 28m cockpit-skimming wisps up to 82m mid-field rolling smoke plumes
      const isMediumPlume = i >= 36;
      props[i4 + 0] = isMediumPlume ? randRange(52.0, 82.0) : randRange(28.0, 56.0);
      props[i4 + 1] = isMediumPlume ? randRange(26.0, 44.0) : randRange(15.0, 30.0);
      props[i4 + 2] = Math.random();
      props[i4 + 3] = Math.random();
    }

    geo.setAttribute('aBasePos', new THREE.InstancedBufferAttribute(basePos, 3));
    geo.setAttribute('aProps', new THREE.InstancedBufferAttribute(props, 4));
    geo.instanceCount = WISP_COUNT;

    this._wispMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: WISP_VERT,
      fragmentShader: WISP_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uCameraPos: { value: new THREE.Vector3() },
        uCamMod: { value: new THREE.Vector3() },
        uWindMod: { value: new THREE.Vector3() },
        uBoxSize: { value: WISP_BOX_SIZE },
        uWispOpacity: { value: 1.0 },
        uCameraCloudDensity: { value: 0.0 },
        uCosmosWeight: { value: 0.0 },
        uSunDir: { value: new THREE.Vector3(0.46, 0.56, -0.68) },
        uTurbulence: { value: 1.0 },
        uWispCurl: { value: 0.6 },
        uIridescence: { value: 0.0 },
        uAuroraStrength: { value: 0.0 },
        uLightningFlash: { value: 0 },
        uVaporAlbedo: { value: this._vaporAlbedoTex },
        uVaporNormal: { value: this._vaporNormalTex },
        uBiomeMistProfile: { value: new THREE.Vector4() },
        uCloudLit: { value: new THREE.Color(0xf6dfc0) },
        uCloudMid: { value: new THREE.Color(0x9b6b49) },
        uCloudShadow: { value: new THREE.Color(0x2b1b15) },
        uFogColor: { value: new THREE.Color(0x8a6d52) },
        uSunColor: { value: new THREE.Color(0xffe1a6) },
        uAmbientTop: { value: new THREE.Color(0x6da4d6) },
        uAmbientBottom: { value: new THREE.Color(0x52301d) },
        uAuroraColorA: { value: new THREE.Color(0x22f2a6) },
        uAccentColor: { value: new THREE.Color(0x66d8ff) },
        uLightningColor: { value: new THREE.Color(0x9be2ff) },
        uSonarOrigin: { value: new THREE.Vector3() },
        uSonarRadius: { value: 0 },
        uSonarStrength: { value: 0 },
      },
    });

    this._wispMesh = new THREE.Mesh(geo, this._wispMat);
    this._wispMesh.frustumCulled = false;
    this._wispMesh.renderOrder = 10;
    this.scene.add(this._wispMesh);
  }

  // -------------------------------------------------------------------------
  // Subsystem 8B: Colossal Drifting Canyon Fog Banks (84 plumes, 115m–280m)
  // -------------------------------------------------------------------------

  _initFogBanks() {
    const geo = createQuadBaseGeometry();
    const basePos = new Float32Array(FOGBANK_COUNT * 3);
    const props = new Float32Array(FOGBANK_COUNT * 4);

    for (let i = 0; i < FOGBANK_COUNT; i++) {
      const i3 = i * 3;
      basePos[i3 + 0] = Math.random() * FOGBANK_BOX_SIZE;
      basePos[i3 + 1] = Math.random() * FOGBANK_BOX_SIZE;
      basePos[i3 + 2] = Math.random() * FOGBANK_BOX_SIZE;

      const i4 = i * 4;
      // Huge translucent canyon fog banks (115m–280m wide) that creatures & hunters cut through
      const isColossal = i >= 30;
      props[i4 + 0] = isColossal ? randRange(185.0, 280.0) : randRange(115.0, 195.0);
      props[i4 + 1] = isColossal ? randRange(95.0, 165.0) : randRange(65.0, 115.0);
      props[i4 + 2] = Math.random();           // phase
      props[i4 + 3] = randRange(0.72, 1.18);   // density variation
    }

    geo.setAttribute('aBasePos', new THREE.InstancedBufferAttribute(basePos, 3));
    geo.setAttribute('aProps', new THREE.InstancedBufferAttribute(props, 4));
    geo.instanceCount = FOGBANK_COUNT;

    this._fogBankMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FOGBANK_VERT,
      fragmentShader: FOGBANK_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uCameraPos: { value: new THREE.Vector3() },
        uCamMod: { value: new THREE.Vector3() },
        uWindMod: { value: new THREE.Vector3() },
        uBoxSize: { value: FOGBANK_BOX_SIZE },
        uFogBankOpacity: { value: 1.0 },
        uStarClear: { value: 0.0 },
        uCameraCloudDensity: { value: 0.0 },
        uCosmosWeight: { value: 0.0 },
        uSunDir: { value: new THREE.Vector3(0.46, 0.56, -0.68) },
        uTurbulence: { value: 1.0 },
        uWispCurl: { value: 0.6 },
        uIridescence: { value: 0.0 },
        uAuroraStrength: { value: 0.0 },
        uLightningFlash: { value: 0 },
        uVaporAlbedo: { value: this._vaporAlbedoTex },
        uVaporNormal: { value: this._vaporNormalTex },
        uBiomeMistProfile: { value: new THREE.Vector4() },
        uCloudLit: { value: new THREE.Color(0xf6dfc0) },
        uCloudMid: { value: new THREE.Color(0x9b6b49) },
        uCloudShadow: { value: new THREE.Color(0x2b1b15) },
        uFogColor: { value: new THREE.Color(0x8a6d52) },
        uSunColor: { value: new THREE.Color(0xffe1a6) },
        uAmbientTop: { value: new THREE.Color(0x6da4d6) },
        uAmbientBottom: { value: new THREE.Color(0x52301d) },
        uAuroraColorA: { value: new THREE.Color(0x22f2a6) },
        uAccentColor: { value: new THREE.Color(0x66d8ff) },
        uLightningColor: { value: new THREE.Color(0x9be2ff) },
        uSonarOrigin: { value: new THREE.Vector3() },
        uSonarRadius: { value: 0 },
        uSonarStrength: { value: 0 },
      },
    });

    this._fogBankMesh = new THREE.Mesh(geo, this._fogBankMat);
    this._fogBankMesh.frustumCulled = false;
    this._fogBankMesh.renderOrder = 9;
    this.scene.add(this._fogBankMesh);
  }

  // -------------------------------------------------------------------------
  // Subsystem 8C: Distant Rising Backlit Mist Wisps (16 below-cam puffs)
  // -------------------------------------------------------------------------

  _initThermalPlumes() {
    const geo = createQuadBaseGeometry();
    const basePos = new Float32Array(THERMAL_PLUME_COUNT * 3);
    const props = new Float32Array(THERMAL_PLUME_COUNT * 4);

    for (let i = 0; i < THERMAL_PLUME_COUNT; i++) {
      const i3 = i * 3;
      basePos[i3 + 0] = Math.random() * THERMAL_BOX_SIZE;
      basePos[i3 + 1] = Math.random() * THERMAL_Y_SPAN;
      basePos[i3 + 2] = Math.random() * THERMAL_BOX_SIZE;

      const i4 = i * 4;
      // Broad billowing sunlit mist proportions (~1.3:1 width:height — zero vertical shower curtains!)
      const w = randRange(74.0, 122.0);
      props[i4 + 0] = w;
      props[i4 + 1] = w / randRange(1.22, 1.40);
      props[i4 + 2] = Math.random();            // curl phase
      props[i4 + 3] = randRange(0.72, 1.12);    // subtle density variation
    }

    geo.setAttribute('aBasePos', new THREE.InstancedBufferAttribute(basePos, 3));
    geo.setAttribute('aProps', new THREE.InstancedBufferAttribute(props, 4));
    geo.instanceCount = THERMAL_PLUME_COUNT;

    this._thermalMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: THERMAL_PLUME_VERT,
      fragmentShader: THERMAL_PLUME_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uCameraPos: { value: new THREE.Vector3() },
        uCamMod: { value: new THREE.Vector3() },
        uWindMod: { value: new THREE.Vector3() },
        uBoxSize: { value: THERMAL_BOX_SIZE },
        uThermalOpacity: { value: 1.0 },
        uCosmosWeight: { value: 0.0 },
        uSunDir: { value: new THREE.Vector3(0.46, 0.56, -0.68) },
        uTurbulence: { value: 1.0 },
        uWispCurl: { value: 0.6 },
        uAuroraStrength: { value: 0.0 },
        uLightningFlash: { value: 0 },
        uVaporAlbedo: { value: this._vaporAlbedoTex },
        uVaporNormal: { value: this._vaporNormalTex },
        uBiomeMistProfile: { value: new THREE.Vector4() },
        uCloudLit: { value: new THREE.Color(0xf6dfc0) },
        uCloudMid: { value: new THREE.Color(0x9b6b49) },
        uCloudShadow: { value: new THREE.Color(0x2b1b15) },
        uSunColor: { value: new THREE.Color(0xffe1a6) },
        uAmbientTop: { value: new THREE.Color(0x6da4d6) },
        uAmbientBottom: { value: new THREE.Color(0x52301d) },
        uAuroraColorA: { value: new THREE.Color(0x22f2a6) },
        uAccentColor: { value: new THREE.Color(0x66d8ff) },
        uLightningColor: { value: new THREE.Color(0x9be2ff) },
        uSonarOrigin: { value: new THREE.Vector3() },
        uSonarRadius: { value: 0 },
        uSonarStrength: { value: 0 },
      },
    });

    this._thermalMesh = new THREE.Mesh(geo, this._thermalMat);
    this._thermalMesh.frustumCulled = false;
    this._thermalMesh.renderOrder = 11;
    this.scene.add(this._thermalMesh);
  }

  // -------------------------------------------------------------------------
  // Main Per-Frame Update Loop
  // -------------------------------------------------------------------------

  update(
    dt,
    elapsed,
    cameraPos,
    cameraVel,
    forwardDir,
    biome,
    stormIntensity = 0.45,
    windMultiplier = 1.0,
    boostAmount = 0.0,
    fxMultiplierOrOpts = 1.0,
    turbulenceMultiplierArg = 1.0,
    cameraCloudDensityArg = 0.0,
    altitudeYArg = null,
    weather = null
  ) {
    const safeDt = clamp(dt || 0.016, 0.0001, 0.1);
    const camPos = cameraPos || this._zeroVel;
    const camVel = cameraVel || this._zeroVel;
    const fwd = forwardDir || this._defaultFwd;
    const storm = clamp(stormIntensity ?? 0.45, 0.0, 2.0);
    const windMult = clamp(windMultiplier ?? 1.0, 0.0, 4.0);
    const boost = clamp(boostAmount ?? 0.0, 0.0, 2.0);

    let fxMult = 1.0;
    let turbMult = 1.0;
    let camCloudDensity = 0.0;
    let altitudeY = typeof altitudeYArg === 'number' && Number.isFinite(altitudeYArg) ? altitudeYArg : camPos.y;
    if (typeof fxMultiplierOrOpts === 'object' && fxMultiplierOrOpts !== null) {
      fxMult = clamp(fxMultiplierOrOpts.fxMultiplier ?? 1.0, 0.0, 2.5);
      turbMult = clamp(fxMultiplierOrOpts.turbulenceMultiplier ?? 1.0, 0.2, 2.5);
      camCloudDensity = clamp(fxMultiplierOrOpts.cameraCloudDensity ?? 0.0, 0.0, 1.5);
      if (typeof fxMultiplierOrOpts.altitudeY === 'number' && Number.isFinite(fxMultiplierOrOpts.altitudeY)) {
        altitudeY = fxMultiplierOrOpts.altitudeY;
      }
    } else {
      fxMult = clamp(fxMultiplierOrOpts ?? 1.0, 0.0, 2.5);
      turbMult = clamp(turbulenceMultiplierArg ?? 1.0, 0.2, 2.5);
      camCloudDensity = clamp(cameraCloudDensityArg ?? 0.0, 0.0, 1.5);
    }

    // Read V1 + V2 + V3 biome parameters gracefully (safe fallbacks across gradual transitions)
    const stormChance = biome?.stormChance ?? 0.35;
    const biolumBoost = biome?.biolumBoost ?? 1.0;
    const vortexStrength = biome?.vortexStrength ?? 0.6;
    const hazeAmount = biome?.hazeAmount ?? 0.35;
    const fogBankDensity = biome?.fogBankDensity ?? (0.55 + hazeAmount * 1.15);
    const spriteStorm = biome?.spriteStorm ?? 0.0;
    const diamondRain = weather?.diamond ?? biome?.diamondRain ?? 0.0;
    const rainDensity = weather?.density ?? biome?.rainDensity ?? 0.0;
    const wispCurl = biome?.wispCurl ?? 0.6;
    const iridescence = biome?.iridescence ?? 0.0;
    const auroraStrength = biome?.auroraStrength ?? 0.0;

    // Smoothly extract biome-specific atmospheric mist & living particle personalities across all 11 biomes (0..10!)
    const bWeights = biome?.weights;
    const bid = this._getBiomeId(biome);
    const abyssDepthSnow = clamp((-altitudeY - 260.0) / 520.0, 0.0, 1.0);
    let cosmosWeight = 0.0;
    let glintWeight = 0.55;
    let thermalBiomeMask = 0.0;
    if (bWeights && bWeights.length >= 10) {
      const w10 = bWeights.length > 10 ? clamp(bWeights[10], 0, 1) : 0.0;
      cosmosWeight = w10;
      this._biomeMistProfile.set(
        clamp(bWeights[7], 0, 1),                             // x: Emerald Phosphine glow
        clamp(bWeights[1] * 0.72 + bWeights[8], 0, 1),        // y: Cyclone/Squall ember underlight
        clamp(bWeights[5], 0, 1),                             // z: Amber Abyssal honey fog
        clamp(bWeights[3] * 0.85 + bWeights[9], 0, 1)         // w: Turquoise/Diamond frost veil
      );
      this._particleProfile.set(
        clamp(bWeights[0] * 0.92 + bWeights[2] * 0.95 + w10 * 1.0, 0, 1),                         // x: warm sunlit dancing dust motes
        clamp(bWeights[1] * 0.92 + bWeights[8] * 1.0, 0, 1),                                      // y: glowing volcanic ash / cinders
        clamp(bWeights[3] * 0.95 + bWeights[9] * 1.0, 0, 1),                                      // z: glittering ice-crystal micro-flurry
        clamp(bWeights[7] * 0.95 + bWeights[5] * 0.65 + bWeights[6] * 0.55 + abyssDepthSnow, 0, 1) // w: abyssal marine snow / spores
      );
      glintWeight = clamp(
        0.52 +
        w10 * 0.95 +
        bWeights[3] * 0.64 +
        bWeights[9] * 0.78 +
        bWeights[0] * 0.36 +
        bWeights[2] * 0.42,
        0.38,
        1.65
      );
      // Rising chasm vapor vents active across canyon/storm biomes, gently hushed in serene Aurora/Turquoise
      thermalBiomeMask = clamp(
        w10 * 1.0 +
        bWeights[1] * 0.85 +
        bWeights[8] * 0.80 +
        bWeights[5] * 0.78 +
        bWeights[2] * 0.72 +
        bWeights[6] * 0.72 +
        bWeights[0] * 0.65 +
        bWeights[7] * 0.62 +
        bWeights[9] * 0.30 +
        bWeights[4] * 0.24 +
        bWeights[3] * 0.22,
        0.0,
        1.0
      );
    } else {
      cosmosWeight = bid === 10 ? 1.0 : 0.0;
      this._biomeMistProfile.set(
        bid === 7 ? 1 : 0,
        bid === 8 ? 1 : (bid === 1 ? 0.72 : 0),
        bid === 5 ? 1 : 0,
        bid === 9 ? 1 : (bid === 3 ? 0.85 : 0)
      );
      this._particleProfile.set(
        (bid === 0 || bid === 2 || bid === 10) ? 1.0 : 0.0,
        (bid === 1 || bid === 8) ? 1.0 : 0.0,
        (bid === 3 || bid === 9) ? 1.0 : 0.0,
        clamp(((bid === 7 || bid === 5 || bid === 6) ? 0.85 : 0.0) + abyssDepthSnow, 0.0, 1.0)
      );
      glintWeight = bid === 10 ? 1.45 : (bid === 9 ? 1.25 : (bid === 3 ? 1.10 : 0.68));
      thermalBiomeMask =
        bid === 10 ? 1.0 :
        (bid === 1 || bid === 8) ? 0.84 :
        (bid === 5 || bid === 2 || bid === 6) ? 0.74 :
        (bid === 0 || bid === 7) ? 0.64 : 0.24;
    }
    this._cosmosWeight = cosmosWeight;
    const starClear = clamp(Math.max(cosmosWeight, (biome?.starFieldStrength ?? 0.0) * 0.88), 0.0, 1.0);

    const lightCol = biome?.lightningColor || this._defaultLightColor;
    const cloudLit = biome?.cloudLit || this._defaultCloudLit;
    const cloudMid = biome?.cloudMid || this._defaultCloudMid;
    const cloudShadow = biome?.cloudShadow || this._defaultCloudShadow;
    const sunCol = biome?.sunColor || this._defaultSunColor;
    const sunDir = biome?.sunDir || this._defaultSunDir;
    const ambientTop = biome?.ambientTop || this._defaultAmbientTop;
    const ambientBottom = biome?.ambientBottom || this._defaultAmbientBottom;
    const fogColor = biome?.fogColor || this._defaultFogColor;
    const auroraColA = biome?.auroraColorA || this._defaultAuroraA;
    const accentCol = biome?.accentColor || this._defaultAccent;

    // Decay temporary cinematic event surges smoothly
    if (this._diamondBurst > 0.001) {
      this._diamondBurst = Math.max(0, this._diamondBurst - safeDt * 0.22);
    }
    if (this._auroraPulse > 0.001) {
      this._auroraPulse = Math.max(0, this._auroraPulse - safeDt * 0.18);
    }

    // 1. Automatic Procedural Storm Superbolt Spawning (amplified in Abyssal Water-Cloud Supercell, hushed in Exosphere!)
    let newBoltEvent = null;
    const stratLightningMute = 1.0 - clamp((altitudeY - 520.0) / 360.0, 0.0, 0.92);
    const abyssLightningAdd = clamp((-altitudeY - 360.0) / 820.0, 0.0, 1.0) * 0.44;
    const stormActivity = clamp((storm * stormChance + abyssLightningAdd) * stratLightningMute, 0.0, 1.35);
    if (stormActivity > 0.025) {
      const meanInterval = clamp(1.9 / Math.pow(stormActivity, 1.18), 0.95, 16.0);
      if (this._spawnTimer > meanInterval * 1.45) {
        this._spawnTimer = meanInterval * randRange(0.45, 0.95);
      }

      this._spawnTimer -= safeDt;
      if (this._spawnTimer <= 0) {
        const evt = this._spawnBoltInternal(camPos, fwd, biome, stormActivity > 0.72 && Math.random() < 0.35);
        this._boltEventOut.distance = evt.distance;
        this._boltEventOut.pan = evt.pan;
        this._boltEventOut.intensity = evt.intensity;
        newBoltEvent = this._boltEventOut;
        this._spawnTimer = meanInterval * randRange(0.55, 1.45);
      }
    }

    // 2. Automatic Procedural Red Sprites & Blue Jets when biome.spriteStorm > 0.25
    const effectiveSpriteRate = spriteStorm * fxMult * (0.55 + 0.45 * storm);
    if (spriteStorm > 0.25 && fxMult > 0.05) {
      const tleInterval = clamp(3.4 / Math.max(effectiveSpriteRate, 0.25), 1.6, 11.0);
      if (this._tleSpawnTimer > tleInterval * 1.4) {
        this._tleSpawnTimer = tleInterval * randRange(0.35, 0.85);
      }
      this._tleSpawnTimer -= safeDt;
      if (this._tleSpawnTimer <= 0) {
        const kind = Math.random() < 0.68 ? 0 : 1; // 68% towering Red Sprites, 32% upward Blue Jets
        this._spawnTleInternal(camPos, fwd, kind, false);
        this._tleSpawnTimer = tleInterval * randRange(0.6, 1.4);
      }
    }

    // 2b. Rare Organic Stratospheric Grazing Meteor Fireball (Bolide — ~36–68s, faster in upper skies / Cosmos Twilight!)
    let newBolideEvent = null;
    if (fxMult > 0.05) {
      const highSkyBoost = (altitudeY > 260.0 ? 1.38 : 1.0) * (1.0 + cosmosWeight * 0.42);
      this._bolideTimer -= safeDt * highSkyBoost;
      if (this._bolideTimer <= 0 && !this._bolide.active) {
        newBolideEvent = this._spawnBolideInternal(camPos, fwd);
        this._bolideTimer = randRange(36.0, 68.0);
      }
    }

    // 3. Update Active Lightning Superbolts + Compute Cloud Illumination & Screen Flash
    this._activeBoltsOut.length = 0;
    let targetFlash = 0.0;
    let activeCount = 0;
    this._computeCameraBasis(fwd);

    for (let i = 0; i < MAX_BOLTS; i++) {
      const slot = this._bolts[i];
      if (!slot.active) continue;

      slot.age += safeDt;
      if (slot.age >= slot.lifetime) {
        slot.active = false;
        slot.mesh.visible = false;
        slot.puffAMesh.visible = false;
        slot.puffBMesh.visible = false;
        continue;
      }

      const phys = this._evalBoltPhysics(slot);
      const u = slot.material.uniforms;
      u.uTime.value = elapsed;
      u.uTrunkEnv.value = phys.trunkEnv;
      u.uBranchEnv.value = phys.branchEnv;
      u.uReturnStroke.value = phys.returnStroke;
      u.uCoolingPhase.value = phys.coolingPhase;
      u.uLeaderHead.value = phys.leaderHead;

      // Dual cloud-scatter puffs flare strongly during return stroke & in-cloud sheet flashes
      const puffDrive = Math.max(phys.trunkEnv, phys.returnStroke);
      const puffGain = slot.sheetMode > 0.2 ? 0.075 : 0.044;
      slot.puffAMat.uniforms.uIntensity.value = puffDrive * (slot.peakCloudLight * puffGain);
      slot.puffBMat.uniforms.uIntensity.value = puffDrive * (slot.peakCloudLight * puffGain * 0.78);

      const cloudEnv = Math.max(phys.trunkEnv, phys.branchEnv * 0.45);
      if (cloudEnv > 0.01 && activeCount < MAX_BOLTS) {
        const desc = this._boltDescriptors[activeCount++];
        desc.pos.copy(slot.pos);
        desc.color.copy(slot.color);
        desc.intensity = cloudEnv * slot.peakCloudLight;
        this._activeBoltsOut.push(desc);

        this._toBolt.subVectors(slot.pos, camPos);
        const dist = this._toBolt.length();
        const fwdDot = dist > 0.01 ? Math.max(0.0, this._toBolt.dot(this._fwd) / dist) : 1.0;
        const contrib = phys.returnStroke * Math.exp(-dist / 520.0) * (0.35 + 0.65 * fwdDot) * (slot.peakCloudLight / 34.0);
        if (contrib > targetFlash) targetFlash = contrib;
      }
    }

    // 4. Update Active Red Sprites & Blue Jets (and feed their crimson/cobalt light into volumetric clouds!)
    for (let i = 0; i < MAX_TLES; i++) {
      const tle = this._tles[i];
      if (!tle.active) continue;

      tle.age += safeDt;
      if (tle.age >= tle.lifetime) {
        tle.active = false;
        tle.mesh.visible = false;
        tle.haloMesh.visible = false;
        continue;
      }

      const env = this._evalTleEnvelope(tle);
      tle.material.uniforms.uTime.value = elapsed;
      tle.material.uniforms.uEnvelope.value = env;

      tle.haloMat.uniforms.uTime.value = elapsed;
      tle.haloMat.uniforms.uIntensity.value = env * (tle.kind === 1 ? 1.55 : 0.92);

      if (env > 0.04 && activeCount < MAX_BOLTS) {
        const desc = this._boltDescriptors[activeCount++];
        desc.pos.copy(tle.pos);
        desc.color.copy(tle.cloudColor);
        desc.intensity = env * tle.peakCloudLight;
        this._activeBoltsOut.push(desc);
      }
    }

    // 4b. Update Active Stratospheric Bolide Head + 6s Curled Ionized Ablation Wake Ribbon
    const bolideLight = this._updateBolide(safeDt, elapsed);
    if (bolideLight > 0.05 && activeCount < MAX_BOLTS) {
      const desc = this._boltDescriptors[activeCount++];
      desc.pos.copy(this._bolide.headPos);
      desc.color.copy(this._bolide.cloudColor);
      desc.intensity = clamp(bolideLight * 7.5, 0.0, 10.5);
      this._activeBoltsOut.push(desc);
    }

    // Sort activeBolts descending by intensity (<= 4 items, zero allocations)
    for (let i = 1; i < this._activeBoltsOut.length; i++) {
      const cur = this._activeBoltsOut[i];
      let j = i - 1;
      while (j >= 0 && this._activeBoltsOut[j].intensity < cur.intensity) {
        this._activeBoltsOut[j + 1] = this._activeBoltsOut[j];
        j--;
      }
      this._activeBoltsOut[j + 1] = cur;
    }

    const flashRate = targetFlash > this.lightningFlash ? 26.0 : 6.8;
    const flashLerp = 1.0 - Math.exp(-safeDt * flashRate);
    this.lightningFlash += (clamp(targetFlash, 0.0, 0.45) - this.lightningFlash) * flashLerp;
    if (this.lightningFlash < 0.001) this.lightningFlash = 0.0;

    // 5. Update Expanding 3D Bioluminescent Sonar Wave
    this._updateSonar(safeDt, elapsed);

    // 6. Accumulate Zonal Jovian Wind Drift (float64 exact-modulo per wrap box — zero slider teleport!)
    const windSpeedScale = windMult * (0.75 + vortexStrength * 0.45 + storm * 0.65);
    const jetSin = Math.sin(elapsed * 0.14);
    const jetCos = Math.cos(elapsed * 0.11);
    this._windVel.set(
      (22.0 + 10.0 * jetSin) * windSpeedScale,
      (-1.5 - storm * 5.5 + 2.5 * jetCos) * windSpeedScale,
      (9.0 - 7.0 * jetCos) * windSpeedScale
    );

    if (weather) this._windVel.add(weather.gust);
    const rainPullY = weather?.fallSpeed ?? rainDensity * 32;

    this._windAccumSpore.x = posMod(this._windAccumSpore.x + this._windVel.x * safeDt * 0.28, SPORE_BOX_SIZE);
    this._windAccumSpore.y = posMod(this._windAccumSpore.y + (this._windVel.y * 0.18 + 1.2) * safeDt, SPORE_BOX_SIZE);
    this._windAccumSpore.z = posMod(this._windAccumSpore.z + this._windVel.z * safeDt * 0.28, SPORE_BOX_SIZE);

    this._windAccumStreakA.x = posMod(this._windAccumStreakA.x + this._windVel.x * 0.82 * safeDt, STREAK_BOX_SIZE);
    this._windAccumStreakA.y = posMod(this._windAccumStreakA.y + (this._windVel.y * 0.82 - rainPullY) * safeDt, STREAK_BOX_SIZE);
    this._windAccumStreakA.z = posMod(this._windAccumStreakA.z + this._windVel.z * 0.82 * safeDt, STREAK_BOX_SIZE);

    this._windAccumStreakB.x = posMod(this._windAccumStreakB.x + this._windVel.x * 1.32 * safeDt, STREAK_BOX_SIZE);
    this._windAccumStreakB.y = posMod(this._windAccumStreakB.y + (this._windVel.y * 1.32 - rainPullY * 1.35) * safeDt, STREAK_BOX_SIZE);
    this._windAccumStreakB.z = posMod(this._windAccumStreakB.z + this._windVel.z * 1.32 * safeDt, STREAK_BOX_SIZE);

    this._diamondAccumA.x = posMod(this._diamondAccumA.x + this._windVel.x * 0.38 * safeDt, DIAMOND_BOX_SIZE);
    this._diamondAccumA.y = posMod(this._diamondAccumA.y - (18.5 + storm * 8.0) * safeDt, DIAMOND_BOX_SIZE);
    this._diamondAccumA.z = posMod(this._diamondAccumA.z + this._windVel.z * 0.38 * safeDt, DIAMOND_BOX_SIZE);

    this._diamondAccumB.x = posMod(this._diamondAccumB.x + this._windVel.x * 0.56 * safeDt, DIAMOND_BOX_SIZE);
    this._diamondAccumB.y = posMod(this._diamondAccumB.y - (28.0 + storm * 12.0) * safeDt, DIAMOND_BOX_SIZE);
    this._diamondAccumB.z = posMod(this._diamondAccumB.z + this._windVel.z * 0.56 * safeDt, DIAMOND_BOX_SIZE);

    this._windAccumVirga.x = posMod(this._windAccumVirga.x + this._windVel.x * 0.45 * safeDt, VIRGA_BOX_SIZE);
    this._windAccumVirga.y = posMod(this._windAccumVirga.y - 6.0 * safeDt, VIRGA_BOX_SIZE);
    this._windAccumVirga.z = posMod(this._windAccumVirga.z + this._windVel.z * 0.45 * safeDt, VIRGA_BOX_SIZE);

    // Whipping cloud-entry advection accelerates close wisps right past the windshield when flying into dense clouds
    const wispCloudWhip = 1.0 + camCloudDensity * 1.45;
    this._windAccumWisp.x = posMod(this._windAccumWisp.x + this._windVel.x * 0.48 * wispCloudWhip * safeDt, WISP_BOX_SIZE);
    this._windAccumWisp.y = posMod(this._windAccumWisp.y + this._windVel.y * 0.22 * wispCloudWhip * safeDt, WISP_BOX_SIZE);
    this._windAccumWisp.z = posMod(this._windAccumWisp.z + this._windVel.z * 0.48 * wispCloudWhip * safeDt, WISP_BOX_SIZE);

    this._windAccumFogBank.x = posMod(this._windAccumFogBank.x + this._windVel.x * 0.26 * safeDt, FOGBANK_BOX_SIZE);
    this._windAccumFogBank.y = posMod(this._windAccumFogBank.y + this._windVel.y * 0.10 * safeDt, FOGBANK_BOX_SIZE);
    this._windAccumFogBank.z = posMod(this._windAccumFogBank.z + this._windVel.z * 0.26 * safeDt, FOGBANK_BOX_SIZE);

    // Distant below-camera backlit mist wisps rise gently up out of boiling lower cumulus (wrapped in y ∈ [0, THERMAL_Y_SPAN))
    const thermalRiseY = (4.8 + 2.4 * cosmosWeight) * safeDt;
    this._windAccumThermal.x = posMod(this._windAccumThermal.x + this._windVel.x * 0.20 * safeDt, THERMAL_BOX_SIZE);
    this._windAccumThermal.y = posMod(this._windAccumThermal.y + thermalRiseY, THERMAL_Y_SPAN);
    this._windAccumThermal.z = posMod(this._windAccumThermal.z + this._windVel.z * 0.20 * safeDt, THERMAL_BOX_SIZE);

    // Rising helical bioluminescent spore thermals spiral steadily upward through the canyon
    this._windAccumHelix.x = posMod(this._windAccumHelix.x + this._windVel.x * 0.14 * safeDt, HELIX_BOX_SIZE);
    this._windAccumHelix.y = posMod(this._windAccumHelix.y + (8.6 + 1.8 * windSpeedScale) * safeDt, HELIX_BOX_SIZE);
    this._windAccumHelix.z = posMod(this._windAccumHelix.z + this._windVel.z * 0.14 * safeDt, HELIX_BOX_SIZE);

    this._camModSpore.set(posMod(camPos.x, SPORE_BOX_SIZE), posMod(camPos.y, SPORE_BOX_SIZE), posMod(camPos.z, SPORE_BOX_SIZE));
    this._camModStreak.set(posMod(camPos.x, STREAK_BOX_SIZE), posMod(camPos.y, STREAK_BOX_SIZE), posMod(camPos.z, STREAK_BOX_SIZE));
    this._camModDiamond.set(posMod(camPos.x, DIAMOND_BOX_SIZE), posMod(camPos.y, DIAMOND_BOX_SIZE), posMod(camPos.z, DIAMOND_BOX_SIZE));
    this._camModVirga.set(posMod(camPos.x, VIRGA_BOX_SIZE), posMod(camPos.y, VIRGA_BOX_SIZE), posMod(camPos.z, VIRGA_BOX_SIZE));
    this._camModWisp.set(posMod(camPos.x, WISP_BOX_SIZE), posMod(camPos.y, WISP_BOX_SIZE), posMod(camPos.z, WISP_BOX_SIZE));
    this._camModFogBank.set(posMod(camPos.x, FOGBANK_BOX_SIZE), posMod(camPos.y, FOGBANK_BOX_SIZE), posMod(camPos.z, FOGBANK_BOX_SIZE));
    this._camModThermal.set(posMod(camPos.x, THERMAL_BOX_SIZE), posMod(camPos.y, THERMAL_Y_SPAN), posMod(camPos.z, THERMAL_BOX_SIZE));
    this._camModHelix.set(posMod(camPos.x, HELIX_BOX_SIZE), posMod(camPos.y, HELIX_BOX_SIZE), posMod(camPos.z, HELIX_BOX_SIZE));

    // Stratosphere breakout protection: smoothly clear ALL lower-deck smoke & dust strictly to 0.0 above +500m!
    const stratAirMask = 1.0 - clamp((altitudeY - 380.0) / 120.0, 0.0, 1.0);
    const abyssStormBoost = 1.0 + clamp((-altitudeY - 340.0) / 850.0, 0.0, 1.0) * 0.75;

    // 7. Sync Bioluminescent Spore / Dust / Cinder / Flurry Uniforms (4,400 motes, cleared above +500m!)
    this._sporeMesh.visible = stratAirMask > 0.015;
    if (this._sporeMesh.visible) {
      const su = this._sporeMat.uniforms;
      su.uTime.value = elapsed;
      su.uCameraPos.value.copy(camPos);
      su.uCamMod.value.copy(this._camModSpore);
      su.uWindMod.value.copy(this._windAccumSpore);
      su.uBiolumBoost.value = biolumBoost * stratAirMask;
      su.uLightningFlash.value = this.lightningFlash;
      su.uLightningColor.value.copy(lightCol);
      su.uAccentColor.value.copy(accentCol);
      su.uAccentMix.value = biome?.accentColor ? 1.0 : 0.0;
      su.uParticleProfile.value.copy(this._particleProfile);
      su.uSonarOrigin.value.copy(this.sonar.origin);
      su.uSonarRadius.value = this.sonar.radius;
      su.uSonarStrength.value = this.sonar.strength;
    }

    // 7b. Sync Rising Helical Bioluminescent Spore Thermals (780 motes across 6 canyon helices, cleared above +480m!)
    const helixStratFade = 1.0 - clamp((altitudeY - 300.0) / 180.0, 0.0, 1.0);
    const effectiveHelixOp = clamp(fxMult * helixStratFade * 0.78, 0.0, 1.0);
    this._helixMesh.visible = effectiveHelixOp > 0.015;
    if (this._helixMesh.visible) {
      const hu = this._helixMat.uniforms;
      hu.uTime.value = elapsed;
      hu.uCameraPos.value.copy(camPos);
      hu.uCamMod.value.copy(this._camModHelix);
      hu.uWindMod.value.copy(this._windAccumHelix);
      hu.uHelixOpacity.value = effectiveHelixOp;
      hu.uBiolumBoost.value = biolumBoost;
      hu.uLightningFlash.value = this.lightningFlash;
      hu.uLightningColor.value.copy(lightCol);
      hu.uSonarOrigin.value.copy(this.sonar.origin);
      hu.uSonarRadius.value = this.sonar.radius;
      hu.uSonarStrength.value = this.sonar.strength;
    }

    // 8. Sync Wind Dust / Volcanic Ash / Ice Crystal / Storm Rain Streak Uniforms (5,200 streaks, cleared above +500m!)
    this._streakMesh.visible = stratAirMask > 0.015;
    if (this._streakMesh.visible) {
      const wu = this._streakMat.uniforms;
      wu.uTime.value = elapsed;
      wu.uCameraPos.value.copy(camPos);
      wu.uCamMod.value.copy(this._camModStreak);
      wu.uWindModA.value.copy(this._windAccumStreakA);
      wu.uWindModB.value.copy(this._windAccumStreakB);
      wu.uWindVel.value.copy(this._windVel);
      wu.uCameraVel.value.copy(camVel);
      wu.uStormIntensity.value = storm * stratAirMask;
      wu.uRainDensity.value = rainDensity * stratAirMask;
      wu.uAirVisibility.value = stratAirMask * fxMult;
      wu.uFallSpeed.value = rainPullY;
      wu.uEddyPower.value = weather?.flow.w ?? storm;
      if (weather) wu.uRainProfile.value.copy(weather.rain);
      wu.uBoostAmount.value = boost;
      wu.uGlintBoost.value = glintWeight * fxMult * stratAirMask;
      wu.uSunDir.value.copy(sunDir);
      wu.uCloudLit.value.copy(cloudLit);
      wu.uSunColor.value.copy(sunCol);
      wu.uLightningColor.value.copy(lightCol);
      wu.uLightningFlash.value = this.lightningFlash;
      wu.uParticleProfile.value.copy(this._particleProfile);
      wu.uSonarOrigin.value.copy(this.sonar.origin);
      wu.uSonarRadius.value = this.sonar.radius;
      wu.uSonarStrength.value = this.sonar.strength;
    }

    // 9. Sync Glittering Prismatic Diamond Rain Cascade Uniforms (auto-culled when inactive!)
    const burst = weather && weather.mode !== 'auto' ? 0 : this._diamondBurst;
    const effectiveDiamond = clamp((diamondRain + burst) * fxMult * stratAirMask, 0.0, 2.0);
    this._diamondMesh.visible = effectiveDiamond > 0.015;
    if (this._diamondMesh.visible) {
      const du = this._diamondMat.uniforms;
      du.uTime.value = elapsed;
      du.uCameraPos.value.copy(camPos);
      du.uCamMod.value.copy(this._camModDiamond);
      du.uFallModA.value.copy(this._diamondAccumA);
      du.uFallModB.value.copy(this._diamondAccumB);
      du.uDiamondAmount.value = effectiveDiamond;
      du.uSunColor.value.copy(sunCol);
      du.uAccentColor.value.copy(accentCol);
      du.uLightningColor.value.copy(lightCol);
      du.uLightningFlash.value = this.lightningFlash;
      du.uSonarOrigin.value.copy(this.sonar.origin);
      du.uSonarRadius.value = this.sonar.radius;
      du.uSonarStrength.value = this.sonar.strength;
    }

    // 10. Sync Diagonal Volumetric Ammonia Rain / Virga Curtains (auto-culled in clear biomes & stratosphere!)
    const effectiveRain = clamp(rainDensity * fxMult * stratAirMask * abyssStormBoost, 0.0, 1.6);
    this._virgaMesh.visible = effectiveRain > 0.025;
    if (this._virgaMesh.visible) {
      const vu = this._virgaMat.uniforms;
      vu.uTime.value = elapsed;
      vu.uCameraPos.value.copy(camPos);
      vu.uCamMod.value.copy(this._camModVirga);
      vu.uWindMod.value.copy(this._windAccumVirga);
      vu.uWindVel.value.copy(this._windVel);
      vu.uRainAmount.value = effectiveRain;
      if (weather) vu.uRainProfile.value.copy(weather.rain);
      vu.uCloudLit.value.copy(cloudLit);
      vu.uCloudShadow.value.copy(cloudShadow);
      vu.uFogColor.value.copy(fogColor);
      vu.uLightningColor.value.copy(lightCol);
      vu.uLightningFlash.value = this.lightningFlash;
    }

    // 11. Sync Close/Mid-Range Silky Rolling Curl-Smoke Plumes (96 wisps, behind-camera & stratosphere culled!)
    const fogDriver = clamp(fogBankDensity * 0.62 + hazeAmount * 0.55, 0.15, 1.85);
    const effectiveWispOp = clamp(
      fxMult * stratAirMask * (0.50 + 0.44 * fogDriver) * (0.74 + 0.26 * clamp(turbMult, 0.4, 1.8)) * (1.0 + camCloudDensity * 1.35),
      0.0,
      2.2
    );
    const effectiveAurora = clamp(auroraStrength + this._auroraPulse * 0.8, 0.0, 2.0);
    this._wispMesh.visible = effectiveWispOp > 0.02;
    if (this._wispMesh.visible) {
      const sm = this._wispMat.uniforms;
      sm.uTime.value = elapsed;
      sm.uCameraPos.value.copy(camPos);
      sm.uCamMod.value.copy(this._camModWisp);
      sm.uWindMod.value.copy(this._windAccumWisp);
      sm.uWispOpacity.value = effectiveWispOp;
      sm.uCameraCloudDensity.value = camCloudDensity;
      sm.uCosmosWeight.value = cosmosWeight;
      sm.uSunDir.value.copy(sunDir);
      sm.uTurbulence.value = turbMult;
      sm.uWispCurl.value = wispCurl * turbMult;
      sm.uIridescence.value = iridescence;
      sm.uAuroraStrength.value = effectiveAurora;
      sm.uLightningFlash.value = this.lightningFlash;
      sm.uBiomeMistProfile.value.copy(this._biomeMistProfile);
      sm.uCloudLit.value.copy(cloudLit);
      sm.uCloudMid.value.copy(cloudMid);
      sm.uCloudShadow.value.copy(cloudShadow);
      sm.uFogColor.value.copy(fogColor);
      sm.uSunColor.value.copy(sunCol);
      sm.uAmbientTop.value.copy(ambientTop);
      sm.uAmbientBottom.value.copy(ambientBottom);
      sm.uAuroraColorA.value.copy(auroraColA);
      sm.uAccentColor.value.copy(accentCol);
      sm.uLightningColor.value.copy(lightCol);
      sm.uSonarOrigin.value.copy(this.sonar.origin);
      sm.uSonarRadius.value = this.sonar.radius;
      sm.uSonarStrength.value = this.sonar.strength;
    }

    // 12. Sync Colossal Drifting Silky Canyon Fog Banks (72 plumes, behind-camera, starry-zenith & stratosphere aware!)
    const effectiveFogBankOp = clamp(
      fxMult * stratAirMask * (0.30 + 0.70 * fogDriver) * (0.78 + 0.22 * clamp(turbMult, 0.4, 1.8)) * (1.0 - starClear * 0.55),
      0.0,
      1.8
    );
    this._fogBankMesh.visible = effectiveFogBankOp > 0.025;
    if (this._fogBankMesh.visible) {
      const fb = this._fogBankMat.uniforms;
      fb.uTime.value = elapsed;
      fb.uCameraPos.value.copy(camPos);
      fb.uCamMod.value.copy(this._camModFogBank);
      fb.uWindMod.value.copy(this._windAccumFogBank);
      fb.uFogBankOpacity.value = effectiveFogBankOp;
      fb.uStarClear.value = starClear;
      fb.uCameraCloudDensity.value = camCloudDensity;
      fb.uCosmosWeight.value = cosmosWeight;
      fb.uSunDir.value.copy(sunDir);
      fb.uTurbulence.value = turbMult;
      fb.uWispCurl.value = wispCurl * turbMult;
      fb.uIridescence.value = iridescence;
      fb.uAuroraStrength.value = effectiveAurora;
      fb.uLightningFlash.value = this.lightningFlash;
      fb.uBiomeMistProfile.value.copy(this._biomeMistProfile);
      fb.uCloudLit.value.copy(cloudLit);
      fb.uCloudMid.value.copy(cloudMid);
      fb.uCloudShadow.value.copy(cloudShadow);
      fb.uFogColor.value.copy(fogColor);
      fb.uSunColor.value.copy(sunCol);
      fb.uAmbientTop.value.copy(ambientTop);
      fb.uAmbientBottom.value.copy(ambientBottom);
      fb.uAuroraColorA.value.copy(auroraColA);
      fb.uAccentColor.value.copy(accentCol);
      fb.uLightningColor.value.copy(lightCol);
      fb.uSonarOrigin.value.copy(this.sonar.origin);
      fb.uSonarRadius.value = this.sonar.radius;
      fb.uSonarStrength.value = this.sonar.strength;
    }

    // 13. Sync Distant Rising Backlit Chasm Vapor Vents (28 below-cam silky puffs, r > 125m clearance, cleared above +500m!)
    const effectiveThermalOp = clamp(
      fxMult * stratAirMask * thermalBiomeMask * (0.72 + 0.28 * cosmosWeight),
      0.0,
      1.0
    );
    this._thermalMesh.visible = effectiveThermalOp > 0.015;
    if (this._thermalMesh.visible) {
      const tp = this._thermalMat.uniforms;
      tp.uTime.value = elapsed;
      tp.uCameraPos.value.copy(camPos);
      tp.uCamMod.value.copy(this._camModThermal);
      tp.uWindMod.value.copy(this._windAccumThermal);
      tp.uThermalOpacity.value = effectiveThermalOp;
      tp.uCosmosWeight.value = cosmosWeight;
      tp.uSunDir.value.copy(sunDir);
      tp.uTurbulence.value = turbMult;
      tp.uWispCurl.value = wispCurl * turbMult;
      tp.uAuroraStrength.value = effectiveAurora;
      tp.uLightningFlash.value = this.lightningFlash;
      tp.uBiomeMistProfile.value.copy(this._biomeMistProfile);
      tp.uCloudLit.value.copy(cloudLit);
      tp.uCloudMid.value.copy(cloudMid);
      tp.uCloudShadow.value.copy(cloudShadow);
      tp.uSunColor.value.copy(sunCol);
      tp.uAmbientTop.value.copy(ambientTop);
      tp.uAmbientBottom.value.copy(ambientBottom);
      tp.uAuroraColorA.value.copy(auroraColA);
      tp.uAccentColor.value.copy(accentCol);
      tp.uLightningColor.value.copy(lightCol);
      tp.uSonarOrigin.value.copy(this.sonar.origin);
      tp.uSonarRadius.value = this.sonar.radius;
      tp.uSonarStrength.value = this.sonar.strength;
    }

    this._updateResult.activeBolts = this._activeBoltsOut;
    this._updateResult.lightningFlash = this.lightningFlash;
    this._updateResult.newBoltEvent = newBoltEvent;
    this._updateResult.newBolideEvent = newBolideEvent;
    this._updateResult.sonar = this.sonar;
    this._updateResult.auroraPulse = this._auroraPulse;
    return this._updateResult;
  }
}
