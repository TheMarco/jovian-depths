/**
 * Custom WebGL2 / GLSL3 HDR Shaders for Fast Alien Predators & Flocking Prey ("Jovian Depths" V8)
 * Calibrated for HalfFloat HDR (LinearSRGBColorSpace) + Dual-Kawase Bloom + Rec2020 AgX Tone Mapping.
 *
 * Strictly Apple Metal / ANGLE & GLSL ES 3.00 clean:
 * - Zero GLSL ES 3.00 reserved keywords as identifiers
 * - Every pow() guarded via safePow(x, p) = pow(max(1e-5, x), p)
 * - NaN-safe cotangent-frame micro-normal perturbation (dFdx/dFdy in uniform control flow)
 * - Solid/translucent bodies render opaque depthWrite: true (a = 1.0) for exact volumetric cloud occlusion
 * - Additive HDR plasma trails, wingtip ribbons & stun flashes render premultipliedAlpha: true with a = 0.0
 */

const COMMON_HP_FRAG_HEADER = /* glsl */ `
precision highp float;

const float PI = 3.14159265359;

uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uAmbientTop;
uniform vec3 uAmbientBottom;
uniform vec3 uFogColor;
uniform float uHazeAmount;
uniform float uFogBankDensity;
uniform float uStormIntensity;
uniform float uBiolumMult;

uniform vec3 uAccentColor;
uniform vec3 uAuroraColorA;
uniform vec3 uAuroraColorB;
uniform float uAuroraStrength;
uniform float uIridescence;
uniform float uDiamondRain;
uniform float uRainDensity;
uniform float uSpriteStorm;
uniform float uWispCurl;

uniform vec4 uLightningPos[4];
uniform vec3 uLightningCol[4];

uniform vec3 uSonarOrigin;
uniform float uSonarRadius;
uniform float uSonarStrength;

uniform float uPhase;
uniform float uVariant;
uniform float uSonarExcite;
uniform float uScaleFade;
uniform float uBiomePresence;

uniform sampler2D uChitinAlbedo;
uniform sampler2D uChitinNormal;
uniform sampler2D uChitinRoughness;
uniform sampler2D uCrystalAlbedo;
uniform sampler2D uCrystalNormal;
uniform sampler2D uCrystalRoughness;

float safePow(float baseVal, float expVal) {
  return pow(max(1e-5, baseVal), expVal);
}

vec3 safeNorm(vec3 v) {
  float lenSq = dot(v, v);
  if (lenSq < 1e-10) return vec3(0.0, 1.0, 0.0);
  return v * inversesqrt(lenSq);
}

// NaN-safe cotangent-frame normal perturbation (Schueler formulation: zero Jacobian division!)
// Always invoke in uniform control flow so dFdx/dFdy execute identically across 2x2 pixel quads.
vec3 perturbNormalMicro(vec3 N, vec3 worldPos, vec2 uvCoord, vec3 mapN, float strength) {
  vec3 dp1 = dFdx(worldPos);
  vec3 dp2 = dFdy(worldPos);
  vec2 duv1 = dFdx(uvCoord);
  vec2 duv2 = dFdy(uvCoord);

  if (strength <= 0.001) return N;

  vec3 dp2perp = cross(dp2, N);
  vec3 dp1perp = cross(N, dp1);
  vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
  vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;

  float tLenSq = dot(T, T);
  float bLenSq = dot(B, B);
  float maxLenSq = max(tLenSq, bLenSq);
  if (maxLenSq < 1e-10 || maxLenSq > 1e12 || isnan(maxLenSq) || isinf(maxLenSq)) {
    return N;
  }

  float invMax = inversesqrt(maxLenSq);
  vec3 nLocal = mapN * 2.0 - 1.0;
  nLocal.xy *= clamp(strength, 0.0, 1.0);
  nLocal.z = max(0.15, nLocal.z);

  vec3 perturbed = T * (nLocal.x * invMax) + B * (nLocal.y * invMax) + N * nLocal.z;
  if (any(isnan(perturbed)) || any(isinf(perturbed))) return N;
  return safeNorm(perturbed);
}

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float noise3D(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);

  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, u.x);
  float nx10 = mix(n010, n110, u.x);
  float nx01 = mix(n001, n101, u.x);
  float nx11 = mix(n011, n111, u.x);
  float nxy0 = mix(nx00, nx10, u.y);
  float nxy1 = mix(nx01, nx11, u.y);
  return mix(nxy0, nxy1, u.z);
}

// Iridescent thin-film & ctenophore comb diffraction spectrum
vec3 iridescentSpectrum(float phaseVal) {
  return 0.52 + 0.48 * cos(6.28318 * (phaseVal + vec3(0.0, 0.33, 0.67)));
}

void evalLightning(
  vec3 worldPos,
  vec3 N,
  vec3 V,
  float specPow,
  float specScale,
  out vec3 outDiff,
  out vec3 outSpec
) {
  outDiff = vec3(0.0);
  outSpec = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    float lInt = uLightningPos[i].w;
    if (lInt > 0.01) {
      vec3 toL = uLightningPos[i].xyz - worldPos;
      float d2 = dot(toL, toL);
      vec3 L = toL * inversesqrt(max(d2, 1.0));
      float atten = min(lInt, 18.0) / (1.0 + d2 * 0.000028);
      float wrapNdotL = clamp((dot(N, L) + 0.25) / 1.25, 0.0, 1.0);
      vec3 H = safeNorm(L + V);
      float spec = safePow(max(dot(N, H), 0.0), specPow) * specScale;
      outDiff += uLightningCol[i] * (wrapNdotL * atten * 0.16);
      outSpec += uLightningCol[i] * (spec * atten * 0.46);
    }
  }
}

vec3 evalAuroraBounce(vec3 worldPos, vec3 N, vec3 V, float scaleAmt) {
  if (uAuroraStrength <= 0.01) return vec3(0.0);
  float upward = smoothstep(-0.15, 0.85, N.y);
  float rim = safePow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.4);
  float wave = 0.5 + 0.5 * sin(worldPos.x * 0.015 + worldPos.z * 0.012 + uTime * 0.9);
  vec3 auroraCol = mix(uAuroraColorA, uAuroraColorB, wave);
  return auroraCol * (upward * 0.42 + rim * 0.70) * uAuroraStrength * scaleAmt;
}

// Dramatic chiaroscuro backlit golden/sunlit rim-scatter (matching Cosmos Twilight Canyon & sunlit cloud cliffs!)
vec3 evalSunBacklitRim(vec3 N, vec3 V, vec3 L, float fresnel, float stormDim, float strength) {
  float backAlign = smoothstep(-0.25, 0.92, dot(-V, L));
  float grazedSun = smoothstep(-0.20, 0.75, dot(N, L) * 0.5 + 0.5);
  return uSunColor * fresnel * (0.08 + 0.34 * backAlign) * (0.42 + 0.58 * grazedSun) * stormDim * strength;
}

vec3 evalCrystalSheen(vec3 localPos, vec3 N, vec3 V, vec3 L, float scaleAmt) {
  float effect = max(uIridescence, uDiamondRain);
  if (effect <= 0.01) return vec3(0.0);
  float NdotV = clamp(dot(N, V), 0.001, 1.0);
  float fresnel = safePow(1.0 - NdotV, 3.0);
  vec3 irid = iridescentSpectrum((1.0 - NdotV) * 1.6 + localPos.z * 0.9 + uTime * 0.14);
  vec3 rim = mix(vec3(0.62, 0.95, 1.20), irid, 0.62) * fresnel * (uIridescence * 0.36 + uDiamondRain * 0.44);

  vec3 glint = vec3(0.0);
  if (uDiamondRain > 0.05) {
    vec3 gp = localPos * 46.0;
    vec3 cell = floor(gp);
    vec3 f = fract(gp);
    float rnd = hash31(cell);
    vec3 delta = f - vec3(0.5);
    float pinpoint = exp(-dot(delta, delta) * 28.0);
    float twinkle = safePow(0.5 + 0.5 * sin(uTime * 4.4 + rnd * 62.83 + dot(V, N) * 12.0), 7.0);
    float mask = smoothstep(0.82, 0.99, rnd) * pinpoint * (0.35 + 0.65 * max(dot(N, L), 0.0));
    glint = mix(vec3(1.6, 2.0, 2.5), irid * 2.4, 0.5) * mask * twinkle * uDiamondRain * 1.9;
  }
  return (rim + glint) * scaleAmt;
}

float evalSonarWave(vec3 worldPos) {
  if (uSonarStrength <= 0.004) return 0.0;
  float d = length(worldPos - uSonarOrigin);
  float deltaD = (d - uSonarRadius) / 36.0;
  float shell = exp(-(deltaD * deltaD));
  float behindWave = 1.0 - smoothstep(uSonarRadius - 10.0, uSonarRadius + 18.0, d);
  float trail = exp(-max(0.0, uSonarRadius - d) * 0.014) * behindWave;
  return (shell * 1.2 + trail * 0.32) * uSonarStrength;
}

vec3 sanitizeHdr(vec3 c) {
  if (any(isnan(c)) || any(isinf(c))) return vec3(0.0);
  return clamp(c, vec3(0.0), vec3(32.0));
}

// Physical wavelength-tinted aerial perspective matching V7 volumetric clouds + seamless mist dissolution
vec3 applyAerialDissolve(vec3 color, vec3 worldPos, vec3 viewDir, float strength, float presenceFade) {
  float dist = length(worldPos - cameraPosition);
  float bankFactor = clamp(uFogBankDensity, 0.4, 2.0);
  float fogScale = (0.00028 + uHazeAmount * 0.00034 + (bankFactor - 0.7) * 0.00014) * strength;
  vec3 aerialBeta = vec3(0.84, 0.98, 1.24) * fogScale;
  vec3 aerialTrans = exp(-aerialBeta * dist);
  float edgeDissolve = 1.0 - smoothstep(0.06, 0.52, min(uScaleFade, presenceFade));
  float sunAlign = safePow(max(dot(-viewDir, safeNorm(uSunDir)), 0.0), 4.5);
  vec3 hazeCol = mix(uFogColor * 0.60, uSkyHorizon * 0.56, 0.44)
               + uSunColor * sunAlign * 0.07
               + uAuroraColorA * uAuroraStrength * 0.035;
  vec3 veiled = color * aerialTrans + hazeCol * (vec3(1.0) - aerialTrans);
  return mix(veiled, hazeCol, clamp(edgeDissolve * 0.92, 0.0, 0.92));
}
`;

// ============================================================================
// 1. THE HUNTED — FAST FLOCKING ALIEN AERO-SHOALS (INSTANCED 3D BOIDS)
//    3 biome-endemic alien morphologies:
//      0 = Glacial/Prismatic Crystal-Darts (tri-fin crystal-arrows)
//      1 = Phosphine Neon-Polyp Darts (winged aero-squids)
//      2 = Ember-Glider Spindles (swept four-wing ember sails)
// ============================================================================

export const PREY_SHOAL_VERT = /* glsl */ `
precision highp float;

in vec3 aPreyData;  // x: axialT (0 nose -> 1 streamer tail tip), y: finMask (0 core -> 1 outer fin/streamer), z: organMask (0..1 alarm bulb)
in vec4 aInstMeta;  // x: phase, y: alarm (0..1.5), z: speedNorm (0..1), w: variant (0..1)

uniform float uTime;
uniform float uShoalType;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vLocalPos;
out vec2 vUv;
out vec3 vPreyData;
out vec4 vInstMeta;

void main() {
  vUv = uv;
  vPreyData = aPreyData;
  vInstMeta = aInstMeta;

  vec3 pos = position;
  vec3 norm = normal;

  float axialT = aPreyData.x;
  float finMask = aPreyData.y;
  float phase = aInstMeta.x;
  float alarm = aInstMeta.y;
  float speedNorm = aInstMeta.z;

  // Graceful oceanic darting sinusoidal flutter & rippling translucent rear sail-streamers (~45% slower for big-scale weight!)
  float swimFreq = 4.1 + speedNorm * 5.8 + alarm * 3.8;
  float swimPhase = uTime * swimFreq + phase - axialT * 8.8;
  float tailAmp = smoothstep(0.18, 1.0, axialT);
  float streamerAmp = smoothstep(0.42, 1.0, axialT);

  // Silky lateral undulation + gentle vertical sail-ribbon ripple
  float lateralWave = sin(swimPhase) * (0.105 + 0.065 * speedNorm + 0.055 * alarm) * tailAmp;
  float verticalRipple = cos(swimPhase * 1.25 + pos.x * 3.6) * (0.075 + 0.045 * alarm) * finMask * (0.35 + 0.65 * streamerAmp);

  if (uShoalType < 0.5) {
    // Crystal-Darts: poised crystalline hydro-glide + flowing rear streamers
    pos.x += lateralWave * 0.86;
    pos.y += verticalRipple * 0.80;
    pos.z += sin(swimPhase * 0.5) * 0.022 * finMask;
  } else if (uShoalType < 1.5) {
    // Phosphine Neon-Polyps: languid aero-squid calyx pulse + undulating wing-membranes
    float calyxPulse = sin(uTime * (2.8 + speedNorm * 3.2) + phase - axialT * 3.8);
    float mantleMask = 1.0 - smoothstep(0.35, 0.65, axialT);
    pos.xy *= 1.0 + calyxPulse * 0.11 * mantleMask;
    pos.x += lateralWave * 1.12;
    pos.y += verticalRipple * 1.18 + sin(swimPhase * 0.75 + phase) * 0.08 * streamerAmp;
  } else {
    // Ember-Glider Spindles: majestic swept aero-fin camber flex + trailing twin ember tails
    float wingSnap = sin(uTime * (3.6 + speedNorm * 4.4) + phase - abs(pos.x) * 2.3) * 0.13 * finMask * (1.0 - streamerAmp * 0.5);
    pos.y += wingSnap + verticalRipple * 0.90;
    pos.x += lateralWave * 1.02;
  }

  // Approximate perturbed normal from tail wave
  float slopeX = cos(swimPhase) * 0.28 * tailAmp;
  norm = normalize(norm + vec3(slopeX, verticalRipple * 1.4, 0.0) + vec3(0.0, 1e-5, 0.0));

  vLocalPos = pos;

  #ifdef USE_INSTANCING
    mat4 instM = modelMatrix * instanceMatrix;
    vec4 worldPos = instM * vec4(pos, 1.0);
    vec3 wNorm = mat3(instM) * norm;
  #else
    vec4 worldPos = modelMatrix * vec4(pos, 1.0);
    vec3 wNorm = mat3(modelMatrix) * norm;
  #endif

  float nLenSq = dot(wNorm, wNorm);
  vWorldNormal = nLenSq > 1e-10 ? wNorm * inversesqrt(nLenSq) : vec3(0.0, 1.0, 0.0);
  vWorldPos = worldPos.xyz;

  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const PREY_SHOAL_FRAG = /* glsl */ `
${COMMON_HP_FRAG_HEADER}

uniform float uShoalType;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vLocalPos;
in vec2 vUv;
in vec3 vPreyData;
in vec4 vInstMeta;

layout(location = 0) out vec4 fragColor;

void main() {
  vec3 V = safeNorm(cameraPosition - vWorldPos);
  vec3 geoN = safeNorm(vWorldNormal);
  if (!gl_FrontFacing) geoN = -geoN;
  vec3 L = safeNorm(uSunDir);

  float axialT = vPreyData.x;
  float finMask = vPreyData.y;
  float organMask = vPreyData.z;

  float instPhase = vInstMeta.x;
  float alarm = vInstMeta.y;
  float speedNorm = vInstMeta.z;
  float instVar = vInstMeta.w;

  vec3 N = geoN;
  float specExp = 72.0;
  float specScale = 0.55;
  float crystalSheenBoost = 0.95;

  // Distinct biome-endemic prey species palettes + photoreal Scenario PBR micro-texture relief
  // (Branching solely on uniform uShoalType preserves 100% uniform control flow for texture/dFdx/dFdy!)
  vec3 bodyBase;
  vec3 finTint;
  vec3 calmBio;
  vec3 alarmBio;
  vec3 albedo;

  if (uShoalType < 0.5) {
    // Shoal A: Glacial / Prismatic Crystal-Darts (etched ammonia-ice crystal facets & opalescent thin-film sails)
    vec2 crysUv = vUv * vec2(2.6, 3.4) + vec2(instVar * 0.61, instVar * 0.37);
    vec3 crysAlb = texture(uCrystalAlbedo, crysUv).rgb;
    vec3 crysNorm = texture(uCrystalNormal, crysUv).rgb;
    float crysRough = texture(uCrystalRoughness, crysUv).r;

    N = perturbNormalMicro(geoN, vWorldPos, crysUv, crysNorm, mix(0.36, 0.24, finMask));
    float facetGloss = clamp(1.0 - (crysRough - 0.18) * 2.4, 0.18, 0.96);
    specExp = mix(56.0, 145.0, facetGloss);
    specScale = mix(0.36, 0.84, facetGloss);
    crystalSheenBoost = 0.95 + 0.30 * facetGloss;

    float NdotVInit = clamp(dot(N, V), 0.001, 1.0);
    vec3 prism = iridescentSpectrum((1.0 - NdotVInit) * 1.4 + axialT * 1.8 + instVar * 0.6 + uTime * 0.18);
    bodyBase = mix(vec3(0.06, 0.16, 0.28), vec3(0.18, 0.32, 0.44), instVar);
    finTint = mix(vec3(0.32, 0.78, 1.05), prism * 1.05, 0.58);
    calmBio = mix(vec3(0.24, 1.45, 2.30), prism * 1.85, 0.42);
    alarmBio = vec3(0.75, 2.45, 3.60);

    albedo = mix(bodyBase, finTint, finMask * 0.75);
    vec3 facetMod = clamp(crysAlb * 1.54, vec3(0.55), vec3(1.42));
    albedo = mix(albedo, albedo * facetMod + crysAlb * vec3(0.03, 0.05, 0.07), 0.26);
  } else if (uShoalType < 1.5) {
    // Shoal B: Phosphine Neon-Polyp Darts (deep indigo-jade aero-squid with satin crystalline dermal grain)
    vec2 polypUv = vUv * vec2(2.4, 3.2) + vec2(instVar * 0.53, instVar * 0.29);
    vec3 crysAlb = texture(uCrystalAlbedo, polypUv).rgb;
    vec3 crysNorm = texture(uCrystalNormal, polypUv).rgb;
    float crysRough = texture(uCrystalRoughness, polypUv).r;

    N = perturbNormalMicro(geoN, vWorldPos, polypUv, crysNorm, mix(0.22, 0.14, finMask));
    float satinGloss = clamp(1.0 - (crysRough - 0.18) * 2.2, 0.20, 0.92);
    specExp = mix(46.0, 96.0, satinGloss);
    specScale = mix(0.38, 0.68, satinGloss);

    bodyBase = mix(vec3(0.018, 0.055, 0.085), vec3(0.045, 0.025, 0.11), instVar);
    finTint = mix(vec3(0.08, 0.58, 0.52), vec3(0.35, 0.24, 0.85), fract(instVar * 2.1));
    calmBio = mix(vec3(0.12, 2.10, 1.45), vec3(0.65, 0.42, 2.45), 0.35 + 0.35 * sin(axialT * 6.0 + instPhase));
    alarmBio = vec3(0.45, 3.40, 2.70);

    albedo = mix(bodyBase, finTint, finMask * 0.75);
    albedo = mix(albedo, albedo * (0.76 + crysAlb * 0.37), 0.18);
  } else {
    // Shoal C: Ember-Glider Spindles (volcanic obsidian-bronze chitin plating with molten amber-scarlet cores)
    vec2 chitinUv = vUv * vec2(2.8, 3.4) + vec2(instVar * 0.47, instVar * 0.23);
    vec3 chitinAlb = texture(uChitinAlbedo, chitinUv).rgb;
    vec3 chitinNorm = texture(uChitinNormal, chitinUv).rgb;
    float chitinRough = clamp(texture(uChitinRoughness, chitinUv).r, 0.10, 0.96);

    N = perturbNormalMicro(geoN, vWorldPos, chitinUv, chitinNorm, mix(0.38, 0.22, finMask));
    float chitinGloss = 1.0 - chitinRough;
    specExp = mix(40.0, 98.0, chitinGloss);
    specScale = mix(0.32, 0.74, chitinGloss);

    bodyBase = mix(vec3(0.065, 0.026, 0.018), vec3(0.14, 0.048, 0.022), instVar);
    finTint = mix(vec3(0.75, 0.26, 0.08), vec3(1.10, 0.52, 0.14), instVar);
    calmBio = mix(vec3(2.15, 0.72, 0.14), vec3(2.45, 1.25, 0.28), 0.45 + 0.45 * sin(axialT * 8.0 - uTime * 4.0 + instPhase));
    alarmBio = vec3(3.60, 1.65, 0.42);

    albedo = mix(bodyBase, finTint, finMask * 0.75);
    vec3 chitinMod = clamp(vec3(0.58) + chitinAlb * 11.0, vec3(0.45), vec3(1.55));
    albedo = mix(albedo, albedo * chitinMod, mix(0.26, 0.16, finMask));
  }

  float NdotV = clamp(dot(N, V), 0.001, 1.0);
  float fresnel = safePow(1.0 - NdotV, 2.5);
  float NdotL = dot(N, L);
  float wrapDiff = clamp((NdotL + 0.35) / 1.35, 0.0, 1.0);
  vec3 H = safeNorm(L + V);
  float spec = safePow(max(dot(N, H), 0.0), specExp) * specScale;
  float stormDim = 1.0 - uStormIntensity * 0.25;

  // Backlit translucent sail SSS
  vec3 backDir = safeNorm(L + N * 0.4);
  float backScatter = safePow(clamp(dot(V, -backDir), 0.0, 1.0), 2.8);

  vec3 litSurface = albedo * (uSunColor * wrapDiff * 0.26 * stormDim + uAmbientTop * 0.52 + uAmbientBottom * 0.36)
                  + uSunColor * spec * stormDim * (0.45 + 0.55 * fresnel)
                  + finTint * uSunColor * backScatter * finMask * 0.24 * stormDim;

  // Pulsing alarm organs + fleeing startled bioluminescence wave (graceful oceanic pulse)
  float sonarWave = evalSonarWave(vWorldPos);
  float pulseWave = 0.5 + 0.5 * sin(axialT * 12.0 - uTime * (2.4 + alarm * 5.8) + instPhase);
  float strobe = 0.62 + 0.38 * sin(uTime * 8.5 + instPhase * 3.0 - axialT * 8.0);
  float streamerGlow = smoothstep(0.42, 1.0, axialT) * finMask;

  float bioMultEff = 0.78 + uBiolumMult * 0.45 + uAuroraStrength * 0.28;
  vec3 calmGlow = calmBio * (organMask * (1.25 + 0.85 * pulseWave) + streamerGlow * (0.55 + 0.45 * pulseWave) + fresnel * 0.55) * bioMultEff;

  // Startled starburst panic flash: intense electric bioluminescence surging across entire dart & sail ribbons!
  float panicLevel = clamp(alarm + sonarWave * 1.35 + uSonarExcite * 0.85, 0.0, 2.0);
  vec3 panicHue = mix(alarmBio, vec3(0.35, 2.60, 3.40), clamp(sonarWave * 0.75, 0.0, 1.0));
  vec3 panicGlow = panicHue * panicLevel * (0.45 + organMask * 1.45 + streamerGlow * 1.35 + fresnel * 1.10) * (0.65 + 0.35 * strobe);

  vec3 boltDiff, boltSpec;
  evalLightning(vWorldPos, N, V, 48.0, 0.42, boltDiff, boltSpec);

  vec3 color = litSurface
             + albedo * boltDiff
             + boltSpec
             + evalSunBacklitRim(N, V, L, fresnel, stormDim, 0.65 + finMask * 0.55)
             + evalAuroraBounce(vWorldPos, N, V, 0.55)
             + evalCrystalSheen(vLocalPos, N, V, L, crystalSheenBoost)
             + calmGlow
             + panicGlow;

  color = applyAerialDissolve(color, vWorldPos, V, 0.62, uBiomePresence);
  fragColor = vec4(sanitizeHdr(color), 1.0);
}
`;

// ============================================================================
// 2. APEX PREDATOR A — ABYSSAL COMB-DRAGONS (45–68m SINUOUS CTENOPHORE APEX)
//    Segmented chitinous spine + 4 rippling iridescent ctenophore comb-fin rows
//    + articulated split tri-mandible head crest + glowing abyssal lure filaments
// ============================================================================

export const COMB_DRAGON_VERT = /* glsl */ `
precision highp float;

// x: spineT (0 head -> 1 tail tip)
// y: combMask (0 core -> 1 outer ctenophore comb-fin edge)
// z: segPhase (continuous segment phase along torso / flare weight for mandibles)
// w: partType (0 = torso, 1 = comb-fin, 2 = tri-mandible crest, 3 = abyssal lure/pharynx)
in vec4 aDragonData;

uniform float uTime;
uniform float uPhase;
uniform float uSpeedNorm;
uniform float uLungeFactor;
uniform float uStrikeFlash;
uniform float uTurnCurve;
uniform float uPitchCurve;
uniform float uSonarExcite;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vLocalPos;
out vec2 vUv;
out vec4 vDragonData;

void main() {
  vUv = uv;
  vDragonData = aDragonData;

  vec3 pos = position;
  vec3 norm = normal;

  float spineT = aDragonData.x;
  float combMask = aDragonData.y;
  float segParam = aDragonData.z;
  float partType = aDragonData.w;

  // 1. Articulated split tri-mandible flare during LUNGE_PURSUIT & STRIKE_FLASH
  if (partType > 1.5 && partType < 2.5) {
    float jawOpen = clamp(uLungeFactor * 0.85 + uStrikeFlash * 1.15 + uSonarExcite * 0.35, 0.0, 1.4);
    float tipMask = clamp(segParam, 0.0, 1.0);
    vec2 radial = pos.xy;
    float rLen = length(radial);
    vec2 rDir = rLen > 1e-4 ? (radial / rLen) : vec2(0.0, 1.0);
    pos.xy += rDir * (jawOpen * 0.048 * tipMask);
    pos.z -= jawOpen * 0.015 * tipMask;
  }

  // 2. Trailing abyssal lure filaments sway lazily in the slipstream
  if (partType > 2.5) {
    float lureT = clamp(segParam, 0.0, 1.0);
    float whipFreq = 3.6 + uSpeedNorm * 4.2 + uLungeFactor * 3.2;
    float sweep = lureT * lureT;
    pos.x += sin(uTime * whipFreq + uPhase - lureT * 6.0 + pos.y * 12.0) * 0.022 * sweep;
    pos.y += cos(uTime * (whipFreq * 0.82) + uPhase * 1.4 - lureT * 5.2) * 0.018 * sweep;
    pos.z += uLungeFactor * 0.032 * sweep;
  }

  // 3. Rippling iridescent ctenophore comb-fin rows (languid ~40% slower hypnotic metachronal wave!)
  if (combMask > 0.01) {
    float combFreq = 7.2 + uSpeedNorm * 5.8 + uLungeFactor * 7.8;
    float combWave = sin(uTime * combFreq + uPhase - spineT * 42.0);
    float combRipple = cos(uTime * (combFreq * 0.5) + uPhase - spineT * 22.0);
    float edgePow = combMask * combMask;
    pos.y += combWave * 0.014 * edgePow;
    pos.x += sign(pos.x + 1e-5) * combRipple * 0.009 * edgePow;
    norm = normalize(norm + vec3(0.0, combWave * 0.36 * combMask, combRipple * 0.16 * combMask) + vec3(0.0, 1e-5, 0.0));
  }

  // 4. Majestic deep serpentine spine-wave follow-through (~42% slower for 60m titanic mass!)
  float swimFreq = 2.4 + uSpeedNorm * 2.4 + uLungeFactor * 2.6 + uSonarExcite * 0.9;
  float spineEnv = smoothstep(0.04, 0.24, spineT) * (0.35 + 0.65 * spineT);
  float wavePhase = uTime * swimFreq + uPhase - spineT * 8.2;

  float slitherAmp = (0.042 + uLungeFactor * 0.024) * spineEnv;
  float dxSlither = sin(wavePhase) * slitherAmp;
  float dySlither = cos(wavePhase * 0.72 + 0.6) * (0.018 + uLungeFactor * 0.012) * spineEnv;

  // Physical turn & pitch follow-through so the 60m predator bends smoothly into high-G banked dives!
  float curveWeight = spineT * spineT;
  float dxCurve = uTurnCurve * curveWeight * 0.24;
  float dyCurve = uPitchCurve * curveWeight * 0.16;

  pos.x += dxSlither + dxCurve;
  pos.y += dySlither + dyCurve;

  // Rotate normal smoothly along the bent spine tangent
  float dDxDs = -cos(wavePhase) * slitherAmp * 8.8 + uTurnCurve * spineT * 0.48;
  float dDyDs = sin(wavePhase * 0.72 + 0.6) * 0.016 * 6.3 + uPitchCurve * spineT * 0.32;
  norm = normalize(vec3(norm.x - norm.z * dDxDs * 0.35, norm.y - norm.z * dDyDs * 0.35, norm.z + norm.x * dDxDs * 0.35) + vec3(0.0, 1e-5, 0.0));

  vLocalPos = pos;

  vec4 worldPos = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPos.xyz;
  vec3 wNorm = mat3(modelMatrix) * norm;
  float nLenSq = dot(wNorm, wNorm);
  vWorldNormal = nLenSq > 1e-10 ? wNorm * inversesqrt(nLenSq) : vec3(0.0, 1.0, 0.0);

  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const COMB_DRAGON_FRAG = /* glsl */ `
${COMMON_HP_FRAG_HEADER}

uniform float uSpeedNorm;
uniform float uLungeFactor;
uniform float uStrikeFlash;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vLocalPos;
in vec2 vUv;
in vec4 vDragonData;

layout(location = 0) out vec4 fragColor;

void main() {
  vec3 V = safeNorm(cameraPosition - vWorldPos);
  vec3 geoN = safeNorm(vWorldNormal);
  if (!gl_FrontFacing) geoN = -geoN;
  vec3 L = safeNorm(uSunDir);

  float spineT = vDragonData.x;
  float combMask = vDragonData.y;
  float segParam = vDragonData.z;
  float partType = vDragonData.w;

  // Photoreal organic chitin micro-texture (unconditional sampling + dFdx/dFdy in uniform control flow)
  vec2 chitinUv = vUv * vec2(2.6, 10.0) + vec2(uVariant * 0.53, uVariant * 0.37);
  vec3 chitinAlbTex = texture(uChitinAlbedo, chitinUv).rgb;
  vec3 chitinNormTex = texture(uChitinNormal, chitinUv).rgb;
  float chitinRoughTex = clamp(texture(uChitinRoughness, chitinUv).r, 0.10, 0.96);

  float armorMask = partType < 0.5
    ? 1.0
    : (partType < 1.5 ? (1.0 - combMask) * 0.42 : (partType < 2.5 ? 0.72 : 0.0));

  vec3 N = perturbNormalMicro(geoN, vWorldPos, chitinUv, chitinNormTex, 0.42 * armorMask);
  // Subtle damp clearcoat layer partially smooths over underlying chitin micro-striations
  vec3 Ncoat = safeNorm(mix(geoN, N, 0.32));

  float NdotV = clamp(dot(N, V), 0.001, 1.0);
  float fresnel = safePow(1.0 - NdotV, 3.2);
  float rimSoft = safePow(1.0 - NdotV, 2.0);
  float NdotL = max(dot(N, L), 0.0);
  vec3 H = safeNorm(L + V);
  float stormDim = 1.0 - uStormIntensity * 0.22;

  // Wet armored abyssal obsidian-chitin carapace with subtle micro-veining & biome iridescence
  float chitinGrain = noise3D(vLocalPos * 28.0 + vec3(uVariant * 7.3));
  vec3 carapaceCol = mix(vec3(0.012, 0.014, 0.028), vec3(0.036, 0.040, 0.072), chitinGrain);
  carapaceCol = mix(carapaceCol, carapaceCol + uAccentColor * 0.045, 0.65);
  vec3 chitinTint = mix(chitinAlbTex, carapaceCol + chitinAlbTex * 0.45, 0.45);
  carapaceCol = mix(carapaceCol, chitinTint, 0.28 * armorMask);

  // Overlapping segment grooves (14 chitinous plates with glowing inter-segment pleural plasma seams!)
  float segCoord = fract(spineT * 14.0);
  float seamMask = (1.0 - smoothstep(0.0, 0.14, segCoord)) + smoothstep(0.88, 1.0, segCoord);
  seamMask = clamp(seamMask, 0.0, 1.0) * (partType < 0.5 ? 1.0 : 0.0);

  // Roughness-driven wet chitin specular & clearcoat sky reflection
  float chitinGloss = mix(0.55, 1.0 - chitinRoughTex, armorMask);
  float specBroad = safePow(max(dot(N, H), 0.0), mix(26.0, 62.0, chitinGloss)) * mix(0.28, 0.54, chitinGloss);
  float specCoat = safePow(max(dot(Ncoat, H), 0.0), mix(120.0, 230.0, chitinGloss)) * mix(0.75, 1.75, safePow(chitinGloss, 1.15));
  vec3 R = reflect(-V, Ncoat);
  float reflUp = R.y * 0.5 + 0.5;
  vec3 envRefl = mix(uAmbientBottom * 0.25, mix(uSkyHorizon * 0.45, uSkyZenith * 0.55, smoothstep(0.4, 0.9, reflUp)), reflUp);

  vec3 litBody = carapaceCol * (uSunColor * (NdotL * 0.32 + 0.05) * stormDim + mix(uAmbientBottom * 0.35, uAmbientTop * 0.55, N.y * 0.5 + 0.5))
               + uSunColor * (specBroad + specCoat) * (0.28 + 0.72 * fresnel) * stormDim
               + envRefl * (0.04 + 0.44 * fresnel) * mix(0.62, 1.24, chitinGloss);

  // Biome-adapted apex predator plasma hue (emerald in Phosphine/Aurora, crimson in Squall/Cyclone, violet-cyan in Obsidian!)
  vec3 apexPrimary = mix(vec3(0.18, 1.55, 2.20), uAccentColor * 2.10, 0.72);
  apexPrimary = mix(apexPrimary, uAuroraColorA * 2.15, uAuroraStrength * 0.55);
  vec3 apexHot = mix(apexPrimary, vec3(2.85, 2.55, 3.10), 0.45 + 0.35 * uStrikeFlash);

  float sonarWave = evalSonarWave(vWorldPos);
  float huntHeat = clamp(0.28 + uLungeFactor * 1.35 + uStrikeFlash * 1.85, 0.2, 2.8);
  float bioScale = 0.85 + uBiolumMult * 0.42 + uAuroraStrength * 0.28;

  // Rippling Iridescent Ctenophore Comb-Fin Rows: hypnotic metachronal rainbow diffraction bands
  vec3 combEmission = vec3(0.0);
  if (combMask > 0.01) {
    float combRows = 0.5 + 0.5 * sin(spineT * 155.0 - uTime * (8.0 + uLungeFactor * 9.5));
    float diffractionWave = spineT * 4.5 - uTime * (1.1 + uLungeFactor * 1.8) + (1.0 - NdotV) * 1.8 + uVariant;
    vec3 ctenoRainbow = iridescentSpectrum(diffractionWave);
    vec3 ctenoCol = mix(ctenoRainbow * 1.85, apexPrimary * 1.25, 0.32 + uLungeFactor * 0.30);
    float edgePow = safePow(clamp(combMask, 0.0, 1.0), 1.45);
    float combPulse = 0.45 + 0.55 * safePow(combRows, 1.8);
    combEmission = ctenoCol * edgePow * combPulse * (0.85 + huntHeat * 1.25) * bioScale;
  }

  // Inter-segment pleural energy veins coursing head-to-tail during lunge pursuit
  float spineCharge = 0.5 + 0.5 * sin(spineT * 20.0 - uTime * (3.2 + uLungeFactor * 7.2) + uPhase);
  vec3 seamGlow = mix(apexPrimary, apexHot, safePow(spineCharge, 2.4))
                * seamMask * (0.35 + uLungeFactor * 1.65 + uStrikeFlash * 2.4) * bioScale;

  // Split tri-mandible venomous edge glow + blazing abyssal lure bulbs & pharynx core!
  vec3 headEmission = vec3(0.0);
  if (partType > 1.5 && partType < 2.5) {
    float tipEdge = smoothstep(0.25, 1.0, clamp(segParam, 0.0, 1.0));
    headEmission = mix(apexPrimary, apexHot, tipEdge) * (tipEdge * 0.95 + fresnel * 0.65) * (0.75 + huntHeat * 1.35) * bioScale;
  } else if (partType > 2.5) {
    // Abyssal lure filaments + terminal blazing photophore bulbs + inner pharynx
    float bulb = smoothstep(0.68, 0.98, clamp(segParam, 0.0, 1.0));
    float lureWave = 0.68 + 0.32 * sin(uTime * 4.2 + uPhase + segParam * 8.0);
    headEmission = mix(apexPrimary * 1.35, vec3(2.8, 2.9, 3.2), bulb * 0.72) * (0.65 + bulb * 2.8) * lureWave * (0.85 + huntHeat * 0.95);
  }

  // Sonar camouflage reveal flare: electric diagnostic contour sweeps over the entire predator!
  float sonarReveal = clamp(sonarWave * 1.65 + uSonarExcite * 0.95, 0.0, 1.9);
  float contourGrid = smoothstep(0.65, 0.96, abs(sin(spineT * 75.0 - uTime * 8.0)));
  vec3 sonarGlow = vec3(0.28, 2.25, 2.85) * sonarReveal * (rimSoft * 1.35 + contourGrid * 0.85 + seamMask * 1.15);

  // Strike-flash full-body bio-electric surge
  vec3 strikeGlow = apexHot * uStrikeFlash * (0.75 + fresnel * 1.85 + combMask * 1.5);

  vec3 boltDiff, boltSpec;
  evalLightning(vWorldPos, N, V, 110.0, 1.15, boltDiff, boltSpec);

  vec3 color = litBody
             + carapaceCol * boltDiff
             + boltSpec
             + evalSunBacklitRim(N, V, L, fresnel, stormDim, 0.82)
             + evalAuroraBounce(vWorldPos, N, V, 0.75)
             + evalCrystalSheen(vLocalPos, N, V, L, 0.85)
             + combEmission
             + seamGlow
             + headEmission
             + sonarGlow
             + strikeGlow;

  color = applyAerialDissolve(color, vWorldPos, V, 0.58, uBiomePresence);
  fragColor = vec4(sanitizeHdr(color), 1.0);
}
`;

// ============================================================================
// 3. APEX PREDATOR B — RAZOR STORM-SHRIKES (TWIN-CRESCENT-WING PACK HUNTERS)
//    Razor-crescent chitinous-translucent wingblades + strobing flank patterns
//    + high-speed aerodynamic wing-sweep flex during 140 m/s pack dives!
// ============================================================================

export const STORM_SHRIKE_VERT = /* glsl */ `
precision highp float;

// x: wingSpan (0 spine -> 1 outer razor wingtip)
// y: chordT (0 leading razor edge -> 1 trailing edge / tail scythe)
// z: partMask (0 armored spine/leading-edge, 0.5 translucent crescent wingblade, 1.0 optic/crest/flank strobe)
in vec3 aShrikeData;

uniform float uTime;
uniform float uPhase;
uniform float uSpeedNorm;
uniform float uLungeFactor;
uniform float uStrikeFlash;
uniform float uBankAngle;
uniform float uSonarExcite;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vLocalPos;
out vec2 vUv;
out vec3 vShrikeData;

void main() {
  vUv = uv;
  vShrikeData = aShrikeData;

  vec3 pos = position;
  vec3 norm = normal;

  float span = aShrikeData.x;
  float chordT = aShrikeData.y;

  // High-G aerodynamic sweep-tuck when diving at 140 m/s (razor wings pull taut & sweep back!)
  float spanPow = span * span;
  pos.z += uLungeFactor * 0.34 * spanPow;
  pos.x *= 1.0 - uLungeFactor * 0.14 * spanPow;

  // Graceful weighty soaring wingstroke during cruise/stalk -> taut sweeping aero-hum during falcon stoop!
  float strokeFreq = mix(2.6, 6.8, uLungeFactor) + uSpeedNorm * 1.2;
  float strokeAmp = mix(0.22, 0.048, uLungeFactor);
  float wingWave = sin(uTime * strokeFreq + uPhase - span * 2.4 - chordT * 1.1);
  pos.y += wingWave * strokeAmp * spanPow;

  // Subtle trailing edge aero-flutter & bank-roll asymmetric wing-twist (aileron deflection!)
  float twist = uBankAngle * 0.11 * sign(pos.x) * span * (chordT - 0.35);
  pos.y += twist;

  // Perturb normal for dynamic wingbeat lighting glint
  float dYdx = cos(uTime * strokeFreq + uPhase - span * 2.4) * strokeAmp * 1.6 * sign(pos.x) * span;
  norm = normalize(vec3(norm.x - dYdx, norm.y, norm.z) + vec3(0.0, 1e-5, 0.0));

  vLocalPos = pos;

  vec4 worldPos = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPos.xyz;
  vec3 wNorm = mat3(modelMatrix) * norm;
  float nLenSq = dot(wNorm, wNorm);
  vWorldNormal = nLenSq > 1e-10 ? wNorm * inversesqrt(nLenSq) : vec3(0.0, 1.0, 0.0);

  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const STORM_SHRIKE_FRAG = /* glsl */ `
${COMMON_HP_FRAG_HEADER}

uniform float uSpeedNorm;
uniform float uLungeFactor;
uniform float uStrikeFlash;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vLocalPos;
in vec2 vUv;
in vec3 vShrikeData;

layout(location = 0) out vec4 fragColor;

void main() {
  vec3 V = safeNorm(cameraPosition - vWorldPos);
  vec3 geoN = safeNorm(vWorldNormal);
  if (!gl_FrontFacing) geoN = -geoN;
  vec3 L = safeNorm(uSunDir);

  float span = vShrikeData.x;
  float chordT = vShrikeData.y;
  float partMask = vShrikeData.z;

  // Chitinous-metallic obsidian leading edge transitioning into razor-translucent iridescent wingblades
  float bladeMask = smoothstep(0.18, 0.72, partMask) * (1.0 - smoothstep(0.75, 0.95, partMask));
  float opticMask = smoothstep(0.78, 0.98, partMask);

  // Photoreal chitin micro-striations & wet roughness variation (uniform control flow for texture/dFdx/dFdy)
  vec2 chitinUv = vUv * vec2(3.2, 2.8) + vec2(uVariant * 0.41, uVariant * 0.29);
  vec3 chitinAlbTex = texture(uChitinAlbedo, chitinUv).rgb;
  vec3 chitinNormTex = texture(uChitinNormal, chitinUv).rgb;
  float chitinRoughTex = clamp(texture(uChitinRoughness, chitinUv).r, 0.10, 0.96);

  float normStrength = mix(0.42, 0.22, bladeMask) * (1.0 - opticMask * 0.75);
  vec3 N = perturbNormalMicro(geoN, vWorldPos, chitinUv, chitinNormTex, normStrength);

  float NdotV = clamp(dot(N, V), 0.001, 1.0);
  float fresnel = safePow(1.0 - NdotV, 2.8);
  float NdotL = dot(N, L);
  float wrapDiff = clamp((NdotL + 0.25) / 1.25, 0.0, 1.0);
  vec3 H = safeNorm(L + V);
  float stormDim = 1.0 - uStormIntensity * 0.20;

  vec3 armorBase = mix(vec3(0.024, 0.032, 0.056), vec3(0.058, 0.044, 0.082), uVariant);
  armorBase = mix(armorBase, armorBase * 0.45 + chitinAlbTex * 0.65, 0.28);

  vec3 wingMembrane = mix(vec3(0.08, 0.22, 0.34), uAccentColor * 0.58, 0.62);
  wingMembrane = mix(wingMembrane, wingMembrane * clamp(vec3(0.72) + chitinAlbTex * 7.5, vec3(0.55), vec3(1.45)), 0.18);

  vec3 iridEdge = iridescentSpectrum((1.0 - NdotV) * 1.8 + span * 1.4 + uTime * 0.25 + uVariant);
  vec3 albedo = mix(armorBase, mix(wingMembrane, iridEdge * 0.45, 0.38 + uIridescence * 0.35), bladeMask);

  float chitinGloss = 1.0 - chitinRoughTex;
  float specSharp = safePow(max(dot(N, H), 0.0), mix(72.0, 165.0, chitinGloss)) * mix(0.65, 1.48, chitinGloss);
  float specBroad = safePow(max(dot(N, H), 0.0), mix(22.0, 48.0, chitinGloss)) * mix(0.24, 0.44, chitinGloss);

  // Sunlit backlit membrane subsurface scattering across translucent crescent wingblades
  vec3 backDir = safeNorm(L + N * 0.45);
  float backScatter = safePow(clamp(dot(V, -backDir), 0.0, 1.0), 2.6);
  vec3 wingSSS = mix(uAccentColor, vec3(0.95, 1.15, 1.35), 0.35) * uSunColor * backScatter * bladeMask * 0.28 * stormDim;

  vec3 litBody = albedo * (uSunColor * wrapDiff * 0.28 * stormDim + mix(uAmbientBottom * 0.38, uAmbientTop * 0.58, N.y * 0.5 + 0.5))
               + uSunColor * (specSharp + specBroad) * (0.3 + 0.7 * fresnel) * stormDim
               + wingSSS;

  // Strobing predatory flank & razor-wingtip chevrons (hypnotic oceanic hunting cadence)
  float strobeFreq = 4.0 + uSpeedNorm * 3.5 + uLungeFactor * 8.5;
  float chevronWave = sin(span * 24.0 - chordT * 9.5 - uTime * strobeFreq + uPhase);
  float chevronBand = safePow(clamp(chevronWave * 0.5 + 0.5, 0.0, 1.0), 3.6);
  float razorTipMask = smoothstep(0.62, 1.0, span) + (1.0 - smoothstep(0.0, 0.14, chordT)) * smoothstep(0.25, 0.85, span);
  razorTipMask = clamp(razorTipMask, 0.0, 1.2);

  // Biome-responsive predatory strobe hue (ice-cyan/diamond, crimson-gold cyclone, rose-gold pearl, azure-amber!)
  vec3 strobeBase = mix(vec3(0.22, 1.65, 2.35), uAccentColor * 2.25, 0.72);
  strobeBase = mix(strobeBase, iridEdge * 2.20, uIridescence * 0.45 + uDiamondRain * 0.35);
  vec3 strobeHot = mix(strobeBase, vec3(2.9, 2.7, 3.2), 0.52);

  float bioScale = 0.82 + uBiolumMult * 0.42 + uAuroraStrength * 0.25;
  float huntDrive = 0.45 + uLungeFactor * 1.65 + uStrikeFlash * 2.2;

  vec3 flankStrobe = mix(strobeBase, strobeHot, chevronBand)
                   * (chevronBand * (0.48 + bladeMask * 0.95) + razorTipMask * 0.68 + fresnel * 0.42)
                   * huntDrive * bioScale;

  vec3 opticGlow = mix(strobeHot, vec3(3.1, 2.6, 1.8), 0.4) * opticMask * (1.35 + huntDrive * 1.45);

  // Sonar camouflage reveal flash
  float sonarWave = evalSonarWave(vWorldPos);
  float sonarReveal = clamp(sonarWave * 1.65 + uSonarExcite * 0.95, 0.0, 1.9);
  vec3 sonarGlow = vec3(0.32, 2.35, 2.95) * sonarReveal * (fresnel * 1.45 + razorTipMask * 1.15 + chevronBand * 0.85);

  vec3 boltDiff, boltSpec;
  evalLightning(vWorldPos, N, V, 86.0, 0.85, boltDiff, boltSpec);

  vec3 color = litBody
             + albedo * boltDiff
             + boltSpec
             + evalSunBacklitRim(N, V, L, fresnel, stormDim, 0.95 + bladeMask * 0.45)
             + evalAuroraBounce(vWorldPos, N, V, 0.65)
             + evalCrystalSheen(vLocalPos, N, V, L, 1.10)
             + flankStrobe
             + opticGlow
             + sonarGlow;

  color = applyAerialDissolve(color, vWorldPos, V, 0.54, uBiomePresence);
  fragColor = vec4(sanitizeHdr(color), 1.0);
}
`;

// ============================================================================
// 4. ADDITIVE HDR PLASMA SLIPSTREAM & WINGTIP IONIZED VAPOR RIBBONS
//    (AdditiveBlending, premultipliedAlpha: true, depthWrite: false, a = 0.0)
// ============================================================================

export const PLASMA_TRAIL_VERT = /* glsl */ `
precision highp float;

// x: trailT (0 fresh behind predator -> 1 dissolved tip)
// y: across (-1..+1 across ribbon width)
// z: energy (0..2.2 packs lunge ignition / strike surge)
// w: hueSeed (0..1)
in vec4 aTrailData;

out vec4 vTrailData;
out vec3 vWorldPos;

void main() {
  vTrailData = aTrailData;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const PLASMA_TRAIL_FRAG = /* glsl */ `
${COMMON_HP_FRAG_HEADER}

uniform float uTrailStyle; // 0.0 = Comb-Dragon Plasma Slipstream, 1.0 = Storm-Shrike Wingtip Ionized Ribbon

in vec4 vTrailData;
in vec3 vWorldPos;

layout(location = 0) out vec4 fragColor;

void main() {
  float trailT = clamp(vTrailData.x, 0.0, 1.0);
  float across = abs(vTrailData.y);
  float energy = vTrailData.z;
  float hueSeed = vTrailData.w;

  float presence = clamp(uBiomePresence * uScaleFade, 0.0, 1.0);
  if (energy * presence < 0.015) discard;

  // Tapered ribbon longitudinal envelope (soft birth right behind body -> silky trailing fadeout)
  float lengthEnv = smoothstep(0.0, 0.07, trailT) * safePow(1.0 - trailT, uTrailStyle < 0.5 ? 1.55 : 1.75);

  // Cross-section core + ionized plasma halo
  float coreExp = uTrailStyle < 0.5 ? 3.2 : 4.2;
  float core = safePow(clamp(1.0 - across, 0.0, 1.0), coreExp);
  float halo = exp(-across * across * (uTrailStyle < 0.5 ? 4.2 : 6.0)) * 0.48;

  // Animated plasma filaments & ionized shock rings streaming smoothly along the wake
  float flowNoise = noise3D(vec3(trailT * 12.0 - uTime * 4.2, across * 3.2, hueSeed * 19.0 + uTime * 0.85));
  float shockRings = uTrailStyle < 0.5
    ? (0.72 + 0.28 * safePow(0.5 + 0.5 * sin(trailT * 30.0 - uTime * 8.8 + hueSeed * 6.28), 3.0))
    : (0.80 + 0.20 * sin(trailT * 42.0 - uTime * 11.0 + hueSeed * 9.0));

  float wispBreakup = mix(0.65, 1.15, flowNoise) * shockRings;

  // Photoreal aerodynamic condensation wake + subtle organic deep-sea bioluminescence (never neon laser jet!)
  vec3 irid = iridescentSpectrum(trailT * 1.5 - uTime * 0.65 + hueSeed);
  vec3 baseHue = uTrailStyle < 0.5
    ? mix(vec3(0.45, 0.78, 1.05), uAccentColor * 1.15, 0.64)
    : mix(vec3(0.72, 0.86, 1.08), uAccentColor * 1.22, 0.58);
  baseHue = mix(baseHue, uAuroraColorA * 1.15, uAuroraStrength * 0.35);
  baseHue = mix(baseHue, irid * 1.18, (uIridescence * 0.28 + uDiamondRain * 0.28) * (0.4 + 0.6 * uTrailStyle));

  float sonarWave = evalSonarWave(vWorldPos);
  vec3 hotCoreCol = mix(baseHue, vec3(1.55, 1.62, 1.78), core * clamp(0.28 + energy * 0.30, 0.0, 0.65));
  hotCoreCol = mix(hotCoreCol, vec3(0.42, 1.48, 1.85), clamp(sonarWave * 0.65, 0.0, 1.0));

  float dist = length(vWorldPos - cameraPosition);
  float distFade = exp(-dist * (0.00052 + uHazeAmount * 0.00038));

  float intensity = (core + halo) * lengthEnv * wispBreakup * energy * presence * distFade
                  * (0.36 + uBiolumMult * 0.18 + sonarWave * 0.85);

  // Additive premultiplied HDR output (a = 0.0 -> zero cloud/sky darkening in HDRPipeline!)
  fragColor = vec4(sanitizeHdr(hotCoreCol * intensity), 0.0);
}
`;

// ============================================================================
// 5. SUBTLE BIOLOGICAL BIO-STATIC SHIMMER (ON PREDATOR INTERCEPT < 18m)
//    Whisper-delicate organic spark filaments + curl-broken dinoflagellate veil
//    (AdditiveBlending, premultipliedAlpha: true, depthWrite: false, a = 0.0, HDR <= 1.35)
// ============================================================================

export const STUN_FLASH_VERT = /* glsl */ `
precision highp float;

// x: arcT (0 root -> 1 delicate tip, or 0..1 ribbon length for veil)
// y: across (-1..+1 across filament/veil width)
// z: partType (0.0 = thin organic bio-static filament, 1.0 = gossamer bioluminescent veil)
// w: seed (0..1 per-element phase)
in vec4 aFlashData;

uniform float uTime;
uniform float uLife; // 0.0 birth -> 1.0 dissolved

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vLocalPos;
out vec4 vFlashData;

void main() {
  vFlashData = aFlashData;
  vec3 pos = position;

  float arcT = aFlashData.x;
  float partType = aFlashData.z;
  float seed = aFlashData.w;

  if (partType < 0.5) {
    // Organic tendrils unfurl gently outward with delicate neural-static micro-quiver
    float unfurl = smoothstep(0.0, 0.28, uLife) * 0.35 + 0.65;
    float quiverEnv = sin(clamp(arcT, 0.0, 1.0) * 3.14159265);
    float q1 = sin(arcT * 10.0 - uTime * 7.5 + seed * 43.1);
    float q2 = cos(arcT * 8.0 + uTime * 6.2 - seed * 29.7);
    pos *= unfurl;
    pos.x += q1 * 0.038 * quiverEnv;
    pos.y += q2 * 0.034 * quiverEnv + uLife * 0.08;
    pos.z += sin(arcT * 8.5 + uTime * 5.5 + seed * 19.3) * 0.034 * quiverEnv;
  } else {
    // Gossamer bioluminescent drift veil billows slowly outward as it dissipates
    float billow = 0.72 + uLife * 0.48;
    float drift = sin(uTime * 2.4 + seed * 31.7 + arcT * 4.5) * 0.055;
    pos = pos * billow + vec3(drift, uLife * 0.09, cos(uTime * 2.1 + seed * 23.1) * 0.055);
  }

  vLocalPos = pos;

  vec4 worldPos = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPos.xyz;
  vec3 wNorm = mat3(modelMatrix) * normal;
  float nLenSq = dot(wNorm, wNorm);
  vWorldNormal = nLenSq > 1e-10 ? wNorm * inversesqrt(nLenSq) : vec3(0.0, 1.0, 0.0);

  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const STUN_FLASH_FRAG = /* glsl */ `
${COMMON_HP_FRAG_HEADER}

uniform float uLife;      // 0..1 progress over ~0.58s
uniform float uIntensity; // subtle biological shimmer multiplier (0.38..0.68)
uniform vec3 uFlashColor;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vLocalPos;
in vec4 vFlashData;

layout(location = 0) out vec4 fragColor;

void main() {
  if (uLife >= 0.995 || uIntensity <= 0.005) discard;

  vec3 V = safeNorm(cameraPosition - vWorldPos);
  vec3 N = safeNorm(vWorldNormal);

  float arcT = clamp(vFlashData.x, 0.0, 1.0);
  float across = abs(vFlashData.y);
  float partType = vFlashData.z;
  float seed = vFlashData.w;

  // Soft birth ramp + graceful organic fade-out (never a harsh strobe flash)
  float lifeEnv = smoothstep(0.0, 0.14, uLife) * safePow(1.0 - uLife, 1.75);
  float dist = length(vWorldPos - cameraPosition);
  float distFade = exp(-dist * 0.00065);

  // Rich biome/prey bioluminescent tint + subtle chromatic thin-film shimmer (no flat white blowout!)
  vec3 irid = iridescentSpectrum(arcT * 0.85 + seed * 1.7 + uTime * 0.35);
  vec3 bioTint = mix(uFlashColor, irid * 0.85 + uFlashColor * 0.35, 0.34);

  vec3 emission = vec3(0.0);

  if (partType < 0.5) {
    // Whisper-thin flickering organic bio-static spark filaments
    float crossProfile = safePow(clamp(1.0 - across, 0.0, 1.0), 3.4);
    float endTaper = smoothstep(0.0, 0.16, arcT) * (1.0 - smoothstep(0.68, 1.0, arcT));

    // Delicate bio-electric impulse traveling gently outward along each neural tendril
    float waveCenter = 0.12 + uLife * 0.92;
    float dWave = (arcT - waveCenter) / 0.28;
    float travelPulse = exp(-(dWave * dWave));

    // Fine shimmering dinoflagellate micro-sparks & calm organic flicker per tendril
    float sparkNoise = noise3D(vec3(arcT * 14.0 - uTime * 4.8, seed * 37.0, uLife * 3.5));
    float beads = smoothstep(0.38, 0.88, sparkNoise);
    float flicker = 0.60 + 0.40 * sin(uTime * (8.5 + seed * 8.0) + seed * 62.83);

    float filEnergy = crossProfile * endTaper * (0.28 + travelPulse * 0.85 + beads * 0.65) * flicker * lifeEnv * uIntensity * 1.45;
    vec3 filCol = mix(bioTint * 1.15, bioTint * 1.55 + vec3(0.18, 0.22, 0.26), beads * travelPulse * 0.45);
    emission = filCol * filEnergy;
  } else {
    // Very faint curl-noise-broken gossamer bioluminescent dust veil (zero solid sphere or rings!)
    float edgeSoft = sin(arcT * 3.14159265) * clamp(1.0 - across * across, 0.0, 1.0);
    float viewSoft = safePow(clamp(abs(dot(N, V)), 0.0, 1.0), 1.45);

    vec3 p = vLocalPos * 4.2 + vec3(uTime * 0.55 + seed * 11.3, -uTime * 0.35, seed * 7.1);
    vec3 curlWarp = vec3(
      noise3D(p + vec3(2.3, 0.0, 1.1)) - 0.5,
      noise3D(p + vec3(0.0, 3.7, 2.9)) - 0.5,
      noise3D(p + vec3(1.7, 2.1, 4.3)) - 0.5
    );
    float wispA = noise3D(p * 1.45 + curlWarp * 1.65);
    float wispB = noise3D(p * 3.2 - curlWarp * 1.2);
    float gossamer = smoothstep(0.46, 0.84, wispA * 0.68 + wispB * 0.32);

    float veilEnergy = gossamer * edgeSoft * viewSoft * lifeEnv * uIntensity * 0.36;
    emission = bioTint * veilEnergy;
  }

  // Strictly cap HDR <= 1.35 so bio-static shimmer stays refined, translucent & colorful — never white blowout!
  vec3 finalCol = clamp(sanitizeHdr(emission * distFade), vec3(0.0), vec3(1.35));
  if (max(finalCol.r, max(finalCol.g, finalCol.b)) < 0.004) discard;

  fragColor = vec4(finalCol, 0.0);
}
`;
