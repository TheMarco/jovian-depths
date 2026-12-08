/**
 * Custom WebGL2 / GLSL3 HDR Shaders for the Procedural Jovian Ecosystem (V3 Alien Biome-Endemic Edition)
 * Calibrated for HalfFloat HDR + Dual-Kawase Bloom + Rec2020 AgX Filmic tone mapping + Cloud TAA.
 *
 * Archetypes (11 shader programs — 22 GLSL3 stages, Apple Metal NaN-safe pow() & clamped HDR outputs):
 *  1. Colossal Jovian Floaters (Classic, Cathedral Spire & Armored Ember-Bellows) + Swaying Tendrils
 *  2. Obsidian Storm Medusas (Classic & Twin-Lobed) + Fractal 3D Bio-Lightning Arcs
 *  3. Bioluminescent Sky-Mantas & Void-Jellies + Laminar Spore Wake Trails
 *  4. Abyssal Siphonophore Veil-Whales (220m+ undulating colonial ribbons)
 *  5. Aetheric Radiolarians (hollow geodesic crystal lattice cages + counter-rotating prismatic rings & nucleus)
 *  6. Cyclone Leviathan Kites (swept triple-finned living ember-sail airfoils with wingtip wake ribbons)
 *  7. Solar Crown-Anemones (hollow undulating torus halo-crowns with inward-beating cilia & anchor curtains)
 *  8. Curling Tendril Mist Wrap (grazing-faded premultiplied translucent mist collars)
 */

const COMMON_FRAG_HEADER = /* glsl */ `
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
uniform float uStormIntensity;
uniform float uBiolumMult;

// V2/V3 10-Biome Atmospheric Uniforms (gracefully defaulted if omitted)
uniform vec3 uAccentColor;
uniform vec3 uAuroraColorA;
uniform vec3 uAuroraColorB;
uniform float uAuroraStrength;
uniform float uIridescence;
uniform float uDiamondRain;
uniform float uRainDensity;
uniform float uSpriteStorm;
uniform float uWispCurl;
uniform float uFogBankDensity;

uniform vec4 uLightningPos[4];
uniform vec3 uLightningCol[4];

uniform vec3 uSonarOrigin;
uniform float uSonarRadius;
uniform float uSonarStrength;

uniform float uPhase;
uniform float uVariant;
uniform float uCallPulse;
uniform float uSonarExcite;
uniform float uScaleFade;

// Compact deterministic 3D value noise for organic marbling, curl mist & localized bio-electric arcs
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

float fbm3D(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise3D(p);
    p = p * 2.04 + vec3(13.1, 7.7, 5.3);
    a *= 0.5;
  }
  return v;
}

// Apple Metal NaN-safe power helper
float safePow(float base, float exponent) {
  return pow(max(1e-5, base), exponent);
}

// Clamp linear HDR output safely before HalfFloat MRT write (zero Inf/NaN speckles)
vec3 sanitizeOut(vec3 c) {
  return clamp(max(c, vec3(0.0)), vec3(0.0), vec3(32.0));
}

// Smooth curling wispy smoke-dissolve when a creature emerges/vanishes during gradual biome transitions
void checkSmokeDissolve(vec3 worldPos) {
  if (uScaleFade < 0.34) {
    float n = fbm3D(worldPos * 0.022 + vec3(uTime * 0.25, -uTime * 0.12, uPhase));
    float threshold = clamp(uScaleFade / 0.34, 0.0, 1.0);
    if (n > threshold * 1.06 - 0.03) discard;
  }
}

// Thin-film mother-of-pearl / prismatic crystal iridescence
vec3 thinFilmPalette(float phase) {
  return 0.52 + 0.48 * cos(6.28318 * (phase + vec3(0.0, 0.33, 0.67)));
}

// Screen-space derivative cotangent frame for robust tangent-space normal mapping without vertex tangents
vec3 perturbNormal(vec3 N, vec3 worldPos, vec2 uv, vec3 mapN, float strength) {
  vec3 dPosX = dFdx(worldPos);
  vec3 dPosY = dFdy(worldPos);
  vec2 dUvX = dFdx(uv);
  vec2 dUvY = dFdy(uv);

  vec3 r1 = cross(dPosY, N);
  vec3 r2 = cross(N, dPosX);
  float det = dot(dPosX, r1);
  if (abs(det) < 1e-8) return N;
  float invDet = sign(det) / max(abs(det), 1e-8);
  vec3 T = normalize((r1 * dUvX.x + r2 * dUvY.x) * invDet);
  vec3 B = normalize((r1 * dUvX.y + r2 * dUvY.y) * invDet);

  vec3 nLocal = mapN * 2.0 - 1.0;
  nLocal.xy *= strength;
  return normalize(T * nLocal.x + B * nLocal.y + N * max(0.08, nLocal.z));
}

// Evaluate dynamic HDR lightning contribution from up to 4 active superbolts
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
      vec3 H = normalize(L + V);
      float spec = safePow(max(dot(N, H), 0.0), specPow) * specScale;
      outDiff += uLightningCol[i] * (wrapNdotL * atten * 0.16);
      outSpec += uLightningCol[i] * (spec * atten * 0.45);
    }
  }
}

// Rippling overhead Jovian Aurora reflection across upper domes & wet glossy carapaces
vec3 evalAuroraBounce(vec3 worldPos, vec3 N, vec3 V, float intensityScale) {
  if (uAuroraStrength <= 0.01) return vec3(0.0);
  float upward = smoothstep(-0.15, 0.85, N.y);
  float rim = safePow(1.0 - max(dot(N, V), 0.0), 2.4);
  float curtainWave = 0.5 + 0.5 * sin(worldPos.x * 0.014 + worldPos.z * 0.011 + uTime * 0.85 + sin(worldPos.y * 0.02) * 1.5);
  float shimmer = 0.55 + 0.45 * sin(worldPos.x * 0.036 - uTime * 1.65 + worldPos.z * 0.022);
  vec3 auroraCol = mix(uAuroraColorA, uAuroraColorB, curtainWave);
  return auroraCol * (upward * 0.45 + rim * 0.72) * shimmer * uAuroraStrength * intensityScale;
}

// Frosty ice-crystal grazing rim sheen + pinpoint prismatic diamond sparkles
vec3 evalCrystalIridescence(vec3 localPos, vec3 N, vec3 V, vec3 L, float frostScale) {
  float effect = max(uIridescence, uDiamondRain);
  if (effect <= 0.01) return vec3(0.0);
  float NdotV = max(dot(N, V), 0.001);
  float fresnel = safePow(1.0 - NdotV, 3.2);
  vec3 irid = thinFilmPalette((1.0 - NdotV) * 1.65 + localPos.y * 0.85 + uTime * 0.08);
  vec3 frostRim = mix(vec3(0.55, 0.92, 1.15), irid, 0.55) * fresnel * (uIridescence * 0.34 + uDiamondRain * 0.42);

  vec3 sparkle = vec3(0.0);
  if (uDiamondRain > 0.05) {
    vec3 gp = localPos * 92.0;
    vec3 cell = floor(gp);
    vec3 f = fract(gp);
    float rnd = hash31(cell);
    vec3 center = vec3(
      0.22 + 0.56 * hash31(cell + vec3(1.7, 0.0, 0.0)),
      0.22 + 0.56 * hash31(cell + vec3(0.0, 3.1, 0.0)),
      0.22 + 0.56 * hash31(cell + vec3(0.0, 0.0, 5.3))
    );
    vec3 delta = f - center;
    float pinpoint = exp(-dot(delta, delta) * 38.0);
    float twinkle = safePow(0.5 + 0.5 * sin(uTime * 3.8 + rnd * 62.83 + dot(V, N) * 14.0), 8.0);
    float mask = smoothstep(0.84, 0.99, rnd) * pinpoint * (0.35 + 0.65 * max(dot(N, L), 0.0));
    sparkle = mix(vec3(1.5, 1.9, 2.4), irid * 2.3, 0.5) * mask * twinkle * uDiamondRain * 2.1;
  }
  return (frostRim + sparkle) * frostScale;
}

// Crisp chiaroscuro backlit golden/silver rim-scattering matching Cosmos & Villeneuve cloud cliffs!
vec3 evalChiaroscuroRim(vec3 N, vec3 V, vec3 L, float stormDim, float strength) {
  float NdotV = max(dot(N, V), 0.001);
  float grazing = safePow(1.0 - NdotV, 3.2);
  float sharpEdge = safePow(1.0 - NdotV, 5.2);
  // Strongest when backlit by sun OR skimming sunward crest
  float backAlign = smoothstep(-0.35, 0.95, dot(-V, L));
  float crestLit = smoothstep(-0.18, 0.72, dot(N, L));
  float rimDrive = (backAlign * 0.78 + crestLit * 0.58) * stormDim;
  vec3 sunRim = uSunColor * (grazing * 0.16 + sharpEdge * 0.34) * rimDrive;
  vec3 skySkim = uSkyHorizon * grazing * 0.10 * smoothstep(-0.3, 0.7, N.y);
  return (sunRim + skySkim) * strength;
}

// Fiery copper-crimson cyclone/squall underlighting + phosphine cavern upwelling
vec3 evalBiomeUnderlight(vec3 N, vec3 V, float strength) {
  float downMask = smoothstep(0.25, -0.82, N.y);
  float rim = safePow(1.0 - max(dot(N, V), 0.0), 2.5);
  float warmth = clamp((uAccentColor.r - uAccentColor.b) * 1.1 + uSpriteStorm * 0.75, 0.0, 1.35);
  vec3 fieryUp = uAccentColor * (0.22 * warmth + 0.14 * uSpriteStorm) * (downMask * 0.85 + rim * 0.45);
  vec3 bioUp = uAccentColor * max(0.0, uBiolumMult - 1.1) * 0.14 * downMask;
  return (fieryUp + bioUp) * strength;
}

// Compute live expanding 3D Sonar wave ring crossing this surface fragment (NaN-safe x*x Gaussian!)
float evalSonarWave(vec3 worldPos) {
  if (uSonarStrength <= 0.004) return 0.0;
  float d = length(worldPos - uSonarOrigin);
  float diff = (d - uSonarRadius) / 36.0;
  float shell = exp(-(diff * diff));
  float trail = exp(-max(0.0, uSonarRadius - d) * 0.014) * smoothstep(uSonarRadius + 18.0, uSonarRadius - 10.0, d);
  return (shell * 1.15 + trail * 0.30) * uSonarStrength;
}

// Physical wavelength-tinted aerial perspective matching V7 volumetric clouds + biome smoke dissolution
vec3 applyAerialIntegration(vec3 color, vec3 worldPos, vec3 viewDir, float strength) {
  float dist = length(worldPos - cameraPosition);
  float fogScale = (0.00028 + uHazeAmount * 0.00036 + max(0.0, uFogBankDensity - 0.8) * 0.00016) * strength;
  vec3 aerialBeta = vec3(0.84, 0.98, 1.24) * fogScale;
  vec3 aerialTrans = exp(-aerialBeta * dist);
  float wrapFade = 1.0 - smoothstep(0.10, 0.72, uScaleFade);
  float sunAlign = safePow(max(dot(-viewDir, uSunDir), 0.0), 5.0);
  vec3 hazeCol = mix(uFogColor * 0.60, uSkyHorizon * 0.56, 0.44)
               + uSunColor * sunAlign * 0.07
               + uAuroraColorA * uAuroraStrength * 0.035;
  vec3 veiled = color * aerialTrans + hazeCol * (vec3(1.0) - aerialTrans);
  return mix(veiled, hazeCol, clamp(wrapFade * 0.90, 0.0, 0.92));
}

// Animated 3D curling smoke/mist integration along lower descending creature tendrils & veils
vec3 applyTendrilSmokeWrap(vec3 color, vec3 worldPos, vec3 viewDir, float hangT) {
  float curlSpeed = 0.25 + uWispCurl * 0.35;
  vec3 smokeCoord = worldPos * 0.012 + vec3(uTime * curlSpeed, -uTime * 0.12, uTime * curlSpeed * 0.45);
  float wisp = fbm3D(smokeCoord);
  float smokeLayer = smoothstep(0.28, 0.96, hangT) * smoothstep(0.28, 0.78, wisp);
  float mistAmount = clamp(smokeLayer * (0.48 + uHazeAmount * 0.45 + uRainDensity * 0.25 + uFogBankDensity * 0.12), 0.0, 0.85);

  float sunAlign = safePow(max(dot(-viewDir, uSunDir), 0.0), 3.0);
  vec3 smokeTint = mix(uFogColor * 0.62, uAmbientBottom * 0.75 + uSkyHorizon * 0.32, 0.48)
                 + uSunColor * sunAlign * 0.10
                 + uAccentColor * (0.06 + uAuroraStrength * 0.10 + uSpriteStorm * 0.08);
  return mix(color, smokeTint, mistAmount);
}
`;

// ============================================================================
// 1. COLOSSAL JOVIAN FLOATERS (Classic, Cathedral Spire & Armored Ember-Bellows)
// ============================================================================

export const FLOATER_DOME_VERT = /* glsl */ `
precision highp float;

in vec3 aPartMask; // x: gillMask (0..1), y: crownRosette (0..1), z: oralRootMask (0..1)

uniform float uTime;
uniform float uPhase;
uniform float uCallPulse;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vLocalPos;
out vec2 vUv;
out vec3 vPartMask;

void main() {
  vUv = uv;
  vPartMask = aPartMask;

  vec3 pos = position;
  vec3 norm = normal;

  float t = uTime;
  float breathFreq = 0.28;
  float wavePhase = t * breathFreq + uPhase - pos.y * 1.75;
  float breath = sin(wavePhase);
  float callSwell = sin(uCallPulse * 3.14159265) * 0.04;

  float domeWeight = clamp(1.0 - aPartMask.x - aPartMask.z, 0.0, 1.0);
  float radialExpand = 1.0 + (breath * 0.028 + callSwell) * (0.45 + 0.55 * domeWeight);
  pos.xz *= radialExpand;
  pos.y += breath * 0.018 * domeWeight;

  if (aPartMask.x > 0.01) {
    float angle = atan(pos.z, pos.x);
    float gillRipple = sin(t * 0.50 + uPhase * 2.1 + angle * 6.0 - pos.y * 9.0);
    float gillFlutter = cos(t * 0.82 + uPhase + angle * 14.0) * 0.008;
    float radialBreath = 1.0 + (sin(t * 0.32 + uPhase - pos.y * 5.0) * 0.042 + gillFlutter) * aPartMask.x;
    pos.xz *= radialBreath;
    pos.y += gillRipple * 0.016 * aPartMask.x;
    norm = normalize(norm + vec3(cos(angle), 0.30, sin(angle)) * gillRipple * 0.10 * aPartMask.x);
  }

  if (aPartMask.z > 0.01) {
    float sway = aPartMask.z * aPartMask.z;
    pos.x += sin(t * 0.32 + uPhase + pos.y * 3.4) * 0.04 * sway;
    pos.z += cos(t * 0.26 + uPhase * 1.3 + pos.y * 3.0) * 0.04 * sway;
  }

  vLocalPos = pos;

  vec4 worldPos = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * norm);

  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const FLOATER_DOME_FRAG = /* glsl */ `
${COMMON_FRAG_HEADER}

uniform sampler2D uAlbedoMap;
uniform sampler2D uNormalMap;
uniform sampler2D uMembraneAlbedo;
uniform sampler2D uMembraneNormal;
uniform sampler2D uMembraneRoughness;
uniform float uFloaterStyle; // 0: classic Sagan, 1: tall Cathedral Spire, 2: Armored Ember-Bellows

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vLocalPos;
in vec2 vUv;
in vec3 vPartMask;

layout(location = 0) out vec4 fragColor;

void main() {
  checkSmokeDissolve(vWorldPos);

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 geoN = normalize(vWorldNormal);
  if (!gl_FrontFacing) geoN = -geoN;

  vec2 tiledUv = vUv * vec2(4.0, 3.0);
  vec3 texCyl = texture(uAlbedoMap, tiledUv).rgb;
  vec3 normCyl = texture(uNormalMap, tiledUv).rgb;

  vec2 capUv = vLocalPos.xz * 0.9 + 0.5;
  vec3 texCap = texture(uAlbedoMap, capUv).rgb;
  vec3 normCap = texture(uNormalMap, capUv).rgb;
  float capBlend = smoothstep(0.66, 0.88, vLocalPos.y);

  vec3 bioTex = mix(texCyl, texCap, capBlend);

  float normalStrength = mix(0.22, 0.38, vPartMask.x);
  vec3 nCyl = perturbNormal(geoN, vWorldPos, tiledUv, normCyl, normalStrength);
  vec3 nCap = perturbNormal(geoN, vWorldPos, capUv, normCap, normalStrength * 0.75);
  vec3 N = normalize(mix(nCyl, nCap, capBlend));

  // Subtle PATINA 1024² seamless organic membrane micro-texture (veined tissue + micro-normal + roughness)
  vec2 memUvCyl = vUv * vec2(10.5, 8.0);
  vec2 memUvCap = vLocalPos.xz * 2.4 + 0.5;
  vec3 memAlb = mix(texture(uMembraneAlbedo, memUvCyl).rgb, texture(uMembraneAlbedo, memUvCap).rgb, capBlend);
  vec3 memNrmCyl = texture(uMembraneNormal, memUvCyl).rgb;
  vec3 memNrmCap = texture(uMembraneNormal, memUvCap).rgb;
  float memRough = clamp(mix(texture(uMembraneRoughness, memUvCyl).r, texture(uMembraneRoughness, memUvCap).r, capBlend), 0.0, 1.0);
  vec3 nMemCyl = perturbNormal(N, vWorldPos, memUvCyl, memNrmCyl, mix(0.20, 0.28, vPartMask.x));
  vec3 nMemCap = perturbNormal(N, vWorldPos, memUvCap, memNrmCap, 0.18);
  N = normalize(mix(nMemCyl, nMemCap, capBlend));

  float angle = atan(vLocalPos.z, vLocalPos.x);
  vec3 nPos = vLocalPos * vec3(2.4, 1.15, 2.4) + vec3(uVariant * 11.3, 0.0, uVariant * 5.7);
  float flowWarp = (fbm3D(nPos) - 0.5) * 1.15;
  float streakBase = sin(angle * (7.0 + floor(uVariant * 4.0)) + flowWarp * 3.8 + vLocalPos.y * 0.65);
  float streakDetail = fbm3D(vec3(angle * 4.2 + flowWarp * 1.4, vLocalPos.y * 0.85, uVariant * 7.0));
  float paleBand = smoothstep(0.18, 0.72, streakBase * 0.52 + (streakDetail - 0.15) * 0.75);
  paleBand *= smoothstep(-0.42, 0.12, vLocalPos.y);

  // Morph skin palette per Floater sub-species (Classic Sagan vs Rose Cathedral Spire vs Armored Ember-Bellows)
  float isSpire = smoothstep(0.5, 1.0, uFloaterStyle) * (1.0 - smoothstep(1.2, 1.8, uFloaterStyle));
  float isEmber = smoothstep(1.3, 1.9, uFloaterStyle);

  vec3 skinShadow = mix(vec3(0.17, 0.072, 0.044), vec3(0.23, 0.092, 0.056), uVariant);
  vec3 skinMid = mix(vec3(0.46, 0.24, 0.14), vec3(0.54, 0.30, 0.17), fract(uVariant * 1.7));
  vec3 streakPale = mix(vec3(0.80, 0.64, 0.44), vec3(0.86, 0.68, 0.48), fract(uVariant * 2.3));

  // Cathedral Spire: pale champagne-rose alabaster streaks with plum-bronze creases
  skinMid = mix(skinMid, vec3(0.54, 0.34, 0.32), isSpire * 0.55);
  streakPale = mix(streakPale, vec3(0.88, 0.74, 0.68), isSpire * 0.55);

  // Armored Ember-Bellows: burnished dark volcanic-bronze carapace with glowing ember-sienna seams!
  skinShadow = mix(skinShadow, vec3(0.08, 0.025, 0.018), isEmber * 0.75);
  skinMid = mix(skinMid, vec3(0.26, 0.095, 0.048), isEmber * 0.75);
  streakPale = mix(streakPale, vec3(0.68, 0.32, 0.14), isEmber * 0.65);

  vec3 domeColor = mix(skinMid, streakPale, paleBand * 0.76);

  float lobeRib = 0.5 + 0.5 * cos(angle * mix(12.0, 16.0, isSpire));
  float waistShade = smoothstep(-0.02, -0.44, vLocalPos.y);
  domeColor = mix(domeColor, skinShadow, waistShade * (0.55 + 0.35 * (1.0 - lobeRib)));

  float bioMottle = dot(bioTex, vec3(0.42, 0.36, 0.22));
  domeColor *= (0.80 + bioMottle * 0.36);

  vec3 rosetteCol = vec3(0.085, 0.048, 0.036);
  domeColor = mix(domeColor, rosetteCol, vPartMask.y * 0.88);

  float gillCrease = 0.5 + 0.5 * cos(angle * 64.0);
  vec3 gillInner = vec3(0.14, 0.052, 0.036);
  vec3 gillEdge = mix(vec3(0.42, 0.20, 0.12), vec3(0.75, 0.30, 0.08), isEmber * 0.6);
  vec3 gillBase = mix(gillInner, gillEdge, 0.35 + 0.65 * gillCrease) * (0.78 + bioMottle * 0.42);

  vec3 albedo = mix(domeColor, gillBase, vPartMask.x * 0.92);
  albedo = mix(albedo, vec3(0.18, 0.072, 0.048) * (0.75 + bioMottle * 0.45), vPartMask.z * 0.90);
  // Restrained 0.24 micro-membrane veined albedo blend preserving Sagan ochre/terracotta/ember palette
  float memVein = dot(memAlb, vec3(0.36, 0.34, 0.30));
  albedo *= mix(vec3(1.0), mix(vec3(0.84, 0.81, 0.78), memAlb * 1.18, 0.75), 0.24);

  vec3 L = normalize(uSunDir);
  float NdotL = dot(N, L);
  float wrapDiff = clamp((NdotL + 0.18) / 1.18, 0.0, 1.0);
  float crispDiff = max(NdotL, 0.0);
  float stormDim = 1.0 - uStormIntensity * 0.36;

  vec3 directSun = uSunColor * (wrapDiff * 0.20 + crispDiff * 0.12) * stormDim;

  vec3 H = normalize(L + V);
  float NdotV = max(dot(N, V), 0.001);
  float fresnel = safePow(1.0 - NdotV, 3.6);
  float roughSpecMod = mix(1.36, 0.64, memRough);
  float sheenExp = mix(mix(13.0, 30.0, isEmber), mix(6.5, 16.0, isEmber), memRough);
  float softSheen = safePow(max(dot(N, H), 0.0), sheenExp) * (0.032 + isEmber * 0.08 + uDiamondRain * 0.045) * roughSpecMod * (1.0 - vPartMask.x * 0.65);
  vec3 sunSpec = uSunColor * softSheen * stormDim;

  // Grounded chiaroscuro shadow contrast (deep rich espresso-umber shadow hemisphere vs blazing sunlit crest!)
  float exoticTint = clamp(uAuroraStrength + uDiamondRain + uIridescence * 0.7 + uSpriteStorm, 0.0, 1.0);
  vec3 warmTopFill = mix(vec3(0.74, 0.60, 0.44), uAmbientTop, 0.50 + 0.50 * exoticTint);
  float upMask = N.y * 0.5 + 0.5;
  float shadowGround = mix(0.54, 1.0, smoothstep(-0.48, 0.38, NdotL));
  vec3 ambient = mix(uAmbientBottom * 0.42, warmTopFill * 0.46, upMask) * shadowGround;
  float ao = 1.0 - vPartMask.x * (0.38 + 0.24 * (1.0 - gillCrease)) - waistShade * 0.30;

  // Translucent Honey-Amber / Thermal SSS (extra luscious in Amber Abyssal Soup, Twilight Canyon & Ember-Bellows!)
  vec3 backLightDir = normalize(L + N * 0.48);
  float backScatter = safePow(clamp(dot(V, -backLightDir), 0.0, 1.0), 2.8);
  float thinness = clamp(0.20 + vPartMask.x * 0.55 + waistShade * 0.25 + fresnel * 0.35 + (1.0 - memRough) * 0.12 + (memVein - 0.5) * 0.08, 0.0, 1.0);
  vec3 sssTint = mix(vec3(1.25, 0.48, 0.12), uAccentColor * 1.15, exoticTint * 0.35);
  vec3 sunSSS = sssTint * uSunColor * backScatter * thinness * (0.18 + uHazeAmount * 0.10) * stormDim;

  float breathGlow = 0.74 + 0.26 * sin(uTime * 0.28 + uPhase - vLocalPos.y * 2.0);
  float bellowsSeam = isEmber * smoothstep(0.65, 0.98, 0.5 + 0.5 * sin(vLocalPos.y * 26.0));
  float internalMask = smoothstep(0.12, -0.58, vLocalPos.y) * (0.35 + 0.65 * lobeRib) + vPartMask.x * 0.38 + bellowsSeam * 0.65;
  vec3 thermalCore = mix(vec3(1.05, 0.38, 0.08), uAccentColor * 0.95, clamp(uAuroraStrength * 0.6 + max(0.0, uBiolumMult - 1.3) * 0.45, 0.0, 0.7))
                   * internalMask * breathGlow * (0.06 + isEmber * 0.22 + uBiolumMult * 0.06);

  vec3 rimLight = evalChiaroscuroRim(N, V, L, stormDim, 1.15);

  vec3 biomeAurora = evalAuroraBounce(vWorldPos, N, V, 0.52);
  vec3 biomeCrystal = evalCrystalIridescence(vLocalPos, N, V, L, 0.85);
  vec3 biomeUnder = evalBiomeUnderlight(N, V, 0.75 + vPartMask.x * 0.55);

  vec3 boltDiff, boltSpec;
  evalLightning(vWorldPos, N, V, 14.0, 0.08, boltDiff, boltSpec);

  float sonarWave = evalSonarWave(vWorldPos);
  float callRipple = uCallPulse * (0.5 + 0.5 * sin(vLocalPos.y * 10.0 - uTime * 2.4 + uPhase));
  float bioExcite = clamp(max(sonarWave * 1.25, max(uSonarExcite * 0.72, callRipple * 1.15)), 0.0, 1.45);

  float veinPattern = smoothstep(0.56, 0.86, bioTex.r * 0.65 + streakDetail * 0.45);
  float gillAlveoli = vPartMask.x * smoothstep(0.55, 0.96, gillCrease);
  float bioMask = clamp(gillAlveoli * 0.95 + veinPattern * (0.25 + waistShade * 0.55) + fresnel * 0.35, 0.0, 1.1);

  vec3 idleTint = mix(vec3(1.02, 0.64, 0.28), uAccentColor * 1.05, clamp(uAuroraStrength * 0.65 + max(0.0, uBiolumMult - 1.10) * 0.45, 0.0, 0.78));
  vec3 idleBioCol = idleTint * (0.028 + uBiolumMult * 0.068 + uAuroraStrength * 0.09) * (gillAlveoli * 0.88 + veinPattern * 0.24);
  float chromaWave = 0.5 + 0.5 * sin(vLocalPos.y * 7.5 + angle * 3.0 - uTime * 2.1);
  vec3 waveBioCol = mix(vec3(1.22, 0.74, 0.28), mix(vec3(0.24, 1.05, 1.38), uAccentColor * 1.25, 0.45), chromaWave);
  vec3 bioEmission = idleBioCol + waveBioCol * bioMask * bioExcite * (0.68 + uBiolumMult * 0.26);

  vec3 color = albedo * (directSun + ambient * ao + boltDiff)
             + sunSpec
             + boltSpec
             + sunSSS
             + thermalCore
             + rimLight
             + biomeAurora
             + biomeCrystal
             + biomeUnder
             + bioEmission;

  if (vPartMask.z > 0.05) {
    color = applyTendrilSmokeWrap(color, vWorldPos, V, vPartMask.z * 0.55);
  }
  color = applyAerialIntegration(color, vWorldPos, V, 0.82);
  fragColor = vec4(sanitizeOut(color), 1.0);
}
`;

// ============================================================================
// 2. FLOATER TRAILING SWAYING SIPHON TENDRILS
// ============================================================================

export const FLOATER_TENDRIL_VERT = /* glsl */ `
precision highp float;

in vec2 aTendrilData; // x: hangT (0 at bell -> 1 at tip), y: strandSeed (0..1)

uniform float uTime;
uniform float uPhase;
uniform float uStormIntensity;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec2 vTendrilData;

void main() {
  vTendrilData = aTendrilData;
  vec3 pos = position;

  float hang = aTendrilData.x;
  float seed = aTendrilData.y;
  float swayAmp = hang * hang;

  float windShear = 0.36 + uStormIntensity * 0.50;
  float t = uTime;
  float wave1 = sin(t * 0.34 + uPhase + seed * 6.283 - hang * 4.6);
  float wave2 = cos(t * 0.56 + uPhase * 1.7 + seed * 12.56 - hang * 7.8);

  pos.x += (wave1 * 0.20 + wave2 * 0.06 + windShear * 0.32) * swayAmp;
  pos.z += (cos(t * 0.30 + uPhase + seed * 9.42 - hang * 4.0) * 0.18 + windShear * 0.14) * swayAmp;

  vec4 worldPos = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);

  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const FLOATER_TENDRIL_FRAG = /* glsl */ `
${COMMON_FRAG_HEADER}

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec2 vTendrilData;

layout(location = 0) out vec4 fragColor;

void main() {
  checkSmokeDissolve(vWorldPos);

  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunDir);

  float hang = vTendrilData.x;
  float seed = vTendrilData.y;

  vec3 baseCol = mix(vec3(0.28, 0.09, 0.055), vec3(0.48, 0.18, 0.095), hang);
  float wrapDiff = clamp((dot(N, L) + 0.35) / 1.35, 0.0, 1.0);
  float backLight = safePow(clamp(dot(V, -L), 0.0, 1.0), 2.8);
  float fresnel = safePow(1.0 - max(dot(N, V), 0.0), 2.4);

  vec3 lit = baseCol * (uSunColor * (wrapDiff * 0.18 + backLight * 0.22) * (1.0 - uStormIntensity * 0.32) + uAmbientBottom * 0.45 + uAmbientTop * 0.28);

  float beadPhase = fract(hang * 8.0 - uTime * (0.12 + seed * 0.07) + seed * 4.0);
  float bead = smoothstep(0.14, 0.0, abs(beadPhase - 0.5));
  float sonarWave = evalSonarWave(vWorldPos);
  float excite = clamp(max(sonarWave * 1.35, max(uSonarExcite * 0.85, uCallPulse)), 0.0, 1.4);

  vec3 baseBead = mix(vec3(1.08, 0.64, 0.28), uAccentColor * 1.08, clamp(uAuroraStrength * 0.65 + uDiamondRain * 0.5 + max(0.0, uBiolumMult - 1.15) * 0.45, 0.0, 0.78));
  vec3 beadCol = mix(baseBead, vec3(0.26, 1.18, 1.52), clamp(excite, 0.0, 1.0));
  vec3 bio = beadCol * bead * (0.14 + uBiolumMult * 0.22 + uAuroraStrength * 0.18 + excite * 0.95) * (1.0 - hang * 0.35);
  bio += mix(vec3(0.25, 1.05, 1.40), uAccentColor * 1.2, 0.45) * fresnel * (excite * 0.65 + uIridescence * 0.25);

  vec3 boltDiff, boltSpec;
  evalLightning(vWorldPos, N, V, 16.0, 0.15, boltDiff, boltSpec);

  vec3 color = lit + baseCol * boltDiff + boltSpec + bio + evalBiomeUnderlight(N, V, 0.55);
  color = applyTendrilSmokeWrap(color, vWorldPos, V, hang);
  color = applyAerialIntegration(color, vWorldPos, V, 0.88);
  fragColor = vec4(sanitizeOut(color), 1.0);
}
`;

// ============================================================================
// 3. OBSIDIAN STORM MEDUSAS (Classic & Twin-Lobed Fulminators)
// ============================================================================

export const MEDUSA_DOME_VERT = /* glsl */ `
precision highp float;

in vec3 aMedusaData; // x: veilMask (0 dome -> 1 hanging veil), y: hangT (0..1), z: strandSeed (0..1)

uniform float uTime;
uniform float uPhase;
uniform float uStormIntensity;
uniform float uCallPulse;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vLocalPos;
out vec2 vUv;
out vec3 vMedusaData;

void main() {
  vUv = uv;
  vMedusaData = aMedusaData;

  vec3 pos = position;
  vec3 norm = normal;

  float t = uTime;
  float veilMask = aMedusaData.x;
  float hangT = aMedusaData.y;
  float seed = aMedusaData.z;

  float pulse = sin(t * 0.25 + uPhase);
  float callExpand = sin(uCallPulse * 3.14159265) * 0.05;
  float bellWeight = 1.0 - veilMask;

  pos.xz *= 1.0 + (pulse * 0.032 + callExpand) * bellWeight;
  pos.y += pulse * 0.022 * bellWeight;

  if (veilMask > 0.01) {
    float sway = hangT * hangT;
    float gust = 0.42 + uStormIntensity * 0.80;
    float w1 = sin(t * 0.40 + uPhase + seed * 6.283 - hangT * 4.5);
    float w2 = cos(t * 0.64 + uPhase * 1.4 + seed * 11.2 - hangT * 7.8);
    pos.x += (w1 * 0.15 + w2 * 0.045 + gust * 0.20) * sway * veilMask;
    pos.z += (cos(t * 0.34 + uPhase + seed * 8.4 - hangT * 4.0) * 0.14 + gust * 0.09) * sway * veilMask;
    pos.xz *= 1.0 - pulse * 0.036 * (1.0 - hangT) * veilMask;
  }

  vLocalPos = pos;

  vec4 worldPos = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * norm);

  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const MEDUSA_DOME_FRAG = /* glsl */ `
${COMMON_FRAG_HEADER}

uniform sampler2D uAlbedoMap;
uniform sampler2D uNormalMap;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vLocalPos;
in vec2 vUv;
in vec3 vMedusaData;

layout(location = 0) out vec4 fragColor;

void main() {
  checkSmokeDissolve(vWorldPos);

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 geoN = normalize(vWorldNormal);
  if (!gl_FrontFacing) geoN = -geoN;

  float veilMask = vMedusaData.x;
  float hangT = vMedusaData.y;
  float seed = vMedusaData.z;

  vec2 tiledUv = vUv * vec2(3.5, 2.8);
  vec2 capUv = vLocalPos.xz * 0.72 + 0.5;
  float capBlend = smoothstep(0.45, 0.72, vLocalPos.y) * (1.0 - veilMask);

  vec3 texCol = mix(texture(uAlbedoMap, tiledUv).rgb, texture(uAlbedoMap, capUv).rgb, capBlend);
  vec3 normCyl = texture(uNormalMap, tiledUv).rgb;
  vec3 normCap = texture(uNormalMap, capUv).rgb;

  float nStr = mix(0.55, 0.45, veilMask);
  vec3 nCyl = perturbNormal(geoN, vWorldPos, tiledUv, normCyl, nStr);
  vec3 nCap = perturbNormal(geoN, vWorldPos, capUv, normCap, nStr * 0.75);
  vec3 N = normalize(mix(nCyl, nCap, capBlend));
  vec3 Ncoat = normalize(mix(geoN, N, 0.18));

  float NdotV = max(dot(N, V), 0.001);
  float NcoatDotV = max(dot(Ncoat, V), 0.001);
  float fresnel = safePow(1.0 - NcoatDotV, 4.8);
  float rimSubtle = safePow(1.0 - NdotV, 3.0);

  float chitinRelief = dot(texCol, vec3(0.3, 0.3, 0.4));
  vec3 obsidianBase = mix(vec3(0.007, 0.006, 0.016), vec3(0.032, 0.028, 0.062), chitinRelief);

  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);
  float NdotL = max(dot(N, L), 0.0);
  float specWet = safePow(max(dot(N, H), 0.0), 56.0) * (0.28 + uRainDensity * 0.18);
  float specClearcoat = safePow(max(dot(Ncoat, H), 0.0), 260.0) * (1.45 + uDiamondRain * 0.55);
  float stormDim = 1.0 - uStormIntensity * 0.22;

  vec3 sunDiff = obsidianBase * uSunColor * (NdotL * 0.30 + 0.03) * stormDim;
  vec3 sunSpec = uSunColor * (specWet + specClearcoat) * (0.22 + 0.78 * fresnel) * stormDim;

  vec3 R = reflect(-V, Ncoat);
  float reflUp = R.y * 0.5 + 0.5;
  vec3 envRefl = mix(vec3(0.02, 0.018, 0.04), mix(uSkyHorizon * 0.42, uSkyZenith * 0.55, smoothstep(0.45, 0.92, reflUp)), reflUp);
  float reflBand = 0.65 + 0.55 * noise3D(R * 3.8 + vec3(uTime * 0.04, 0.0, 0.0));
  envRefl *= reflBand;

  vec3 boltDiff, boltSpec;
  evalLightning(vWorldPos, Ncoat, V, 140.0, 1.35, boltDiff, boltSpec);

  // Hairline surface St. Elmo micro-static glimmering subtly inside the wet obsidian chitin
  // (restrained so the true 3D dielectric-walk arcs above the carapace read razor-crisp, zero blotchy squiggles!)
  float eqDiff = (vLocalPos.y + 0.02) / 0.14;
  float eqBand = exp(-(eqDiff * eqDiff)) * (1.0 - veilMask);
  float angle = atan(vLocalPos.z, vLocalPos.x);

  float hotspot = smoothstep(0.66, 0.90, noise3D(vec3(cos(angle) * 2.6, sin(angle) * 2.6, uTime * 0.42 + uPhase)));
  float flickStep = floor(uTime * 13.0 + uPhase * 7.0);
  float flickGate = smoothstep(0.45, 0.88, hash31(vec3(flickStep, floor(angle * 4.0), uPhase * 3.1)));

  float warpA = (fbm3D(vLocalPos * 9.5 + vec3(uTime * 1.4, -uTime * 0.6, uPhase)) - 0.5) * 3.8;
  float warpB = (noise3D(vLocalPos * 22.0 - vec3(uTime * 2.1, uPhase, 0.0)) - 0.5) * 1.6;
  float veinA = abs(sin(vLocalPos.y * 46.0 + warpA * 5.2 + warpB * 2.4 + angle * 7.0));
  float veinB = abs(sin(angle * 28.0 - warpA * 6.0 + warpB * 2.8 + vLocalPos.y * 24.0));
  float hairline = safePow(clamp(1.0 - min(veinA, veinB), 0.0, 1.0), 42.0);
  float tinyGlint = safePow(clamp(1.0 - max(veinA, veinB), 0.0, 1.0), 14.0);

  float stormCharge = clamp(0.18 + uStormIntensity * 0.72 + uSpriteStorm * 0.55 + uCallPulse * 1.15 + uSonarExcite * 0.85, 0.12, 2.0);
  float sonarWave = evalSonarWave(vWorldPos);

  float localArc = (hairline * 2.4 + tinyGlint * 1.1) * (0.25 + 0.75 * flickGate) * eqBand * hotspot * stormCharge;
  localArc += hairline * sonarWave * 2.2;

  vec3 biomeArcBase = mix(vec3(0.56, 0.36, 1.85), uAccentColor * 1.75, clamp(0.28 + uSpriteStorm * 0.52 + uAuroraStrength * 0.42 + uDiamondRain * 0.4, 0.0, 0.82));
  vec3 arcCol = mix(biomeArcBase, vec3(1.85, 1.82, 2.35), smoothstep(0.35, 0.92, hairline));
  arcCol = mix(arcCol, vec3(0.35, 1.55, 2.20), clamp(sonarWave * 0.8, 0.0, 1.0));
  vec3 electricGlow = arcCol * localArc;

  vec3 biomeAurora = evalAuroraBounce(vWorldPos, Ncoat, V, 0.85);
  vec3 biomeCrystal = evalCrystalIridescence(vLocalPos, Ncoat, V, L, 1.15);
  vec3 biomeUnder = evalBiomeUnderlight(N, V, 0.65);

  vec3 veilColor = vec3(0.0);
  if (veilMask > 0.01) {
    float veilPulse = safePow(max(0.0, sin(hangT * 14.0 - uTime * 1.5 + seed * 12.0)), 12.0);
    vec3 veilRim = mix(vec3(0.20, 0.17, 0.38), uAccentColor * 0.48, 0.38) * rimSubtle * (0.40 + 0.48 * uStormIntensity);
    vec3 plasmaSpark = mix(biomeArcBase, vec3(0.28, 1.35, 1.95), clamp(sonarWave + uSonarExcite * 0.5, 0.0, 1.0));
    veilColor = veilRim + plasmaSpark * veilPulse * (0.14 + uStormIntensity * 0.42 + uSpriteStorm * 0.32 + uCallPulse * 0.95 + sonarWave * 1.35) * (1.0 - hangT * 0.48);
  }

  vec3 ambient = obsidianBase * mix(uAmbientBottom * 0.30, uAmbientTop * 0.48, N.y * 0.5 + 0.5);
  vec3 baseSurface = sunDiff + ambient + obsidianBase * boltDiff
                   + envRefl * (0.025 + 0.46 * fresnel)
                   + mix(vec3(0.18, 0.16, 0.34), uAccentColor * 0.38, 0.35) * fresnel * 0.20
                   + evalChiaroscuroRim(Ncoat, V, L, stormDim, 0.85)
                   + sunSpec + boltSpec
                   + biomeAurora + biomeCrystal + biomeUnder;

  vec3 color = mix(baseSurface, baseSurface * 0.55 + veilColor, veilMask) + electricGlow;
  if (veilMask > 0.05) {
    color = applyTendrilSmokeWrap(color, vWorldPos, V, hangT * veilMask);
  }
  color = applyAerialIntegration(color, vWorldPos, V, 0.76);
  fragColor = vec4(sanitizeOut(color), 1.0);
}
`;

// ============================================================================
// 4. MEDUSA PHOTOREAL DIELECTRIC-WALK BIO-LIGHTNING ARCS (Camera-Facing Capsule SDF!)
//    Matches the razor-fine crinkly sky superbolts: incandescent white-blue core,
//    electric-violet outer corona, hairline spider-forks, beaded cooling sparks!
// ============================================================================

export const MEDUSA_ARC_VERT = /* glsl */ `
precision highp float;

in vec3 aOther;   // other endpoint of this micro-segment in Medusa local space
in vec4 aRibbon;  // x: sideSign (-1/+1), y: endSign (0/1), z: localHalfWidth, w: branchTier (0..1)
in vec4 aArcMeta; // x: arcProgress (0..1), y: arcId (0..1), z: tipTaper (0..1), w: segSeed (0..1)

uniform float uTime;
uniform float uPhase;
uniform float uStormIntensity;
uniform float uSpriteStorm;
uniform float uCallPulse;
uniform float uSonarExcite;
uniform float uScaleFade;

out vec3 vWorldPos;
out vec2 vCapsuleUv;
out float vSegRatio;
out vec4 vArcMeta;
out float vBranchTier;
out vec3 vBurstState; // x: burstEnv (0..1), y: leaderHead (0..1.1), z: coolingPhase (0..1)

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

void main() {
  vArcMeta = aArcMeta;
  float sideSign = aRibbon.x;
  float endSign = aRibbon.y;
  float localHalfWidth = aRibbon.z;
  float branchTier = aRibbon.w;
  vBranchTier = branchTier;

  float arcId = aArcMeta.y;

  // Calm, organic intermittent crackling bursts per arc (short crisp strike -> cooling beads -> quiet dark pause!)
  float cycleLen = 1.65 + hash11(arcId * 71.3 + uPhase) * 2.15;
  float cycleTime = uTime + arcId * 19.7 + uPhase * 4.3;
  float cycleIdx = floor(cycleTime / cycleLen);
  float localT = fract(cycleTime / cycleLen); // 0..1 within this arc's cycle
  float fireRnd = hash11(cycleIdx * 31.7 + arcId * 97.1 + uPhase * 11.3);

  float duty = clamp(0.28 + uStormIntensity * 0.34 + uSpriteStorm * 0.22 + uCallPulse * 0.55 + uSonarExcite * 0.45, 0.22, 0.92);
  float fires = step(1.0 - duty, fireRnd);

  // Authentic stepped-leader -> return-stroke crackle -> rapid beaded cooling envelope (~0.36..0.55s active window!)
  float activeWin = 0.24 + 0.10 * hash11(cycleIdx * 13.1 + arcId * 53.0);
  float phaseInBurst = localT / activeWin;
  float leaderHead = clamp(phaseInBurst * 4.6, 0.0, 1.15);
  float restrike = 0.72 + 0.28 * sin(phaseInBurst * 26.0 + arcId * 17.0);
  float burstEnv = fires
    * smoothstep(0.0, 0.08, phaseInBurst)
    * (1.0 - smoothstep(0.26, 1.0, phaseInBurst))
    * restrike;
  float coolingPhase = smoothstep(0.32, 0.96, phaseInBurst);

  // Subtle azimuthal jump between distinct strikes so crackling migrates organically around the wet dome!
  float rot = (hash11(cycleIdx * 17.9 + arcId * 41.3) - 0.5) * 1.15;
  float cs = cos(rot);
  float sn = sin(rot);
  mat2 azimRot = mat2(cs, -sn, sn, cs);

  // Synchronize subtly with Medusa's slow monolithic bell breathing pulse
  float bellPulse = sin(uTime * 0.25 + uPhase);
  float bellExpand = 1.0 + bellPulse * 0.032 + sin(uCallPulse * 3.14159265) * 0.05;

  vec3 lp0 = endSign < 0.5 ? position : aOther;
  vec3 lp1 = endSign < 0.5 ? aOther : position;
  lp0.xz = azimRot * lp0.xz;
  lp1.xz = azimRot * lp1.xz;

  // Match bell radial breath on upper dome arcs, gentle veil sway on descending arcs
  float dome0 = smoothstep(-0.65, -0.15, lp0.y);
  float dome1 = smoothstep(-0.65, -0.15, lp1.y);
  lp0.xz *= mix(1.0, bellExpand, dome0);
  lp1.xz *= mix(1.0, bellExpand, dome1);
  lp0.y += bellPulse * 0.022 * dome0;
  lp1.y += bellPulse * 0.022 * dome1;

  vec3 wp0 = (modelMatrix * vec4(lp0, 1.0)).xyz;
  vec3 wp1 = (modelMatrix * vec4(lp1, 1.0)).xyz;
  vec3 segVec = wp1 - wp0;
  float segLen = max(length(segVec), 0.001);
  vec3 segDir = segVec / segLen;

  vec3 anchorWorld = endSign < 0.5 ? wp0 : wp1;
  vec3 midPt = 0.5 * (wp0 + wp1);
  vec3 toCam = cameraPosition - midPt;
  float camDist = max(length(toCam), 1.0);
  vec3 viewDir = toCam / camDist;

  vec3 sideRaw = cross(segDir, viewDir);
  float sideLenSq = dot(sideRaw, sideRaw);
  vec3 sideDir = sideLenSq > 1e-5
    ? sideRaw * inversesqrt(sideLenSq)
    : normalize(cross(abs(viewDir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), viewDir));

  // World scale factor from modelMatrix column 0 length
  float objScale = length(vec3(modelMatrix[0][0], modelMatrix[0][1], modelMatrix[0][2]));
  float worldHalfW = localHalfWidth * objScale;

  // Crisp trunk-vs-spider-branch angular width contrast (matching photoreal sky lightning!)
  float branchCurve = pow(max(1e-5, branchTier), 0.55);
  float minAngularW = camDist * mix(0.0028, 0.00072, branchCurve);
  float halfWidth = max(worldHalfW, minAngularW) * clamp(uScaleFade, 0.0, 1.0);

  float capPad = 0.42;
  float endOffset = (endSign * 2.0 - 1.0) * halfWidth * capPad;
  vec3 worldPos = anchorWorld + segDir * endOffset + sideDir * (sideSign * halfWidth);

  float segRatio = segLen / max(halfWidth, 0.001);
  vCapsuleUv = vec2(sideSign, endSign < 0.5 ? -capPad : segRatio + capPad);
  vSegRatio = segRatio;
  vWorldPos = worldPos;
  vBurstState = vec3(burstEnv, leaderHead, coolingPhase);

  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

export const MEDUSA_ARC_FRAG = /* glsl */ `
${COMMON_FRAG_HEADER}

in vec3 vWorldPos;
in vec2 vCapsuleUv;
in float vSegRatio;
in vec4 vArcMeta;
in float vBranchTier;
in vec3 vBurstState;

layout(location = 0) out vec4 fragColor;

void main() {
  float arcProgress = vArcMeta.x;
  float arcId = vArcMeta.y;
  float tipTaper = vArcMeta.z;
  float segSeed = vArcMeta.w;

  float burstEnv = vBurstState.x;
  float leaderHead = vBurstState.y;
  float coolingPhase = vBurstState.z;

  float sonarWave = evalSonarWave(vWorldPos);
  float activeEnv = max(burstEnv, clamp(sonarWave * 1.15 + uCallPulse * 0.85, 0.0, 1.0));
  if (activeEnv * uScaleFade <= 0.008) discard;

  // Stepped-leader propagation sweep along each surface arc
  float leaderMask = max(
    smoothstep(leaderHead + 0.04, leaderHead - 0.08, arcProgress),
    clamp(sonarWave + uCallPulse * 0.6, 0.0, 1.0)
  );
  if (leaderMask <= 0.004) discard;

  // Seamless joint-pinned sub-pixel plasma micro-wiggle (matches LIGHTNING_FRAG!)
  float segFrac = clamp(vCapsuleUv.y / max(vSegRatio, 0.01), 0.0, 1.0);
  float jointPin = sin(segFrac * 3.14159265);
  float wiggle = (
    sin(vCapsuleUv.y * 6.8 + segSeed * 37.0) * 0.082 +
    sin(vCapsuleUv.y * 16.4 - segSeed * 19.0) * 0.042 +
    sin(vCapsuleUv.y * 31.0 + segSeed * 61.0) * 0.018
  ) * jointPin;

  float latX = vCapsuleUv.x + wiggle;
  float clampedY = clamp(vCapsuleUv.y, 0.0, vSegRatio);
  float d = length(vec2(latX, vCapsuleUv.y - clampedY));
  if (d >= 1.0) discard;

  // Taper smoothly at both roots/ends of primary arcs; seamless root -> vanishing hairline tip on spider forks
  float isSub = smoothstep(0.0, 0.25, vBranchTier);
  float endFade = vBranchTier < 0.05
    ? smoothstep(0.0, 0.11, tipTaper) * smoothstep(1.0, 0.87, tipTaper)
    : (1.0 - smoothstep(0.38, 1.0, tipTaper) * 0.96);
  if (endFade <= 0.004) discard;

  // Natural kink brightness undulation + beaded plasma cooling sparks along decaying arcs
  float beadWave = 0.5 + 0.5 * sin(arcProgress * 165.0 + segSeed * 43.7) * cos(arcProgress * 73.0 - segSeed * 17.3);
  float beadKnot = safePow(beadWave, 2.6);
  float kinkMod = 0.76 + 0.44 * beadWave + 0.14 * sin(arcProgress * 88.0 - uTime * 54.0 + segSeed * 29.1);
  float beadMod = mix(kinkMod, 0.18 + 1.55 * beadKnot, clamp(coolingPhase * 0.88, 0.0, 1.0));

  // Extreme main-arc vs hairline spider-fork contrast (matching sky dielectric superbolts!)
  float tierPower = mix(1.0, mix(0.24, 0.068, smoothstep(0.32, 0.92, vBranchTier)), isSub);
  float edgeSoft = smoothstep(1.0, 0.04, d);

  float core = exp(-d * d * mix(62.0, 138.0, isSub));
  float sheath = exp(-d * d * mix(16.0, 36.0, isSub));
  float corona = exp(-d * d * mix(3.6, 8.2, isSub)) * edgeSoft;

  // Photoreal temperature & biome plasma color ramp: incandescent white-blue core + electric-violet/biome corona
  vec3 violetBase = vec3(0.56, 0.36, 1.65);
  vec3 biomeTint = mix(violetBase, uAccentColor * 1.45, clamp(0.28 + uSpriteStorm * 0.56 + uDiamondRain * 0.42 + uAuroraStrength * 0.35, 0.0, 0.82));
  vec3 forkSilverViolet = mix(biomeTint, vec3(0.76, 0.68, 1.38), 0.48);
  vec3 activeTint = mix(biomeTint, forkSilverViolet, isSub * 0.68);
  activeTint = mix(activeTint, vec3(0.38, 1.75, 2.35), clamp(sonarWave * 0.82, 0.0, 1.0));

  vec3 hotCoreCol = mix(activeTint, vec3(0.96, 0.98, 1.0), mix(mix(0.86, 0.62, isSub), 0.38, coolingPhase));
  vec3 sheathCol = mix(activeTint, vec3(0.84, 0.88, 1.0), 0.18 * (1.0 - coolingPhase));
  vec3 coronaCol = mix(activeTint * vec3(0.62, 0.42, 1.25), vec3(0.34, 0.22, 0.96), 0.45);

  float peakEnergy = (2.6 + uStormIntensity * 4.4 + uSpriteStorm * 2.0 + uBiolumMult * 0.55 + uCallPulse * 3.2 + sonarWave * 3.6);
  float energy = activeEnv * leaderMask * endFade * tierPower * beadMod * peakEnergy * uScaleFade;

  vec3 hdrPlasma =
    hotCoreCol * core * energy * mix(1.18, 1.02, isSub) +
    sheathCol * sheath * energy * mix(0.28, 0.15, isSub) +
    coronaCol * corona * energy * mix(0.062, 0.016, isSub);

  fragColor = vec4(sanitizeOut(hdrPlasma), 0.0);
}
`;

// ============================================================================
// 5. BIOLUMINESCENT SKY-MANTAS & VOID-JELLIES
// ============================================================================

export const MANTA_VERT = /* glsl */ `
precision highp float;

in vec2 aSwimData; // x: flexWeight (0 core -> 1 outer wingtip / trailing ribbon), y: isEdge (0..1)

uniform float uTime;
uniform float uPhase;
uniform float uIsJelly;
uniform float uSonarExcite;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vLocalPos;
out vec2 vUv;
out vec2 vSwimData;

void main() {
  vUv = uv;
  vSwimData = aSwimData;

  vec3 pos = position;
  vec3 norm = normal;

  float t = uTime;
  float speedBoost = 1.0 + uSonarExcite * 0.5;

  if (uIsJelly < 0.5) {
    float span = abs(pos.x);
    float wingFlex = pow(max(1e-5, clamp(span, 0.0, 1.6)), 1.35);
    float flapPhase = t * 1.18 * speedBoost + uPhase - pos.z * 1.75 - span * 0.85;
    float flap = sin(flapPhase);
    float secondary = sin(flapPhase * 2.0 + 0.7) * 0.04;

    pos.y += (flap * 0.32 + secondary) * wingFlex;
    pos.x *= 1.0 - abs(flap) * 0.042 * clamp(span, 0.0, 1.0);

    float tailMask = smoothstep(0.55, 2.4, pos.z);
    if (tailMask > 0.001) {
      float tailWave = sin(t * 1.65 * speedBoost + uPhase - pos.z * 2.5);
      pos.y += tailWave * 0.20 * tailMask;
      pos.x += cos(t * 1.05 + uPhase - pos.z * 2.0) * 0.13 * tailMask;
    }

    float dYdx = cos(flapPhase) * 0.40 * sign(pos.x) * clamp(span, 0.0, 1.0);
    norm = normalize(vec3(norm.x - dYdx, norm.y, norm.z));
  } else {
    float bellMask = 1.0 - aSwimData.x;
    float pulse = sin(t * 0.92 * speedBoost + uPhase - pos.z * 1.8);
    float expand = 1.0 + pulse * 0.17 * (0.3 + 0.7 * smoothstep(-0.6, 0.4, pos.z));
    pos.xy *= mix(1.0, expand, bellMask);
    pos.z += pulse * 0.075 * bellMask;

    if (aSwimData.x > 0.01) {
      float trail = aSwimData.x * aSwimData.x;
      float angle = atan(pos.y, pos.x);
      pos.x += sin(t * 1.18 + uPhase + angle * 2.0 - pos.z * 2.4) * 0.22 * trail;
      pos.y += cos(t * 1.00 + uPhase * 1.3 + angle * 2.0 - pos.z * 2.1) * 0.22 * trail;
    }
  }

  vLocalPos = pos;

  vec4 worldPos = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * norm);

  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const MANTA_FRAG = /* glsl */ `
${COMMON_FRAG_HEADER}

uniform sampler2D uAlbedoMap;
uniform sampler2D uNormalMap;
uniform float uIsJelly;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vLocalPos;
in vec2 vUv;
in vec2 vSwimData;

layout(location = 0) out vec4 fragColor;

void main() {
  checkSmokeDissolve(vWorldPos);

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 geoN = normalize(vWorldNormal);
  if (!gl_FrontFacing) geoN = -geoN;

  vec2 texUv = vUv * vec2(1.45, 1.45) + vec2(uVariant * 0.37, uVariant * 0.21);
  vec3 texCol = texture(uAlbedoMap, texUv).rgb;
  vec3 texNorm = texture(uNormalMap, texUv).rgb;
  vec3 N = perturbNormal(geoN, vWorldPos, texUv, texNorm, 0.55);

  float NdotV = max(dot(N, V), 0.001);
  float fresnel = safePow(1.0 - NdotV, 2.8);
  float edgeGlow = safePow(clamp(vSwimData.y, 0.0, 1.0), 2.4);

  float veinSignal = max(texCol.b * 1.05, texCol.g * 0.95) - texCol.r * 0.15;
  float neuralVeins = smoothstep(0.24, 0.64, veinSignal);
  float brightNodes = smoothstep(0.52, 0.88, texCol.b + texCol.g * 0.72);

  float radialDist = uIsJelly < 0.5 ? length(vLocalPos.xz * vec2(1.25, 0.75)) : (vLocalPos.z + 0.8);
  float nerveWave = 0.5 + 0.5 * sin(radialDist * 5.8 - uTime * 1.65 + uPhase * 2.0);
  float nervePulse = safePow(nerveWave, 2.5);

  vec3 bodyBase = mix(vec3(0.012, 0.026, 0.095), vec3(0.042, 0.016, 0.115), uVariant);
  vec3 L = normalize(uSunDir);
  float wrapDiff = clamp((dot(N, L) + 0.35) / 1.35, 0.0, 1.0);
  vec3 H = normalize(L + V);
  float spec = safePow(max(dot(N, H), 0.0), 64.0) * 0.22;
  vec3 litBody = bodyBase * (uSunColor * wrapDiff * 0.16 + uAmbientTop * 0.45 + uAmbientBottom * 0.30) + uSunColor * spec * 0.22;

  vec3 cyanBio = vec3(0.08, 1.38, 2.15);
  vec3 cobaltBio = vec3(0.18, 0.52, 2.25);
  vec3 magentaBio = vec3(1.75, 0.18, 1.92);
  vec3 biomeAccentBio = uAccentColor * 2.15;
  float accentInfluence = clamp(0.22 + uAuroraStrength * 0.58 + uIridescence * 0.35 + uSpriteStorm * 0.45, 0.0, 0.78);

  vec3 speciesAccent = mix(cyanBio, magentaBio, smoothstep(0.25, 0.85, uVariant * 0.75 + uIsJelly * 0.45));
  speciesAccent = mix(speciesAccent, biomeAccentBio, accentInfluence);
  vec3 veinColor = mix(cobaltBio, speciesAccent, 0.55 + 0.45 * nerveWave);

  float sonarWave = evalSonarWave(vWorldPos);
  float iridescence = 0.5 + 0.5 * sin(radialDist * 9.0 - uTime * 7.2 + uPhase * 3.0);
  vec3 sonarIridescent = mix(vec3(0.10, 1.85, 2.35), mix(vec3(1.95, 0.22, 1.85), vec3(2.0, 1.45, 0.35), iridescence), 0.5);
  float sonarBoost = clamp(max(sonarWave * 1.55, uSonarExcite * 0.95), 0.0, 1.8);

  float bioStrength = (0.85 + uBiolumMult * 0.55 + uAuroraStrength * 0.38);
  vec3 neuralEmission = veinColor * neuralVeins * (1.25 + nervePulse * 2.15) * bioStrength;
  neuralEmission += mix(vec3(0.35, 1.95, 2.65), uAuroraColorA * 2.4, uAuroraStrength * 0.65) * brightNodes * (1.45 + nervePulse * 1.85) * bioStrength;
  vec3 rimEmission = mix(speciesAccent, thinFilmPalette(iridescence + uVariant), uIridescence * 0.65) * (fresnel * 0.88 + edgeGlow * 0.95) * bioStrength;
  vec3 sonarCascade = sonarIridescent * (0.20 + neuralVeins * 1.15 + fresnel * 0.75 + edgeGlow * 0.85) * sonarBoost * 1.15;

  vec3 biomeCrystal = evalCrystalIridescence(vLocalPos, N, V, L, 0.9);
  vec3 boltDiff, boltSpec;
  evalLightning(vWorldPos, N, V, 42.0, 0.35, boltDiff, boltSpec);

  vec3 color = litBody + bodyBase * boltDiff + boltSpec + biomeCrystal + neuralEmission + rimEmission + sonarCascade;
  color = applyAerialIntegration(color, vWorldPos, V, 0.55);
  fragColor = vec4(sanitizeOut(color), 1.0);
}
`;

// ============================================================================
// 6. ABYSSAL SIPHONOPHORE VEIL-WHALES
// ============================================================================

export const SIPHONOPHORE_VERT = /* glsl */ `
precision highp float;

in vec3 aSpineData; // x: spineT (0 head -> 1 tail), y: finEdge (0 spine -> 1 outer frill), z: nodeMask (0..1 glowing spine ganglia)

uniform float uTime;
uniform float uPhase;
uniform float uSonarExcite;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vSpineData;
out vec2 vUv;

void main() {
  vUv = uv;
  vSpineData = aSpineData;

  vec3 pos = position;
  vec3 norm = normal;

  float spineT = aSpineData.x;
  float finEdge = aSpineData.y;
  float t = uTime;

  float waveSpeed = 0.24 + uSonarExcite * 0.10;
  float wavePhase = t * waveSpeed + uPhase - spineT * 5.8;
  float ampEnv = smoothstep(0.0, 0.14, spineT) * (0.45 + 0.55 * spineT);

  float dx = sin(wavePhase) * 0.088 * ampEnv;
  float dy = cos(wavePhase * 0.78 + 0.9) * 0.048 * ampEnv;

  float finRipple = sin(t * 0.82 + uPhase * 1.5 - spineT * 24.0) * 0.015 * finEdge;
  pos.x += dx;
  pos.y += dy + finRipple;

  float slopeX = -cos(wavePhase) * 0.42 * ampEnv;
  norm = normalize(vec3(norm.x, norm.y + finRipple * 4.0, norm.z + slopeX));

  vec4 worldPos = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * norm);

  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const SIPHONOPHORE_FRAG = /* glsl */ `
${COMMON_FRAG_HEADER}

uniform sampler2D uMembraneAlbedo;
uniform sampler2D uMembraneNormal;
uniform sampler2D uMembraneRoughness;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vSpineData;
in vec2 vUv;

layout(location = 0) out vec4 fragColor;

void main() {
  checkSmokeDissolve(vWorldPos);

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 geoN = normalize(vWorldNormal);
  if (!gl_FrontFacing) geoN = -geoN;

  // Subtle PATINA veined membrane micro-relief along the colossal colonial ribbon veil
  vec2 memUv = vUv * vec2(3.5, 20.0);
  vec3 memAlb = texture(uMembraneAlbedo, memUv).rgb;
  vec3 memNrm = texture(uMembraneNormal, memUv).rgb;
  float memRough = clamp(texture(uMembraneRoughness, memUv).r, 0.0, 1.0);
  vec3 N = perturbNormal(geoN, vWorldPos, memUv, memNrm, 0.28);

  float spineT = vSpineData.x;
  float finEdge = vSpineData.y;
  float nodeMask = vSpineData.z;

  float NdotV = max(dot(N, V), 0.001);
  float fresnel = safePow(1.0 - NdotV, 2.8);

  float iridPhase = (1.0 - NdotV) * 4.2 + spineT * 9.0 - uTime * 0.28 + uPhase;
  vec3 iridCol = mix(
    vec3(0.25 + 0.35 * sin(iridPhase), 0.58 + 0.38 * sin(iridPhase + 2.05), 0.95 + 0.35 * sin(iridPhase + 4.1)),
    thinFilmPalette(iridPhase * 0.25),
    0.35 + uIridescence * 0.55
  );

  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);
  float wrapDiff = clamp((dot(N, L) + 0.35) / 1.35, 0.0, 1.0);
  float memSpec = safePow(max(dot(N, H), 0.0), mix(44.0, 14.0, memRough)) * mix(0.22, 0.06, memRough);
  vec3 veilBase = mix(vec3(0.016, 0.026, 0.072), vec3(0.048, 0.018, 0.088), uVariant);
  veilBase *= mix(vec3(1.0), memAlb * 1.18, 0.26);
  vec3 litVeil = veilBase * (uSunColor * wrapDiff * 0.16 + uAmbientTop * 0.42 + uAmbientBottom * 0.32) + uSunColor * memSpec * 0.24;

  float memVeinMod = mix(0.86, 1.16, dot(memAlb, vec3(0.35, 0.35, 0.30)));
  float striation = (0.55 + 0.45 * sin(spineT * 180.0 + finEdge * 12.0)) * memVeinMod;
  float edgeFilament = safePow(clamp(finEdge, 0.0, 1.0), 2.6);
  vec3 finGlow = mix(iridCol, uAccentColor * 1.35, 0.28 + uAuroraStrength * 0.45)
               * (fresnel * 0.42 + edgeFilament * 0.58) * striation * (0.38 + uBiolumMult * 0.32 + uAuroraStrength * 0.25);

  float heartWave = 0.5 + 0.5 * sin(spineT * 18.0 - uTime * 1.65 + uPhase * 2.0);
  float pulseBeat = safePow(heartWave, 3.2);
  float sonarWave = evalSonarWave(vWorldPos);
  float excite = clamp(max(sonarWave * 1.45, max(uSonarExcite * 0.9, uCallPulse * 1.15)), 0.0, 1.6);

  vec3 nodeA = mix(vec3(0.16, 1.75, 2.25), uAuroraColorA * 2.2, uAuroraStrength * 0.72);
  vec3 nodeB = mix(vec3(2.15, 1.25, 0.32), uAccentColor * 2.2, 0.42);
  vec3 nodeBaseCol = mix(nodeA, nodeB, 0.35 + 0.45 * sin(spineT * 11.0 + uVariant * 6.28));
  vec3 nodeCore = mix(nodeBaseCol, vec3(2.45, 2.25, 1.85), pulseBeat * 0.55);
  vec3 nodeEmission = nodeCore * nodeMask * (1.05 + pulseBeat * 1.55 + uBiolumMult * 0.48 + uAuroraStrength * 0.42 + excite * 1.45);

  vec3 sonarRibbon = mix(vec3(0.18, 1.75, 2.25), vec3(2.05, 1.35, 0.38), 0.5 + 0.5 * sin(spineT * 24.0 - uTime * 6.0))
                   * (edgeFilament * 0.95 + nodeMask * 1.2) * excite * 0.95;

  vec3 boltDiff, boltSpec;
  evalLightning(vWorldPos, N, V, 32.0, 0.28, boltDiff, boltSpec);

  vec3 color = litVeil + veilBase * boltDiff + boltSpec + evalAuroraBounce(vWorldPos, N, V, 0.45) + finGlow + nodeEmission + sonarRibbon;
  color = applyAerialIntegration(color, vWorldPos, V, 0.68);
  fragColor = vec4(sanitizeOut(color), 1.0);
}
`;

// ============================================================================
// 7. AETHERIC RADIOLARIANS (Hollow Crystal Geodesic Cages + Prismatic Gyro-Core)
//    Endemic to Turquoise Ice Stratosphere (3) & Crystal Diamond Rain (9)
// ============================================================================

export const RADIOLARIAN_VERT = /* glsl */ `
precision highp float;

in vec3 aAlienData; // x: partType (0 lattice/spines, 1 rings/nucleus, 2 hanging filaments), y: glowWeight, z: hangT

uniform float uTime;
uniform float uPhase;
uniform float uCallPulse;
uniform float uStormIntensity;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vLocalPos;
out vec2 vUv;
out vec3 vAlienData;

void main() {
  vUv = uv;
  vAlienData = aAlienData;
  vec3 pos = position;
  vec3 norm = normal;

  float t = uTime;
  float partType = aAlienData.x;
  float hangT = aAlienData.z;

  if (partType < 0.5) {
    // Subtle crystalline harmonic resonance breath on outer geodesic lattice & spines
    float hum = sin(t * 0.40 + uPhase + length(pos) * 2.4) * 0.018 + sin(uCallPulse * 3.14159265) * 0.04;
    pos *= 1.0 + hum;
  } else if (partType < 1.5) {
    // Inner prismatic nucleus throbs serenely with harmonic energy
    float beat = sin(t * 0.92 + uPhase) * 0.065 + uCallPulse * 0.14;
    pos *= 1.0 + beat * aAlienData.y;
  } else {
    // Refractive hanging crystal anchor filaments sway languidly in stratospheric jet stream
    float sway = hangT * hangT;
    float shear = 0.28 + uStormIntensity * 0.42;
    pos.x += (sin(t * 0.38 + uPhase + pos.z * 4.0 - hangT * 4.5) * 0.16 + shear * 0.25) * sway;
    pos.z += (cos(t * 0.32 + uPhase + pos.x * 4.0 - hangT * 4.0) * 0.15 + shear * 0.12) * sway;
  }

  vLocalPos = pos;
  vec4 worldPos = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * norm);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const RADIOLARIAN_FRAG = /* glsl */ `
${COMMON_FRAG_HEADER}

uniform sampler2D uCrystalAlbedo;
uniform sampler2D uCrystalNormal;
uniform sampler2D uCrystalRoughness;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vLocalPos;
in vec2 vUv;
in vec3 vAlienData;

layout(location = 0) out vec4 fragColor;

void main() {
  checkSmokeDissolve(vWorldPos);

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 geoN = normalize(vWorldNormal);
  if (!gl_FrontFacing) geoN = -geoN;

  // Subtle PATINA 1024² etched ammonia-ice & mineral quartz micro-facets
  vec2 crysUv = vUv * vec2(5.5, 4.5);
  vec3 crysAlb = texture(uCrystalAlbedo, crysUv).rgb;
  vec3 crysNrm = texture(uCrystalNormal, crysUv).rgb;
  float crysRough = clamp(texture(uCrystalRoughness, crysUv).r, 0.0, 1.0);
  vec3 N = perturbNormal(geoN, vWorldPos, crysUv, crysNrm, 0.32);

  float partType = vAlienData.x;
  float glowW = vAlienData.y;
  float hangT = vAlienData.z;

  float NdotV = max(dot(N, V), 0.001);
  float fresnel = safePow(1.0 - NdotV, 2.6);
  float sharpFresnel = safePow(1.0 - NdotV, 4.5);

  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);
  float NdotL = max(dot(N, L), 0.0);
  float wrapDiff = clamp((dot(N, L) + 0.35) / 1.35, 0.0, 1.0);

  // Refractive opalescent quartz & glacial sapphire crystal dispersion!
  float dispPhase = (1.0 - NdotV) * 2.1 + length(vLocalPos) * 1.4 - uTime * 0.09 + uPhase;
  vec3 prism = thinFilmPalette(dispPhase);

  // Deep translucent cobalt-teal crystal glass body + restrained etched mineral quartz grain (0.26 blend)
  vec3 glassBase = mix(vec3(0.04, 0.12, 0.22), vec3(0.10, 0.08, 0.26), uDiamondRain * 0.75 + uVariant * 0.25);
  glassBase = mix(glassBase, glassBase * (0.76 + crysAlb * 0.64) + crysAlb * 0.048, 0.26);
  float crysGloss = mix(1.26, 0.68, crysRough);
  float specBroad = safePow(max(dot(N, H), 0.0), mix(56.0, 24.0, crysRough)) * 0.65 * crysGloss;
  float specDiamond = safePow(max(dot(N, H), 0.0), mix(265.0, 105.0, crysRough)) * 2.65 * crysGloss;

  // Crisp mirror sky reflection across faceted crystalline struts
  vec3 R = reflect(-V, N);
  vec3 envRefl = mix(uSkyHorizon * 0.45, uSkyZenith * 0.85, clamp(R.y * 0.5 + 0.5, 0.0, 1.0));

  vec3 litGlass = glassBase * (uSunColor * wrapDiff * 0.28 + uAmbientTop * 0.65 + uAmbientBottom * 0.35)
                + envRefl * (0.08 + 0.55 * sharpFresnel)
                + mix(vec3(0.65, 1.15, 1.45), prism * 1.35, 0.65) * fresnel * 0.68
                + uSunColor * (specBroad + specDiamond) * (0.25 + 0.75 * fresnel);

  // Pulsing internal prismatic nucleus & crystal gyro-rings (HDR 2.0 - 5.2!)
  float pulse = 0.65 + 0.35 * sin(uTime * 0.92 + uPhase - length(vLocalPos) * 3.0);
  float sonarWave = evalSonarWave(vWorldPos);
  float excite = clamp(max(sonarWave * 1.65, max(uSonarExcite * 0.95, uCallPulse * 1.45)), 0.0, 1.8);

  vec3 coreHue = mix(vec3(0.18, 1.65, 2.35), mix(vec3(1.15, 0.52, 2.35), prism * 2.1, 0.55), uDiamondRain * 0.6 + 0.25 * sin(uTime * 0.9 + uPhase));
  vec3 emission = vec3(0.0);

  if (partType > 0.5 && partType < 1.5) {
    // Inner spinning rings + radiant faceted octahedral nucleus
    emission = coreHue * (0.52 + glowW * 1.38) * pulse * (0.72 + uBiolumMult * 0.24 + excite * 0.88);
  } else if (partType < 0.5) {
    // Delicate iridescent energy conduits running along geodesic nodes & spine tips
    float nodeLight = smoothstep(0.45, 0.95, glowW);
    emission = mix(vec3(0.28, 1.45, 2.05), prism * 1.85, 0.55) * nodeLight * (0.45 + 0.45 * pulse + excite * 1.6);
  } else {
    // Refractive hanging crystal filaments with falling star-beads
    float bead = smoothstep(0.15, 0.0, abs(fract(hangT * 7.0 - uTime * 0.16 + uVariant * 4.0) - 0.5));
    emission = mix(vec3(0.32, 1.55, 2.15), prism * 1.9, 0.5) * (bead * 1.4 + fresnel * 0.5) * (0.65 + excite);
  }

  emission += mix(vec3(0.25, 2.0, 2.5), prism * 2.2, 0.5) * (fresnel * 0.8 + glowW * 0.7) * excite * 0.9;

  vec3 boltDiff, boltSpec;
  evalLightning(vWorldPos, N, V, 120.0, 1.4, boltDiff, boltSpec);

  vec3 color = litGlass + glassBase * boltDiff + boltSpec + evalCrystalIridescence(vLocalPos, N, V, L, 1.25) + emission;
  if (partType > 1.5) {
    color = applyTendrilSmokeWrap(color, vWorldPos, V, hangT);
  }
  color = applyAerialIntegration(color, vWorldPos, V, 0.65);
  fragColor = vec4(sanitizeOut(color), 1.0);
}
`;

// ============================================================================
// 8. CYCLONE LEVIATHAN KITES (Swept Triple-Finned Living Ember-Sail Airfoils)
//    Endemic to Great Red Cyclone (1) & Crimson Plasma Squall (8)
// ============================================================================

export const CYCLONE_KITE_VERT = /* glsl */ `
precision highp float;

in vec3 aAlienData; // x: spanFrac (0..1), y: sailMembraneMask (0 armored spar -> 1 translucent sail), z: ribbonT (0..1 trailing wake)

uniform float uTime;
uniform float uPhase;
uniform float uStormIntensity;
uniform float uSonarExcite;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vLocalPos;
out vec2 vUv;
out vec3 vAlienData;

void main() {
  vUv = uv;
  vAlienData = aAlienData;

  vec3 pos = position;
  vec3 norm = normal;

  float t = uTime;
  float span = aAlienData.x;
  float sail = aAlienData.y;
  float ribbonT = aAlienData.z;

  // Powerful, monumental slow soaring flex of colossal 120m swept cyclone wings
  float wingWave = sin(t * 0.60 + uPhase - pos.z * 2.2 - span * 1.4);
  float wingFlex = pow(max(1e-5, clamp(span, 0.0, 1.2)), 1.45);
  pos.y += wingWave * 0.14 * wingFlex;

  // Taut aerodynamic sail vibration in deep cyclonic shear
  if (sail > 0.1 && ribbonT < 0.05) {
    float flutter = sin(t * 3.6 + uPhase * 2.0 - pos.z * 16.0 + abs(pos.x) * 10.0);
    pos.y += flutter * 0.011 * sail * (0.6 + uStormIntensity * 0.8);
  }

  // Long trailing wingtip wind-wake streamers ripple gracefully behind the swept blades
  if (ribbonT > 0.01) {
    float whip = ribbonT * ribbonT;
    float speed = 2.2 + uStormIntensity * 1.1 + uSonarExcite * 0.9;
    pos.y += sin(t * speed + uPhase - ribbonT * 8.5 + sign(pos.x) * 1.2) * 0.11 * whip;
    pos.x += cos(t * (speed * 0.72) + uPhase - ribbonT * 6.4) * 0.075 * whip;
  }

  vLocalPos = pos;
  vec4 worldPos = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * norm);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const CYCLONE_KITE_FRAG = /* glsl */ `
${COMMON_FRAG_HEADER}

uniform sampler2D uAlbedoMap;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vLocalPos;
in vec2 vUv;
in vec3 vAlienData;

layout(location = 0) out vec4 fragColor;

void main() {
  checkSmokeDissolve(vWorldPos);

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) N = -N;

  float span = vAlienData.x;
  float sail = vAlienData.y;
  float ribbonT = vAlienData.z;

  float NdotV = max(dot(N, V), 0.001);
  float fresnel = safePow(1.0 - NdotV, 2.5);

  vec3 L = normalize(uSunDir);
  float wrapDiff = clamp((dot(N, L) + 0.35) / 1.35, 0.0, 1.0);
  vec3 H = normalize(L + V);
  float spec = safePow(max(dot(N, H), 0.0), mix(42.0, 18.0, sail)) * mix(0.65, 0.18, sail);

  // Sample organic tissue veining from floater-albedo.png stretched cleanly across the living ember-sails
  vec3 bioTex = texture(uAlbedoMap, vUv * vec2(2.6, 2.0)).rgb;
  float veinSignal = smoothstep(0.42, 0.80, bioTex.r * 0.72 + bioTex.g * 0.38);

  // Dark burnished volcanic obsidian-bronze skeletal spars vs translucent ember-vermilion / molten-amber sail webbing!
  vec3 armorCol = mix(vec3(0.032, 0.018, 0.016), vec3(0.14, 0.055, 0.025), 0.35 + 0.65 * fresnel);
  vec3 sailBase = mix(vec3(0.28, 0.055, 0.022), vec3(0.56, 0.16, 0.038), uVariant * 0.6 + (1.0 - uSpriteStorm) * 0.4);
  // Shift darker ash-crimson in Crimson Plasma Squall (uSpriteStorm > 0.4)
  sailBase = mix(sailBase, vec3(0.22, 0.028, 0.045), clamp(uSpriteStorm * 0.75, 0.0, 0.75));
  vec3 baseCol = mix(armorCol, sailBase, sail);

  // Blazing backlit translucent ember-sail subsurface transmission!
  vec3 backDir = normalize(L + N * 0.45);
  float backScatter = safePow(clamp(dot(V, -backDir), 0.0, 1.0), 2.4);
  vec3 emberSSS = mix(vec3(1.85, 0.52, 0.08), vec3(1.95, 0.22, 0.35), clamp(uSpriteStorm * 0.7, 0.0, 0.7))
                * (0.28 + backScatter * 1.15) * sail * (0.45 + 0.55 * veinSignal);

  // Travelling arterial heat-exchange pulses racing from spine out to wingtips & trailing wake ribbons!
  float pulseWave = 0.5 + 0.5 * sin(span * 10.0 - uTime * 1.75 + uPhase * 2.0);
  float arterial = safePow(pulseWave, 2.8) * veinSignal * sail;
  float sonarWave = evalSonarWave(vWorldPos);
  float excite = clamp(max(sonarWave * 1.6, max(uSonarExcite * 0.95, uCallPulse * 1.3)), 0.0, 1.8);

  // Glowing hammerhead cranial sensory slits (front head: local z < -0.32 & span < 0.28)
  float eyeSlit = smoothstep(-0.33, -0.44, vLocalPos.z) * (1.0 - smoothstep(0.14, 0.26, abs(vLocalPos.x)));

  vec3 emberGlow = mix(vec3(2.2, 0.85, 0.14), vec3(2.1, 0.28, 0.55), clamp(uSpriteStorm * 0.8, 0.0, 0.8))
                 * (arterial * 1.45 + eyeSlit * 2.4 + ribbonT * (0.65 + 0.75 * fresnel) * (1.0 - ribbonT * 0.45));
  vec3 sonarFlash = mix(vec3(2.2, 1.35, 0.28), vec3(0.32, 1.85, 2.35), 0.5) * (veinSignal * sail + fresnel * 0.85 + ribbonT) * excite * 1.25;

  vec3 boltDiff, boltSpec;
  evalLightning(vWorldPos, N, V, 48.0, 0.55, boltDiff, boltSpec);

  float shadowGround = mix(0.52, 1.0, smoothstep(-0.45, 0.35, dot(N, L)));
  float stormDim = 1.0 - uStormIntensity * 0.32;
  vec3 lit = baseCol * (uSunColor * wrapDiff * 0.26 * stormDim + (uAmbientTop * 0.36 + uAmbientBottom * 0.55) * shadowGround + boltDiff)
           + uSunColor * spec * 0.38 * stormDim + boltSpec
           + evalChiaroscuroRim(N, V, L, stormDim, 1.25)
           + emberSSS + emberGlow + sonarFlash
           + evalBiomeUnderlight(N, V, 0.85);

  if (ribbonT > 0.1) {
    lit = applyTendrilSmokeWrap(lit, vWorldPos, V, ribbonT * 0.85);
  }
  lit = applyAerialIntegration(lit, vWorldPos, V, 0.72);
  fragColor = vec4(sanitizeOut(lit), 1.0);
}
`;

// ============================================================================
// 9. SOLAR CROWN-ANEMONES (Hollow Floating Torus Halo-Crowns + Inward Cilia & Curtains)
//    Endemic to Sulfur Aurora (4), Emerald Phosphine (7), Rose-Gold (2), sparse Citadels (0)
// ============================================================================

export const CROWN_ANEMONE_VERT = /* glsl */ `
precision highp float;

in vec3 aAlienData; // x: ciliaMask (0 torus body -> 1 inward cilia), y: anchorHangT (0..1 hanging curtain), z: ringAngleNorm (0..1)

uniform float uTime;
uniform float uPhase;
uniform float uCallPulse;
uniform float uStormIntensity;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vLocalPos;
out vec2 vUv;
out vec3 vAlienData;

void main() {
  vUv = uv;
  vAlienData = aAlienData;
  vec3 pos = position;
  vec3 norm = normal;

  float t = uTime;
  float cilia = aAlienData.x;
  float hangT = aAlienData.y;
  float ang = aAlienData.z * 6.2831853;

  // Serene hypnotic circumferential peristaltic wave travelling around the hollow living halo-city!
  float ringWave = sin(t * 0.46 + uPhase + ang * 3.0);
  float swell = 1.0 + ringWave * 0.048 + sin(uCallPulse * 3.14159265) * 0.06;

  if (hangT < 0.01) {
    pos.xz *= swell;
    pos.y += cos(t * 0.38 + uPhase + ang * 2.0) * 0.045;
  }

  // Inward-pointing bioluminescent cilia wave languidly like giant deep-sea anemone fronds
  if (cilia > 0.01) {
    float beat = sin(t * 1.18 + uPhase * 1.7 + ang * 7.0 - cilia * 3.5);
    float flex = cilia * cilia;
    pos.y += beat * 0.085 * flex;
    pos.xz *= 1.0 - beat * 0.06 * flex;
  }

  // Long swaying anchor curtains drift slowly in wind shear
  if (hangT > 0.01) {
    float sway = hangT * hangT;
    float gust = 0.28 + uStormIntensity * 0.45;
    pos.x += (sin(t * 0.35 + uPhase + ang * 2.0 - hangT * 4.4) * 0.20 + gust * 0.26) * sway;
    pos.z += (cos(t * 0.30 + uPhase + ang * 3.0 - hangT * 3.8) * 0.18 + gust * 0.14) * sway;
  }

  vLocalPos = pos;
  vec4 worldPos = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * norm);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const CROWN_ANEMONE_FRAG = /* glsl */ `
${COMMON_FRAG_HEADER}

uniform sampler2D uMembraneAlbedo;
uniform sampler2D uMembraneNormal;
uniform sampler2D uMembraneRoughness;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vLocalPos;
in vec2 vUv;
in vec3 vAlienData;

layout(location = 0) out vec4 fragColor;

void main() {
  checkSmokeDissolve(vWorldPos);

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 geoN = normalize(vWorldNormal);
  if (!gl_FrontFacing) geoN = -geoN;

  // Subtle PATINA veined translucent membrane micro-texture across halo-crown & curtains
  vec2 memUv = vUv * vec2(3.0, 5.0);
  vec3 memAlb = texture(uMembraneAlbedo, memUv).rgb;
  vec3 memNrm = texture(uMembraneNormal, memUv).rgb;
  float memRough = clamp(texture(uMembraneRoughness, memUv).r, 0.0, 1.0);
  vec3 N = perturbNormal(geoN, vWorldPos, memUv, memNrm, 0.28);

  float cilia = vAlienData.x;
  float hangT = vAlienData.y;
  float ang = vAlienData.z * 6.2831853;

  float NdotV = max(dot(N, V), 0.001);
  float fresnel = safePow(1.0 - NdotV, 2.4);

  vec3 L = normalize(uSunDir);
  float wrapDiff = clamp((dot(N, L) + 0.35) / 1.35, 0.0, 1.0);
  vec3 H = normalize(L + V);
  float spec = safePow(max(dot(N, H), 0.0), mix(48.0, 18.0, memRough)) * mix(0.38, 0.16, memRough);

  // Velvety translucent organic halo body adapting radically across Aurora, Phosphine, Rose-Gold, and Citadels!
  vec3 deepIndigo = vec3(0.032, 0.042, 0.11);
  vec3 rosePlum = vec3(0.24, 0.095, 0.14);
  vec3 baseBody = mix(deepIndigo, rosePlum, clamp(uIridescence * 0.85 + (1.0 - uAuroraStrength) * 0.25, 0.0, 0.85));
  // Subtle ribbed meridian striping around the sculpted scalloped torus lobes + restrained membrane veining
  float rib = 0.5 + 0.5 * cos(ang * 16.0);
  baseBody *= (0.72 + 0.56 * rib) * mix(vec3(1.0), memAlb * 1.16, 0.24);

  float shadowGround = mix(0.55, 1.0, smoothstep(-0.45, 0.35, dot(N, L)));
  float stormDim = 1.0 - uStormIntensity * 0.32;
  vec3 litBody = baseBody * (uSunColor * wrapDiff * 0.24 * stormDim + (uAmbientTop * 0.44 + uAmbientBottom * 0.34) * shadowGround)
               + uSunColor * spec * 0.28 * stormDim
               + evalChiaroscuroRim(N, V, L, stormDim, 0.95);

  // Circumferential pulsing bioluminescent wave racing serenely around the 48 inward cilia & halo ridge!
  float ringPulse = 0.5 + 0.5 * sin(ang * 4.0 - uTime * 1.2 + uPhase * 2.0);
  float fastSpark = safePow(0.5 + 0.5 * sin(ang * 12.0 + uTime * 1.9 - cilia * 5.0), 3.0);

  // Biome-endemic luminescence: neon emerald/UV in Sulfur Aurora, jade-teal in Phosphine, champagne-rose in Rose-Gold!
  vec3 auroraGlow = mix(uAuroraColorA, uAuroraColorB, 0.5 + 0.5 * sin(ang * 2.0 + uTime * 0.35)) * 2.1;
  vec3 defaultCrown = mix(vec3(1.25, 0.84, 0.46), uAccentColor * 1.35, clamp(0.42 + uBiolumMult * 0.20, 0.0, 0.78));
  vec3 crownBioCol = mix(defaultCrown, auroraGlow, clamp(uAuroraStrength * 0.88, 0.0, 0.9));

  float sonarWave = evalSonarWave(vWorldPos);
  float excite = clamp(max(sonarWave * 1.6, max(uSonarExcite * 0.95, uCallPulse * 1.4)), 0.0, 1.8);

  float ciliaGlow = safePow(clamp(cilia, 0.0, 1.0), 1.4) * (1.25 + 1.65 * ringPulse + 1.2 * fastSpark);
  float haloRim = fresnel * (0.65 + 0.65 * ringPulse) * (1.0 - hangT * 0.55);
  float curtainNode = hangT > 0.05 ? smoothstep(0.16, 0.0, abs(fract(hangT * 6.0 - uTime * 0.14 + vAlienData.z * 5.0) - 0.5)) * (1.0 - hangT * 0.3) : 0.0;

  float bioScale = 0.52 + uBiolumMult * 0.28 + uAuroraStrength * 0.26;
  vec3 emission = crownBioCol * (ciliaGlow + haloRim * 0.85 + curtainNode * 1.35) * bioScale;
  emission += mix(vec3(0.25, 2.0, 2.35), crownBioCol * 1.3, 0.45) * (cilia + fresnel + curtainNode) * excite * 1.15;

  vec3 boltDiff, boltSpec;
  evalLightning(vWorldPos, N, V, 36.0, 0.35, boltDiff, boltSpec);

  vec3 color = litBody + baseBody * boltDiff + boltSpec
             + evalAuroraBounce(vWorldPos, N, V, 0.65)
             + evalCrystalIridescence(vLocalPos, N, V, L, 0.75)
             + emission;

  if (hangT > 0.05) {
    color = applyTendrilSmokeWrap(color, vWorldPos, V, hangT);
  }
  color = applyAerialIntegration(color, vWorldPos, V, 0.70);
  fragColor = vec4(sanitizeOut(color), 1.0);
}
`;

// ============================================================================
// 10. AMBIENT DRIFTING BIOLUMINESCENT SPORE TRAILS FOLLOWING SKY-MANTA FLOCKS
//     (Additive premultiplied HDR a = 0.0 for seamless HDRPipeline compositing!)
// ============================================================================

export const MANTA_TRAIL_VERT = /* glsl */ `
precision highp float;

in vec4 aTrailMeta; // x: trailT (0 fresh behind manta -> 1 dissolved), y: seed, z: size, w: exciteFade

uniform float uTime;
uniform float uPixelRatio;

out vec4 vTrailMeta;
out vec3 vWorldPos;

void main() {
  vTrailMeta = aTrailMeta;
  vec3 pos = position;

  float t = uTime;
  float trailT = aTrailMeta.x;
  float seed = aTrailMeta.y;
  float drift = trailT * 4.5;
  pos.x += sin(t * 0.68 + seed * 19.3 + trailT * 5.0) * drift;
  pos.y += cos(t * 0.56 + seed * 27.1 + trailT * 4.2) * drift * 0.75;
  pos.z += sin(t * 0.48 - seed * 14.7 + trailT * 3.8) * drift;

  vec4 worldPos = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPos.xyz;
  vec4 mvPos = viewMatrix * worldPos;
  float dist = max(12.0, -mvPos.z);

  float lifeEnv = sin(clamp(trailT, 0.0, 1.0) * 3.14159265);
  float ptSize = aTrailMeta.z * (0.45 + 0.85 * lifeEnv) * (240.0 / dist) * uPixelRatio;
  gl_PointSize = clamp(ptSize, 1.2, 22.0);
  gl_Position = projectionMatrix * mvPos;
}
`;

export const MANTA_TRAIL_FRAG = /* glsl */ `
${COMMON_FRAG_HEADER}

in vec4 vTrailMeta;
in vec3 vWorldPos;

layout(location = 0) out vec4 fragColor;

void main() {
  vec2 d = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(d, d);
  if (r2 > 1.0) discard;

  float trailT = vTrailMeta.x;
  float seed = vTrailMeta.y;
  float exciteFade = vTrailMeta.w;
  if (exciteFade < 0.01) discard;

  float core = exp(-r2 * 5.2);
  float halo = exp(-r2 * 1.8) * 0.35;
  float twinkle = 0.65 + 0.35 * sin(uTime * 4.2 + seed * 43.1 + trailT * 8.0);
  float lifeFade = smoothstep(0.0, 0.14, trailT) * smoothstep(1.0, 0.22, trailT);

  float sonarWave = evalSonarWave(vWorldPos);

  vec3 cCyan = vec3(0.14, 1.55, 2.25);
  vec3 cViolet = vec3(1.55, 0.32, 2.10);
  vec3 baseHue = mix(cCyan, cViolet, fract(seed * 3.7));
  vec3 biomeHue = mix(baseHue, uAccentColor * 2.05, clamp(0.25 + uAuroraStrength * 0.55 + uSpriteStorm * 0.45, 0.0, 0.78));
  biomeHue = mix(biomeHue, thinFilmPalette(seed + uTime * 0.12) * 1.9, uDiamondRain * 0.55 + uIridescence * 0.35);
  biomeHue = mix(biomeHue, vec3(0.35, 2.2, 2.4), clamp(sonarWave * 0.85, 0.0, 1.0));

  float intensity = (0.72 + uBiolumMult * 0.42 + uAuroraStrength * 0.32 + sonarWave * 2.2)
                  * (core + halo) * twinkle * lifeFade * exciteFade;

  fragColor = vec4(sanitizeOut(biomeHue * intensity), 0.0);
}
`;

// ============================================================================
// 11. SUBTLE CURLING ATMOSPHERIC MIST / SMOKE WRAP AROUND LOWER CREATURE TENDRILS
//     (Grazing-faded NormalBlending premultipliedAlpha: true -> zero side edges!)
// ============================================================================

export const CREATURE_MIST_VERT = /* glsl */ `
precision highp float;

in vec2 aMistData; // x: hangT (0 upper skirt -> 1 lower tip), y: layerSeed

uniform float uTime;
uniform float uPhase;
uniform float uStormIntensity;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec2 vUv;
out vec2 vMistData;

void main() {
  vUv = uv;
  vMistData = aMistData;

  vec3 pos = position;
  float hang = aMistData.x;
  float seed = aMistData.y;
  float t = uTime;

  float sway = hang * hang;
  float gust = 0.32 + uStormIntensity * 0.48;
  pos.x += (sin(t * 0.28 + uPhase + seed * 6.28 - hang * 3.6) * 0.16 + gust * 0.24) * sway;
  pos.z += (cos(t * 0.25 + uPhase + seed * 8.1 - hang * 3.2) * 0.15 + gust * 0.12) * sway;
  pos.xz *= 1.0 + sin(t * 0.20 + uPhase + seed * 5.0 + hang * 3.0) * 0.08;

  vec4 worldPos = modelMatrix * vec4(pos, 1.0);
  vWorldPos = worldPos.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

export const CREATURE_MIST_FRAG = /* glsl */ `
${COMMON_FRAG_HEADER}

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec2 vUv;
in vec2 vMistData;

layout(location = 0) out vec4 fragColor;

void main() {
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 N = normalize(vWorldNormal);
  float hang = vMistData.x;
  float seed = vMistData.y;

  float edgeSoft = safePow(clamp(abs(dot(N, V)), 0.0, 1.0), 2.6);
  float vEnv = safePow(sin(clamp(hang, 0.0, 1.0) * 3.14159265), 1.65);

  float flow = 0.24 + uWispCurl * 0.38;
  vec3 p = vWorldPos * 0.017 + vec3(uTime * flow + seed * 7.3, -uTime * 0.14, uTime * flow * 0.4);
  vec3 warp = vec3(
    fbm3D(p * 0.85 + vec3(3.1, 0.0, 1.7)) - 0.5,
    fbm3D(p * 0.85 + vec3(0.0, 5.2, 2.3)) - 0.5,
    fbm3D(p * 0.85 + vec3(1.9, 2.8, 4.1)) - 0.5
  );
  float smoke = fbm3D(p * 1.55 + warp * (1.45 + uWispCurl * 0.95));
  float fineBreakup = noise3D(p * 3.4 - warp * 1.8);
  float wispMask = smoothstep(0.45, 0.84, smoke * 0.78 + fineBreakup * 0.28);

  float camDist = length(vWorldPos - cameraPosition);
  float nearFade = smoothstep(38.0, 120.0, camDist);

  float alpha = wispMask * edgeSoft * vEnv * nearFade * uScaleFade
              * clamp(0.09 + uHazeAmount * 0.13 + uRainDensity * 0.08 + uFogBankDensity * 0.04, 0.07, 0.22);
  if (alpha < 0.008) discard;

  float sunAlign = safePow(max(dot(-V, uSunDir), 0.0), 3.0);
  float sonarWave = evalSonarWave(vWorldPos);
  vec3 mistCol = mix(uFogColor * 0.62, uSkyHorizon * 0.56 + uAmbientBottom * 0.35, 0.45)
               + uSunColor * (0.07 + sunAlign * 0.20) * (1.0 - uStormIntensity * 0.35)
               + uAuroraColorA * uAuroraStrength * 0.16
               + uAccentColor * (0.05 + uSpriteStorm * 0.10 + uIridescence * 0.08)
               + vec3(0.22, 1.35, 1.75) * sonarWave * 0.75;

  fragColor = vec4(sanitizeOut(mistCol) * alpha, alpha);
}
`;

