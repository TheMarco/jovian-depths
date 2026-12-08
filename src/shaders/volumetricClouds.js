/**
 * Infinite 3D Jovian Volumetric Cloudscape & Atmospheric Phenomena Shader (GLSL3 / WebGL2 MRT — V6)
 * - 4 Simultaneous Distinct Cloud Morphologies in ONE Vista (NO top, NO bottom):
 *     1. Endless Rolling Cumulus Cloud-Sea Floor (tight crisp cauliflower pillows to 4.6km horizon)
 *     2. Sweeping Colossal Curving Canyon Walls & Wind-Striated Flowing Vapor Cliffs
 *     3. Monumental Vertical Hyper-Granular Cauliflower Cumulonimbus Castles
 *     4. Long Wind-Sheared Diagonal Dark/Silver Stratus Ribbons & Sweeping Cirrus Arcs
 *   + Broad warped horizontal mid-canyon stratocumulus shelves for authentic airplane-in-cloud whiteout!
 * - Monumental 4,600m panoramic raymarch horizon via smooth geometric far-step growth (locked 40-60 FPS!).
 * - True 2-scale 3D divergence-free Curl-Noise advection + 4-scale Smoke-FBM & cauliflower florets +
 *   deep chiaroscuro shadow grounding + blazing HDR backlit golden/silver rims + 4-tap crepuscular god-rays.
 * - Multi-size starry deep-space twilight vault (Cosmos Twilight Canyon), volumetric 3D Jovian Aurora
 *   curtains, physically dispersed 22° Ice-Crystal Halo & Sun Dogs, nacreous iridescence, and swirling
 *   painted rust/ochre/cream planetary floor eddies.
 * - Strict Apple Metal HalfFloat NaN/Inf safety throughout.
 */

export const FULLSCREEN_VERT = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const VOLUMETRIC_CLOUDS_FRAG = /* glsl */ `
precision highp float;
precision highp sampler3D;

in vec2 vUv;
layout(location = 0) out vec4 fragColor;
layout(location = 1) out vec4 fragMeta;

uniform sampler3D uShapeTex;
uniform sampler3D uDetailTex;
uniform sampler3D uCurlTex;
uniform sampler2D uBlueNoiseTex;
uniform sampler2D uSceneDepth;

uniform vec2 uResolution;
uniform float uTime;
uniform int uFrame;
uniform int uMaxSteps;
uniform int uLightSteps;
uniform int uQualityLevel;

uniform vec3 uCameraPos;
uniform vec3 uWorldOffset;
uniform mat4 uInvProjection;
uniform mat4 uInvView;
uniform float uNear;
uniform float uFar;

// Atmosphere & Biome Palette Uniforms (Linear-HDR calibrated for Rec2020 AgX)
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uSkyAbyss;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform vec3 uCloudLit;
uniform vec3 uCloudMid;
uniform vec3 uCloudShadow;
uniform vec3 uAmbientTop;
uniform vec3 uAmbientBottom;
uniform vec3 uFogColor;
uniform vec3 uAuroraColorA;
uniform vec3 uAuroraColorB;
uniform vec3 uAccentColor;

// Approaching Horizon Atmospheric Front Uniforms (smooth gradual biome roll-in!)
uniform vec3 uFrontSkyHorizon;
uniform vec3 uFrontCloudTint;
uniform float uFrontStrength;
uniform vec3 uFrontDir;

// Biome Morphology & V6 Multi-Type Cloud Architecture Uniforms
uniform float uDensityScale;
uniform float uStrataScale;
uniform float uVortexStrength;
uniform float uHazeAmount;
uniform float uFogBankDensity;
uniform float uWindSpeed;
uniform float uStormIntensity;
uniform float uMoonVisibility;

uniform float uBillowSharpness;
uniform float uWispCurl;
uniform float uCirrusStreaks;
uniform float uCavernOpenness;
uniform float uTurbulenceFreq;
uniform float uAuroraStrength;
uniform float uAuroraPulse;
uniform float uSunDogHalo;
uniform float uIridescence;
uniform float uTurbulenceMult;
uniform float uFxMult;

uniform float uCanyonWallStrength;
uniform float uCastleTowerStrength;
uniform float uRibbonShearStrength;
uniform float uStarFieldStrength;

// Active HDR Lightning Bolts illuminating clouds locally from within
uniform vec4 uLightningPos[4];
uniform vec3 uLightningCol[4];

// Active Bioluminescent Sonar Pulse illuminating volumetric clouds in 3D
uniform vec3 uSonarOrigin;
uniform float uSonarRadius;
uniform float uSonarStrength;

const float PI = 3.14159265359;

float linearizeDepth(float d) {
  float z = d * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear));
}

float hgPhase(float cosTheta, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (4.0 * PI * pow(max(0.002, 1.0 + g2 - 2.0 * g * cosTheta), 1.5));
}

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

// ============================================================================
// V6 Infinite 4-Type Multi-Morphology Jovian Cloud Density Field (NO top, NO bottom!)
// Simultaneously layers in ONE panoramic vista:
//   A) Endless tight rolling cumulus cloud-sea floor
//   B) Sweeping colossal curving canyon walls with flowing wind-carved striations
//   C) Monumental vertical hyper-granular cauliflower cumulonimbus castles
//   D) Long wind-sheared diagonal dark/silver stratus ribbons & upper cirrus slashes
//   + Broad warped mid-canyon stratocumulus shelves for airplane cloud-entry whiteout!
// ============================================================================
float sampleCloudDensity(
  vec3 wp,
  float distToCam,
  bool highDetail,
  out float strataFactor,
  out float bandTintCue,
  out float detailAO,
  out float wispCue,
  out vec2 morphCue
) {
  float t = uTime * 0.018 * uWindSpeed;
  float turbBoost = clamp(uTurbulenceMult, 0.3, 2.2);
  float turbFreq = uTurbulenceFreq * (0.76 + 0.24 * turbBoost);
  float curlStrength = uWispCurl * (0.55 + 0.45 * turbBoost);

  // Zonal Jovian jet-stream shear across alternating atmospheric latitudes
  float beltWave = sin(wp.y * 0.0052 + wp.z * 0.00085);
  vec3 windOffset = vec3(
    t * (68.0 + 44.0 * beltWave),
    t * 3.8,
    t * (14.0 - 18.0 * beltWave)
  );
  vec3 p = wp + windOffset;

  // Macro domain flow + true 3D large-eddy curl warp (skip uCurlTex on coarse empty/far taps for max FPS!)
  vec4 macroNoise = texture(uShapeTex, p * 0.00022);
  vec3 curlMacro = vec3(0.0);
  if (highDetail && distToCam < 1050.0) {
    vec4 macroCurl = texture(uCurlTex, p * 0.00044 + vec3(t * 0.028, 0.0, -t * 0.018));
    curlMacro = (macroCurl.rgb - 0.5) * 2.0;
  }

  // Translation-invariant cyclonic vortex swirl (curving banded amphitheater walls in Great Red Cyclone!)
  float swirlExcess = max(0.0, uVortexStrength - 0.85);
  vec3 vortexWarp = vec3(0.0);
  if (swirlExcess > 0.01) {
    float vx = sin(p.z * 0.0020 + macroNoise.a * 2.8) + 0.45 * cos(p.x * 0.0013 - p.z * 0.0017);
    float vz = -sin(p.x * 0.0020 + macroNoise.r * 2.6) + 0.45 * sin(p.z * 0.0013 + p.x * 0.0017);
    float vy = sin((p.x - p.z) * 0.0014 + macroNoise.g * 2.0) * 0.30;
    vortexWarp = vec3(vx, vy, vz) * (145.0 * swirlExcess);
  }

  float warpAmp = 76.0 + 58.0 * uVortexStrength;
  vec3 flowWarp = (macroNoise.rgb - 0.5) * vec3(warpAmp, warpAmp * 0.34, warpAmp)
                + curlMacro * (50.0 * curlStrength)
                + vortexWarp;
  vec3 q = p + flowWarp;

  float cirrusMode = smoothstep(0.65, 1.38, uCirrusStreaks);
  float spireMode = 1.0 - smoothstep(0.68, 0.92, uStrataScale);
  float openFactor = clamp(uCavernOpenness, 0.22, 0.96);

  // Infinite repeating vertical cathedral canyon rhythm (~950m period — zero top, zero bottom!)
  // Phase aligned so y ~ 0 is a wide grand navigable canyon vista:
  // endless boiling cumulus sea below (-130m..-420m), sweeping canyon cliffs flanking & curving ahead,
  // dramatic upper sheared stratus ribbons & arched canopies high above (+340m..+620m)!
  float swirlTilt = swirlExcess * sin(p.x * 0.0016 + p.z * 0.0014) * 125.0;
  float deckWarpY = (macroNoise.a - 0.5) * 150.0 + (macroNoise.g - 0.5) * 78.0 + swirlTilt;
  float deckPhase = (p.y + deckWarpY + 62.0) * 0.0066 * uStrataScale;
  float deckCos = cos(deckPhase);
  float deckSin = sin(deckPhase);

  // Cosmos Twilight Canyon (Biome 10) & Polar Aurora starry-space upper vault carving:
  // In Cosmos Twilight (uStarFieldStrength > 0.5, low aurora), suppress repeating upper ceiling clouds
  // above the diagonal cliff crest (rising steeply on +X right) so upper-left & zenith open into
  // true pitch-black starry deep space (exact composition of 49372b37.jpg)!
  float twilightMode = smoothstep(0.55, 1.32, uStarFieldStrength) * (1.0 - smoothstep(0.25, 0.75, uAuroraStrength));
  float auroraOpenMode = smoothstep(0.65, 1.25, uAuroraStrength);
  float twilightCliffBias = 0.0;
  float upperSpaceCut = 1.0;
  if (twilightMode > 0.01) {
    // Diagonal cliff wall soars upward on the RIGHT (+X), while left & top open into pure starry void!
    float rightSlope = max(0.0, (wp.x + 85.0 + sin(wp.z * 0.0014) * 140.0) * 0.52);
    float ceilingY = 24.0 + rightSlope;
    float cutMask = 1.0 - smoothstep(ceilingY - 42.0, ceilingY + 68.0, wp.y);
    upperSpaceCut = mix(1.0, cutMask, twilightMode * 0.98);
    // Boost the soaring diagonal sandstone-gold vapor cliff on the right flank (+X)
    float rightWall = smoothstep(-20.0, 420.0, wp.x + sin(wp.z * 0.0014) * 140.0);
    twilightCliffBias = rightWall * cutMask * twilightMode;
  } else if (auroraOpenMode > 0.01) {
    float polarCut = 1.0 - smoothstep(145.0, 290.0, wp.y);
    upperSpaceCut = mix(1.0, polarCut, auroraOpenMode * 0.85);
  }

  // TYPE A: Endless Rolling Cumulus Cloud-Sea Floor (tight sunlit cauliflower pillows to 4.6km!)
  float deckLo = mix(0.46, -0.10, openFactor);
  float deckHi = mix(-0.40, -0.84, openFactor);
  float deckEnvelope = 1.0 - smoothstep(deckHi, deckLo, deckCos);
  // In Cosmos Twilight, ensure rich boiling sunlit cumulus sea below y < -55!
  if (twilightMode > 0.01) {
    float twilightFloor = 1.0 - smoothstep(-145.0, -45.0, wp.y + (macroNoise.g - 0.5) * 55.0);
    deckEnvelope = max(deckEnvelope * upperSpaceCut, twilightFloor * twilightMode);
  } else {
    deckEnvelope *= upperSpaceCut;
  }

  // Deep plunging planetary chasms carved cleanly through the cumulus sea (revealing swirling floor eddies!)
  vec3 chasmUvw = (q + vec3(240.0, 0.0, -180.0)) * 0.00028;
  float chasmSample = texture(uShapeTex, chasmUvw).r;
  float windowLo = mix(0.14, 0.46, openFactor);
  float windowHi = mix(0.54, 0.80, openFactor);
  float skyWindow = smoothstep(windowLo, windowHi, chasmSample);
  float cumulusSeaMask = deckEnvelope * mix(0.18, 0.94, max(skyWindow, twilightMode * 0.65)) * (1.0 - cirrusMode * 0.78);

  // TYPE B: Sweeping Colossal Curving Canyon Walls / Flowing Wind-Striated Vapor Cliffs!
  float canyonCliffMask = 0.0;
  float cliffStriation = 0.5;
  if (uCanyonWallStrength > 0.04 && cirrusMode < 0.92 && upperSpaceCut > 0.01) {
    float canyonCurveX = q.x + sin(q.z * 0.0011 + macroNoise.a * 1.5) * 330.0;
    float wallCos = cos((canyonCurveX - 245.0) * 0.00215);
    float diagTilt = clamp((p.y + 150.0) * 0.00095, -0.35, 0.42);
    float wallRaw = max(smoothstep(0.14 + diagTilt * 0.48, 0.82, -wallCos), twilightCliffBias * 1.15);
    if (wallRaw > 0.01) {
      // High-contrast alternating horizontal chocolate/caramel/cream strata tiers!
      float striaWave = 0.5 + 0.5 * sin(q.y * (0.032 + swirlExcess * 0.014) + sin(q.x * 0.0024 + q.z * 0.0020) * 4.4 + macroNoise.a * 5.8);
      float cliffRibs = texture(uShapeTex, vec3(q.x * 0.00040, q.y * 0.0022, q.z * 0.00046)).b;
      cliffStriation = smoothstep(0.16, 0.84, mix(striaWave, cliffRibs, 0.42));
      canyonCliffMask = wallRaw * (0.66 + 0.34 * cliffStriation)
                      * clamp(uCanyonWallStrength * 0.86, 0.0, 1.32)
                      * (1.0 - cirrusMode * 0.82) * upperSpaceCut;
    }
  }

  // TYPE C: Monumental Vertical Hyper-Granular Cauliflower Cumulonimbus Castles!
  float castleTowerMask = 0.0;
  if (uCastleTowerStrength > 0.04 && cirrusMode < 0.88 && upperSpaceCut > 0.01) {
    float canyonWave = -cos((q.x + 120.0) * (0.0038 + swirlExcess * 0.0011) + sin(q.z * 0.0018) * (1.1 + swirlExcess * 0.82));
    float canyonFlank = smoothstep(mix(-0.42, 0.06, openFactor), mix(0.48, 0.82, openFactor), canyonWave);
    if (canyonFlank > 0.01 || openFactor < 0.72) {
      float castleYFreq = mix(0.00027, 0.00017, spireMode);
      vec4 castleTex = texture(uShapeTex, vec3(q.x * 0.00072, q.y * castleYFreq, q.z * 0.00072));
      float castleBody = castleTex.r * 0.56 + castleTex.g * 0.44;
      float castleThresh = mix(0.45, 0.62, openFactor);
      castleTowerMask = smoothstep(castleThresh, castleThresh + 0.28, castleBody)
                      * mix(0.28, 1.0, canyonFlank)
                      * clamp(uCastleTowerStrength * 0.82, 0.0, 1.22)
                      * (1.0 - cirrusMode * 0.88) * upperSpaceCut;
    }
  }

  // TYPE D: Long Wind-Sheared Diagonal Dark/Silver Stratus Ribbons (thick >=55m vertical profile -> ZERO slicing dots!)
  float shearRibbonMask = 0.0;
  float ribbonAmt = clamp(uRibbonShearStrength * 0.56 + uCirrusStreaks * 0.44, 0.0, 1.35);
  if (ribbonAmt > 0.16 && upperSpaceCut > 0.02) {
    float ribSheetCos = cos(deckPhase - 1.35 + (macroNoise.g - 0.5) * 1.35);
    float ribSheetBand = smoothstep(0.18, 0.88, ribSheetCos);
    if (ribSheetBand > 0.01) {
      vec3 ribUvw = vec3(
        (q.x * 0.82 + q.z * 0.57) * 0.00026 + t * 0.10,
        q.y * 0.0020 + sin(q.x * 0.0014) * 0.28,
        (-q.x * 0.57 + q.z * 0.82) * 0.00048 - t * 0.05
      );
      float ribTex = texture(uShapeTex, ribUvw).b;
      shearRibbonMask = smoothstep(0.44, 0.84, ribTex) * ribSheetBand * clamp(ribbonAmt * 0.76, 0.0, 0.90) * upperSpaceCut;
    }
  }

  // TYPE E: Broad, heavily domain-warped horizontal mid-canyon stratocumulus shelves (airplane cloud-entry!)
  float bankPx = (q.x + 260.0) * 0.0040;
  float bankPz = (q.z + 390.0) * 0.0040;
  float bankPy = (q.y + (macroNoise.a - 0.5) * 145.0) * 0.0135;
  float shelfVert = smoothstep(0.20, 0.85, 0.5 + 0.5 * cos(bankPy));
  float bankWave = cos(bankPx) * cos(bankPz) + 0.34 * (macroNoise.g - 0.5) + 0.22 * (macroNoise.r - 0.5);
  float midCanyonBank = smoothstep(0.36, 0.90, bankWave) * shelfVert * (1.0 - cirrusMode * 0.68) * upperSpaceCut;

  // Combine ALL 4 distinct morphologies + navigable mid-canyon shelves into one unified infinite field!
  float macroMask = clamp(
    cumulusSeaMask + canyonCliffMask * 0.94 + castleTowerMask * 0.94 + shearRibbonMask * 0.86 + midCanyonBank * 0.86,
    0.0,
    1.0
  );

  // Fast early-out BEFORE sampling primary 3D shapes when clearly in open canyon air -> big FPS boost!
  strataFactor = 0.5;
  bandTintCue = 0.5;
  detailAO = 1.0;
  wispCue = 0.5;
  morphCue = vec2(0.0);
  if (macroMask <= 0.015) return 0.0;

  // Smooth distance-anti-aliased 3D shape sampling: fade tight high-frequency sea pillows (0.00134)
  // smoothly into clean macro scale (0.00052) across 550m..1850m -> ZERO floor checkerboard stippling!
  float pillowLod = 1.0 - smoothstep(550.0, 1850.0, distToCam);
  vec4 stratShape = texture(uShapeTex, vec3(q.x * 0.00048, q.y * (0.00125 + cirrusMode * 0.0014), q.z * 0.00056));
  vec4 shapeSample = stratShape;
  float castleWeight = clamp(castleTowerMask * 0.95 + cumulusSeaMask * 0.55 - shearRibbonMask * 0.65, 0.0, 1.0) * pillowLod;
  if (castleWeight > 0.02) {
    vec4 seaShape = texture(uShapeTex, vec3(q.x * 0.00130, q.y * 0.00112, q.z * 0.00130));
    shapeSample = mix(stratShape, seaShape, castleWeight);
  }

  float billowMix = clamp(uBillowSharpness * 0.64, 0.14, 0.88);
  float smokeBase = mix(shapeSample.g * 0.60 + shapeSample.r * 0.40, shapeSample.r * 0.58 + shapeSample.g * 0.42, billowMix);
  float cliffShaped = mix(smokeBase, smokeBase * 0.66 + cliffStriation * 0.34, clamp(canyonCliffMask * 0.85, 0.0, 0.78));
  float baseShape = mix(cliffShaped, shapeSample.b * 0.72 + shapeSample.g * 0.28, clamp(shearRibbonMask * 0.85 + cirrusMode * 0.52, 0.0, 0.90));

  float baseCov = mix(0.86, 0.65, openFactor);
  float coverage = clamp(macroMask * (baseCov + uStormIntensity * 0.10 - cirrusMode * 0.12 + midCanyonBank * 0.14), 0.0, 0.95);
  float threshold = 1.0 - coverage;
  float d = (baseShape - threshold) / max(0.24, coverage);

  strataFactor = clamp(
    0.46 + 0.42 * (-deckSin) + (shapeSample.g - 0.5) * 0.48 + castleTowerMask * 0.24 + canyonCliffMask * 0.16,
    0.0,
    1.0
  );
  float zonalBand = 0.5 + 0.5 * sin(q.y * (0.018 + swirlExcess * 0.009) + macroNoise.a * 4.8 + chasmSample * 2.4);
  bandTintCue = clamp(mix(zonalBand, cliffStriation, clamp(canyonCliffMask * 0.88, 0.0, 0.85)), 0.0, 1.0);
  detailAO = mix(0.52, 1.16, shapeSample.g * 0.60 + shapeSample.r * 0.40);
  wispCue = clamp(cirrusMode * 0.60 + shearRibbonMask * 0.55 + (1.0 - smoothstep(0.02, 0.32, d)) * 0.65, 0.0, 1.0);
  morphCue = vec2(
    clamp(canyonCliffMask * 1.1, 0.0, 1.0),
    clamp((castleTowerMask + cumulusSeaMask * 0.72) * (1.0 - shearRibbonMask * 0.7), 0.0, 1.0) * pillowLod
  );

  if (d <= 0.001) return 0.0;
  d = clamp(d, 0.0, 1.28);

  // ==========================================================================
  // MULTI-SCALE 3D CURL-ADVECTED SMOKE & HYPER-GRANULAR CAULIFLOWER EROSION
  // Dense sunlit castle/sea domes show crisp multi-scale rocky cauliflower florets;
  // Canyon cliffs show flowing wind-carved ridges; edges shred into feathery smoke wisps!
  // ==========================================================================
  if (highDetail) {
    vec3 tFlow = vec3(t * 0.46, t * 0.09, -t * 0.24);

    // 1. Medium-scale divergence-free 3D curl advection (rolling Kelvin-Helmholtz swirls!)
    vec4 curlSample1 = texture(uCurlTex, p * (0.0018 * turbFreq) + tFlow * 0.32);
    vec3 curl1 = (curlSample1.rgb - 0.5) * 2.0;
    float vorticity1 = curlSample1.a;
    vec3 pCurl1 = p + curl1 * (27.5 * curlStrength);

    // Anisotropic stretch on sheared ribbons & striated canyon cliffs vs isotropic cauliflower on castles!
    float shearAniso = clamp(cirrusMode * 0.85 + shearRibbonMask * 0.78 + canyonCliffMask * 0.38 + swirlExcess * 0.20, 0.0, 0.92);
    vec3 detailAniso = mix(vec3(1.0), vec3(0.58, 1.85, 0.72), shearAniso);

    // 2. Medium turbulent smoke + hyper-granular Worley cauliflower florets
    vec4 det1 = texture(uDetailTex, (pCurl1 * detailAniso) * (0.0056 * turbFreq) + tFlow * 0.68);
    float midWisp = det1.g * 0.44 + det1.b * 0.32 + det1.a * 0.24;
    float fineSmoke = midWisp;
    float fineCrease = det1.a;
    float microFloret = det1.r;

    // 3. Fine curl-advected wispy tendrils & granular cumulus florets (< 920m)
    if (distToCam < 920.0) {
      float midFade = 1.0 - smoothstep(540.0, 920.0, distToCam);
      vec4 curlSample2 = texture(uCurlTex, pCurl1 * (0.0056 * turbFreq) + tFlow * 0.88);
      vec3 curl2 = (curlSample2.rgb - 0.5) * 2.0;
      vec3 pCurl2 = pCurl1 + curl2 * (9.5 * curlStrength);

      vec4 det2 = texture(uDetailTex, (pCurl2 * detailAniso) * (0.0185 * turbFreq) + tFlow * 1.28);
      float w2 = det2.g * 0.36 + det2.b * 0.38 + det2.a * 0.26;
      fineSmoke = mix(midWisp, w2, 0.64 * midFade);
      fineCrease = mix(det1.a, det1.a * 0.42 + det2.a * 0.58, midFade);
      microFloret = mix(det1.r, det1.r * 0.50 + det2.r * 0.50, midFade);

      // 4. Ultra-fine close-range torn smoky rags (< 340m)
      if (distToCam < 340.0) {
        float nearFade = 1.0 - smoothstep(110.0, 340.0, distToCam);
        vec4 det3 = texture(uDetailTex, (pCurl2 + curl2 * 3.8) * (0.045 * turbFreq) + tFlow * 1.95);
        fineSmoke = mix(fineSmoke, fineSmoke * 0.48 + (det3.b * 0.58 + det3.g * 0.42) * 0.52, nearFade * 0.72);
        fineCrease = mix(fineCrease, fineCrease * 0.50 + det3.a * 0.50, nearFade * 0.70);
      }
    }

    // Castles & rolling cumulus sea get hyper-granular bumpy Worley cauliflower florets + ridged creases;
    // Outer edges & ribbons shred aggressively into curling feathery smoke wisps!
    float castleSharp = clamp((uBillowSharpness * 0.68 + morphCue.y * 0.24) * (1.0 - cirrusMode * 0.85), 0.08, 0.94);
    float billowCore = mix(det1.g * 0.42 + fineCrease * 0.58, microFloret * 0.58 + fineCrease * 0.42, castleSharp);
    float coreMask = smoothstep(0.08, 0.62, d);
    float smokeComposite = mix(fineSmoke, billowCore * 0.64 + fineSmoke * 0.36, coreMask);

    float edgeWeight = 1.0 - smoothstep(0.0, 0.78, d);
    float erodeStrength = (0.72 + 0.24 * curlStrength + 0.14 * vorticity1) * (0.28 + 0.72 * edgeWeight);
    d = d - (1.0 - smokeComposite) * erodeStrength;

    // Carve genuine internal turbulent smoke pockets & granular cumulus bumps
    float internalMod = mix(0.54, 1.46, smokeComposite * 0.52 + fineCrease * 0.48);
    d *= mix(1.0, internalMod, 0.66);

    // High-contrast chiaroscuro micro-occlusion for photographic rocky cumulus & smoky crevices!
    detailAO = mix(0.30, 1.38, smokeComposite * 0.48 + fineCrease * 0.52);
    wispCue = clamp((1.0 - smoothstep(0.01, 0.28, d)) * 0.78 + vorticity1 * 0.35 + cirrusMode * 0.45 + shearRibbonMask * 0.35, 0.0, 1.0);
  } else if (distToCam < 1650.0) {
    // Smooth anti-aliased mid-horizon granularity (fades cleanly before far step growth -> ZERO floor dots!)
    float farFade = 1.0 - smoothstep(950.0, 1650.0, distToCam);
    vec4 midDet = texture(uDetailTex, q * 0.0034);
    float farGran = mix(midDet.g * 0.5 + midDet.a * 0.5, midDet.r * 0.55 + midDet.a * 0.45, morphCue.y * 0.75);
    d = d - (1.0 - farGran) * 0.28 * farFade * (1.0 - smoothstep(0.0, 0.75, d));
    detailAO = mix(0.54, 1.18, mix(0.65, farGran, farFade));
  }

  return max(0.0, d) * 1.40 * uDensityScale;
}

// ============================================================================
// Ultra-Lean 3-Tap Macro Cloud Density for Long-Range Sun Shadows (i >= 1) & God-Rays
// ============================================================================
float sampleCloudMacroFast(vec3 wp) {
  float t = uTime * 0.018 * uWindSpeed;
  float beltWave = sin(wp.y * 0.0052 + wp.z * 0.00085);
  vec3 p = wp + vec3(t * (68.0 + 44.0 * beltWave), t * 3.8, t * (14.0 - 18.0 * beltWave));

  vec4 macroNoise = texture(uShapeTex, p * 0.00022);
  float swirlExcess = max(0.0, uVortexStrength - 0.85);
  float warpAmp = 76.0 + 58.0 * uVortexStrength;
  vec3 q = p + (macroNoise.rgb - 0.5) * vec3(warpAmp, warpAmp * 0.34, warpAmp);

  float cirrusMode = smoothstep(0.65, 1.38, uCirrusStreaks);
  float openFactor = clamp(uCavernOpenness, 0.22, 0.96);

  float twilightMode = smoothstep(0.55, 1.32, uStarFieldStrength) * (1.0 - smoothstep(0.25, 0.75, uAuroraStrength));
  float rightSlope = max(0.0, (wp.x + 85.0 + sin(wp.z * 0.0014) * 140.0) * 0.52);
  float upperSpaceCut = mix(1.0, 1.0 - smoothstep(rightSlope - 18.0, rightSlope + 92.0, wp.y), twilightMode * 0.98);

  float swirlTilt = swirlExcess * sin(p.x * 0.0016 + p.z * 0.0014) * 125.0;
  float deckWarpY = (macroNoise.a - 0.5) * 150.0 + (macroNoise.g - 0.5) * 78.0 + swirlTilt;
  float deckPhase = (p.y + deckWarpY + 62.0) * 0.0066 * uStrataScale;
  float deckLo = mix(0.46, -0.10, openFactor);
  float deckHi = mix(-0.40, -0.84, openFactor);
  float deckEnvelope = (1.0 - smoothstep(deckHi, deckLo, cos(deckPhase))) * upperSpaceCut;

  float canyonCurveX = q.x + sin(q.z * 0.0011 + macroNoise.a * 1.5) * 330.0;
  float wallCos = cos((canyonCurveX - 245.0) * 0.00215);
  float diagTilt = clamp((p.y + 150.0) * 0.00095, -0.35, 0.42);
  float canyonCliffMask = smoothstep(0.16 + diagTilt * 0.52, 0.84, -wallCos)
                        * clamp(uCanyonWallStrength * 0.74, 0.0, 1.05) * (1.0 - cirrusMode * 0.82) * upperSpaceCut;

  float bankPx = (q.x + 260.0) * 0.0040;
  float bankPz = (q.z + 390.0) * 0.0040;
  float bankPy = (q.y + (macroNoise.a - 0.5) * 145.0) * 0.0135;
  float midCanyonBank = smoothstep(0.36, 0.90, cos(bankPx) * cos(bankPz) + 0.34 * (macroNoise.g - 0.5))
                      * smoothstep(0.20, 0.85, 0.5 + 0.5 * cos(bankPy)) * (1.0 - cirrusMode * 0.68) * upperSpaceCut;

  float macroMask = clamp(
    deckEnvelope * (0.28 + 0.72 * macroNoise.r) * (1.0 - cirrusMode * 0.70)
    + canyonCliffMask * 0.88
    + (1.0 - cirrusMode) * 0.24 * macroNoise.g * clamp(uCastleTowerStrength, 0.3, 1.3) * upperSpaceCut
    + midCanyonBank * 0.84,
    0.0,
    1.0
  );
  if (macroMask <= 0.02) return 0.0;

  vec4 shapeSample = texture(uShapeTex, vec3(q.x * 0.00072, q.y * (0.00105 + cirrusMode * 0.0012), q.z * 0.00072));
  float billowMix = clamp(uBillowSharpness * 0.64, 0.14, 0.88);
  float smokeBase = mix(shapeSample.g * 0.60 + shapeSample.r * 0.40, shapeSample.r * 0.58 + shapeSample.g * 0.42, billowMix);
  float baseShape = mix(smokeBase, shapeSample.b * 0.72 + shapeSample.g * 0.28, clamp(uCirrusStreaks * 0.56, 0.0, 0.88));

  float baseCov = mix(0.86, 0.65, openFactor);
  float coverage = clamp(macroMask * (baseCov + uStormIntensity * 0.10 - cirrusMode * 0.12 + midCanyonBank * 0.14), 0.0, 0.95);
  float d = (baseShape - (1.0 - coverage)) / max(0.24, coverage);
  return max(0.0, d) * 1.18 * uDensityScale;
}

// ============================================================================
// Layered 3D Curl-Textured Rolling Fog Blankets & Valley Mist Banks
// ============================================================================
float sampleVolumetricFogBank(vec3 wp, float distToCam, out float fogWispCue) {
  fogWispCue = 0.5;
  float effFog = uFogBankDensity * (0.42 + 0.58 * clamp(uFxMult, 0.0, 1.8));
  if (effFog <= 0.14 || distToCam < 14.0 || distToCam > 1150.0) return 0.0;

  float t = uTime * 0.022 * uWindSpeed;
  vec3 fp = wp + vec3(t * 92.0, t * 4.5, -t * 26.0);

  float valleyWave = 0.5 + 0.5 * sin((wp.y + sin(wp.x * 0.0021 + wp.z * 0.0018) * 98.0 + 90.0) * 0.0108 * uStrataScale);
  float layerMask = smoothstep(0.26, 0.88, valleyWave);
  if (layerMask <= 0.01) return 0.0;

  vec4 fMacro = texture(uShapeTex, vec3(fp.x * 0.00054, fp.y * 0.00168, fp.z * 0.00054));
  float bankShape = fMacro.g * 0.54 + fMacro.b * 0.46;
  float bankDensity = smoothstep(0.38, 0.82, bankShape) * layerMask;
  if (bankDensity <= 0.002) return 0.0;

  fogWispCue = bankShape;

  if (distToCam < 460.0) {
    float nearW = 1.0 - smoothstep(260.0, 460.0, distToCam);
    vec3 fWarp = (fMacro.rgb - 0.5) * (36.0 * clamp(uTurbulenceMult, 0.4, 2.0));
    vec4 fDet = texture(uDetailTex, (fp + fWarp) * 0.0044 + vec3(t * 0.25, 0.0, -t * 0.14));
    float wisps = fDet.g * 0.52 + fDet.b * 0.48;
    bankDensity *= mix(1.0, smoothstep(0.18, 0.86, wisps) * 1.36, nearW * 0.78);
    fogWispCue = mix(bankShape, wisps, nearW * 0.65);
  }

  float distEnv = smoothstep(14.0, 62.0, distToCam) * (1.0 - smoothstep(820.0, 1150.0, distToCam));
  return bankDensity * effFog * distEnv;
}

// ============================================================================
// Multi-Scale Light March toward Sun (Micro-Floret Slope + Deep Self-Shadowing)
// ============================================================================
float marchSunOpticalDepth(vec3 wp, vec3 sunDir, float distToCam, out float dSunMicro, out float dSunMid) {
  float tau = 0.0;
  float dist = 5.4;
  float stepLen = 12.6;
  float ds, db, dao, dw;
  vec2 dm;
  dSunMicro = 0.0;
  dSunMid = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= uLightSteps) break;
    float d;
    if (i == 0) {
      d = sampleCloudDensity(wp + sunDir * dist, distToCam + dist, distToCam < 620.0, ds, db, dao, dw, dm);
      dSunMicro = d;
    } else {
      d = sampleCloudMacroFast(wp + sunDir * dist);
      if (i == 1) dSunMid = d;
    }
    tau += d * stepLen;
    dist += stepLen;
    stepLen *= 1.80;
  }
  return tau;
}

// ============================================================================
// Volumetric 3D Shimmering Jovian Aurora Curtains (8 blue-noise jittered steps)
// ============================================================================
vec3 sampleVolumetricAurora(vec3 rd, float jitter) {
  float effAurora = (uAuroraStrength + uAuroraPulse * 0.85) * uFxMult;
  if (effAurora <= 0.015 || rd.y < -0.06) return vec3(0.0);

  vec3 accum = vec3(0.0);
  vec2 worldDrift = (uCameraPos.xz + uWorldOffset.xz) * 0.00011;
  float horizonMask = smoothstep(-0.02, 0.16, rd.y);
  float tAnim = uTime * 0.11;

  const int AURORA_STEPS = 8;
  for (int i = 0; i < AURORA_STEPS; i++) {
    float frac = (float(i) + jitter) / float(AURORA_STEPS);
    float alt = 0.48 + frac * 1.18;
    float denom = max(rd.y + 0.16, 0.14);
    vec2 proj = (rd.xz / denom) * alt + worldDrift;

    vec3 curlUvw = vec3(proj.x * 0.24 + tAnim * 0.11, frac * 0.22 + tAnim * 0.05, proj.y * 0.24 - tAnim * 0.08);
    vec2 warp = (texture(uCurlTex, curlUvw).rg - 0.5) * 1.25;
    vec2 pA = proj + warp * 0.48;

    float wave1 = sin(pA.x * 2.15 + sin(pA.y * 1.45 + tAnim * 0.72) * 1.55 + tAnim * 0.48);
    float wave2 = sin(pA.y * 1.85 - pA.x * 1.10 + cos(pA.x * 1.35 - tAnim * 0.58) * 1.35 - tAnim * 0.36);
    float w1 = wave1 * 4.4;
    float w2 = wave2 * 4.8;
    float ridge1 = exp(-(w1 * w1));
    float ridge2 = exp(-(w2 * w2)) * 0.72;
    float curtain = pow(clamp(ridge1 + ridge2, 1e-5, 1.0), 2.2);

    if (curtain > 0.015) {
      float rayStreak = texture(uDetailTex, vec3(pA.x * 0.95 + tAnim * 0.14, frac * 0.14, pA.y * 0.95 - tAnim * 0.09)).b;
      float raySpark = pow(max(1e-5, smoothstep(0.22, 0.88, rayStreak)), 1.45);

      float vertProfile = smoothstep(0.0, 0.16, frac) * pow(max(1e-5, 1.0 - frac), 0.95);
      float edgeD = (frac - 0.15) / 0.10;
      float lowerEdgeFlare = exp(-(edgeD * edgeD)) * 1.25;

      vec3 col = mix(uAuroraColorA * 1.55, uAuroraColorB * 1.65, smoothstep(0.24, 0.78, frac));
      col += uAuroraColorA * lowerEdgeFlare * 0.55;

      float distFade = exp(-length(proj - worldDrift) * 0.24);
      accum += col * curtain * (0.28 + 1.35 * raySpark) * (vertProfile + lowerEdgeFlare * 0.24) * distFade;
    }
  }

  vec3 rawAurora = accum * (effAurora * horizonMask * (2.45 / float(AURORA_STEPS)) * (1.0 + uAuroraPulse * 0.50));
  return rawAurora / (1.0 + rawAurora * 0.26);
}

// ============================================================================
// Physically Dispersed 22° Ice-Crystal Solar Halo, Parhelia (Sun Dogs),
// Upper Tangent Arc & Subtle Parhelic Circle!
// ============================================================================
vec3 sampleIceHalo(vec3 rd) {
  float strength = uSunDogHalo * uFxMult * (1.0 - uStormIntensity * 0.55);
  if (strength <= 0.015) return vec3(0.0);

  float cosGamma = clamp(dot(rd, uSunDir), -1.0, 1.0);
  if (cosGamma < 0.74) return vec3(0.0);

  float deg = degrees(acos(cosGamma));

  float dR = deg - 21.55;
  float dG = deg - 21.95;
  float dB = deg - 22.45;
  float hR = dR >= 0.0 ? exp(-dR * 0.72) : exp(dR * 3.6);
  float hG = dG >= 0.0 ? exp(-dG * 0.76) : exp(dG * 3.6);
  float hB = dB >= 0.0 ? exp(-dB * 0.82) : exp(dB * 3.6);
  float ringEnv = smoothstep(19.6, 21.3, deg) * (1.0 - smoothstep(23.2, 26.8, deg));
  vec3 halo22 = vec3(hR * 1.18, hG * 1.02, hB * 1.12) * ringEnv * 0.78;

  vec3 sunRight = normalize(cross(vec3(0.0, 1.0, 0.0), uSunDir));
  vec3 sunUp = cross(uSunDir, sunRight);
  float azimX = dot(rd, sunRight);
  float elevY = dot(rd, sunUp);

  float eH = elevY / 0.055;
  float horizAlign = exp(-(eH * eH));
  float dogRing = smoothstep(20.6, 22.0, deg) * exp(-max(0.0, deg - 22.2) * 0.42);
  float dogSide = smoothstep(0.24, 0.36, abs(azimX));
  vec3 dogPrism = mix(vec3(1.55, 0.68, 0.28), vec3(1.15, 1.32, 1.65), smoothstep(21.4, 23.6, deg));
  vec3 sunDogs = dogPrism * horizAlign * dogRing * dogSide * 2.65;

  float aT = azimX / 0.16;
  float topMask = smoothstep(0.26, 0.38, elevY) * exp(-(aT * aT));
  vec3 upperArc = vec3(1.25, 1.18, 1.05) * ringEnv * topMask * 0.95;

  float eP = elevY / 0.018;
  float parhelic = exp(-(eP * eP)) * smoothstep(0.78, 0.96, cosGamma) * 0.16;

  float mistMod = 0.78 + 0.22 * texture(uShapeTex, vec3(rd.x * 2.2, rd.y * 3.8, rd.z * 2.2)).b;
  vec3 sunTint = mix(vec3(1.0), normalize(max(uSunColor, vec3(0.01))) * 1.4, 0.45);
  return (halo22 + sunDogs + upperArc + vec3(parhelic)) * sunTint * mistMod * strength;
}

// ============================================================================
// Multi-Size High-Altitude Starry Space Vault (Cosmos Twilight Canyon & Polar Night!)
// Pure 3D direction projection -> ZERO zenith pole seam!
// ============================================================================
vec3 sampleStarField(vec3 rd) {
  float starVis = clamp(uStarFieldStrength, 0.0, 1.5);
  if (starVis <= 0.04 || rd.y < -0.02) return vec3(0.0);

  float elevFade = smoothstep(0.0, 0.26, rd.y);
  // Perspective-stable dome coordinates (zero pole stretch straight up!)
  vec2 dome = rd.xz / (rd.y + 0.42);
  vec3 stars = vec3(0.0);

  // Layer 1: Dense faint pinpoint cosmic dust stars
  vec2 g1 = dome * 245.0;
  float r1 = hash21(floor(g1));
  if (r1 > 0.986) {
    vec2 f1 = fract(g1) - 0.5;
    float d1 = exp(-dot(f1, f1) * 44.0);
    vec3 c1 = mix(vec3(0.78, 0.88, 1.15), vec3(1.15, 0.96, 0.78), fract(r1 * 57.3));
    stars += c1 * d1 * 1.05;
  }

  // Layer 2: Crisp medium bright stars with subtle atmospheric scintillation
  vec2 g2 = dome * 135.0 + vec2(17.3, -9.1);
  float r2 = hash21(floor(g2));
  if (r2 > 0.991) {
    vec2 f2 = fract(g2) - 0.5;
    float d2 = exp(-dot(f2, f2) * 32.0);
    float tw2 = 0.76 + 0.24 * sin(uTime * 2.6 + r2 * 820.0);
    vec3 c2 = mix(vec3(0.84, 0.95, 1.25), vec3(1.28, 1.02, 0.78), fract(r2 * 91.7));
    stars += c2 * d2 * tw2 * 2.35;
  }

  // Layer 3: Rare sparkling hero stars (subtle pinpoint halo)
  vec2 g3 = dome * 58.0 + vec2(-23.7, 31.4);
  float r3 = hash21(floor(g3));
  if (r3 > 0.9945) {
    vec2 f3 = fract(g3) - 0.5;
    float d3 = exp(-dot(f3, f3) * 26.0) + exp(-dot(f3, f3) * 6.5) * 0.22;
    float tw3 = 0.82 + 0.18 * sin(uTime * 1.9 + r3 * 640.0);
    vec3 c3 = mix(vec3(0.92, 0.98, 1.35), vec3(1.38, 1.14, 0.84), fract(r3 * 43.9));
    stars += c3 * d3 * tw3 * 3.4;
  }

  // Faint whisper of high-altitude Jovian gossamer ring arc across Cosmos Twilight space vault
  if (starVis > 1.05) {
    float ringPlane = rd.y * 0.78 + rd.x * 0.44 - rd.z * 0.18 - 0.36;
    float ringBand = exp(-(ringPlane * ringPlane) * 280.0) * smoothstep(0.08, 0.42, rd.y);
    stars += vec3(0.28, 0.22, 0.16) * ringBand * (starVis - 1.0) * 0.65;
  }

  return stars * elevFade * starVis;
}

// ============================================================================
// Infinite 3D Jovian Atmospheric Backdrop (pure 3D ray directions -> ZERO pole seams!)
// Features: Multi-size Starry Vault, Swirling Painted Rust/Ochre/Cream Planetary Floor,
// High-Altitude Sheared Cirrus Arcs, 3D Auroras, 22° Ice Halo, & Approaching Front!
// ============================================================================
vec3 sampleAtmosphericBackdrop(vec3 rd, float jitter, float frontAlign) {
  float up = rd.y;
  // Tight crisp twilight space transition when uStarFieldStrength > 1.0 (Cosmos 49372b37.jpg -> true pitch-black space!)
  float twilightSharp = smoothstep(0.85, 1.38, uStarFieldStrength) * (1.0 - smoothstep(0.25, 0.75, uAuroraStrength));
  float zenithCurveHi = mix(0.50, 0.14, twilightSharp);
  vec3 upperGrad = mix(uSkyHorizon, uSkyZenith, smoothstep(-0.04, zenithCurveHi, up));
  vec3 lowerGrad = mix(uSkyHorizon * 0.72, uSkyAbyss, 1.0 - smoothstep(-0.55, 0.05, up));
  vec3 sky = mix(lowerGrad, upperGrad, smoothstep(-0.14, 0.14, up));

  // Approaching atmospheric biome front glows softly along the distant horizon first!
  if (uFrontStrength > 0.005) {
    float horizBand = 1.0 - smoothstep(0.04, 0.52, abs(up));
    float frontMix = clamp(uFrontStrength * (0.42 + 0.58 * frontAlign) * horizBand * 0.76, 0.0, 0.78);
    sky = mix(sky, uFrontSkyHorizon, frontMix);
  }

  // Crisp multi-size starfield in stratospheric twilight & polar aurora vaults!
  sky += sampleStarField(rd);

  // Sweeping high-altitude diagonal sheared cirrus arcs (suppressed cleanly in pitch-black twilight space!)
  float clearSpaceMask = 1.0 - max(
    smoothstep(0.45, 1.15, uAuroraStrength) * 0.74,
    twilightSharp * 0.96
  );
  vec3 cirrusCoord = vec3(
    (rd.x * 0.84 + rd.z * 0.54) * 1.75 + sin(rd.y * 5.2 + uTime * 0.012) * 0.34 + uTime * 0.0020,
    rd.y * 3.8,
    (-rd.x * 0.54 + rd.z * 0.84) * 2.15 - uTime * 0.0012
  );
  vec4 farSample = texture(uShapeTex, cirrusCoord);
  float fineCirrus = texture(uDetailTex, cirrusCoord * 2.8).b;
  float cirrusWeight = (0.24 + 0.44 * clamp(uCirrusStreaks + uRibbonShearStrength * 0.32, 0.0, 1.6)) * clearSpaceMask;
  float cirrusStreak = smoothstep(0.42, 0.84, farSample.b * 0.60 + fineCirrus * 0.40) * smoothstep(-0.02, 0.38, up);
  vec3 cirrusCol = mix(uSkyHorizon * 0.96, uCloudLit * 1.18, 0.68);
  sky = mix(sky, cirrusCol, clamp(cirrusStreak * cirrusWeight * (1.0 - uStormIntensity * 0.36), 0.0, 0.72));

  // Distant painted Jovian cloud belts stretching to the 4.6km horizon (kept below space horizon in Twilight Canyon!)
  float farBeltWave = 0.5 + 0.5 * sin(rd.y * 16.0 + farSample.a * 4.0 + sin(rd.x * 3.5) * 0.85);
  float beltTex = texture(uShapeTex, vec3(rd.x * 2.2 + uTime * 0.002, rd.y * 3.2, rd.z * 2.2)).g;
  float farBelt = smoothstep(0.24, 0.78, beltTex * 0.62 + farBeltWave * 0.38);
  vec3 beltCol = mix(uCloudShadow * 1.45, mix(uCloudMid * 0.88, uCloudLit * 0.92, farBeltWave), beltTex);
  if (uFrontStrength > 0.005) {
    beltCol = mix(beltCol, uFrontCloudTint * 0.88, clamp(uFrontStrength * (0.35 + 0.65 * frontAlign) * 0.72, 0.0, 0.75));
  }
  float beltUpperFade = 1.0 - smoothstep(mix(0.14, -0.02, twilightSharp), mix(0.58, 0.10, twilightSharp), up);
  sky = mix(sky, beltCol, farBelt * 0.40 * beltUpperFade);

  // Deep swirling painted rust/ochre/cream anticyclonic planetary floor eddies below (f534dc7d.jpg!)
  if (up < -0.02) {
    float abyssMask = 1.0 - smoothstep(-0.68, -0.04, up);
    vec2 floorProj = rd.xz / max(0.18, -up + 0.16);
    vec3 eddyCurl = (texture(uCurlTex, vec3(floorProj.x * 0.28 + uTime * 0.004, 0.35, floorProj.y * 0.28)).rgb - 0.5) * 1.6;
    vec2 fp = floorProj + eddyCurl.xz * 0.65;

    // Curved banded zonal rivers + painted dual-lobed rust/amber vortex spirals!
    float radialCurve = length(fp + vec2(0.85, -0.45));
    float curvedBands = 0.5 + 0.5 * sin(radialCurve * 7.5 + eddyCurl.y * 3.2 - uTime * 0.04);
    float eddyCore1 = exp(-dot(fp - vec2(0.15, -0.55), fp - vec2(0.15, -0.55)) * 4.2);
    float swirlSpiral = 0.5 + 0.5 * sin(radialCurve * 15.0 + (fp.x - 0.15) * 4.2 - (fp.y + 0.55) * 3.6 + eddyCurl.x * 4.2);
    float floorDetail = texture(uDetailTex, vec3(fp.x * 0.85, 0.5, fp.y * 0.85)).a;

    vec3 rustEddyCol = mix(uCloudMid * 0.92, mix(uAccentColor * 0.88, uCloudLit * 0.82, curvedBands), 0.30 + 0.48 * swirlSpiral);
    vec3 bandedFloor = mix(uSkyAbyss * 0.82, mix(uCloudShadow * 1.25, uCloudMid * 0.62, curvedBands * floorDetail), 0.78);
    vec3 abyssCol = mix(bandedFloor, rustEddyCol, clamp(eddyCore1 * 0.88 + curvedBands * 0.24, 0.0, 0.85));
    sky = mix(sky, abyssCol, abyssMask * 0.90);
  }

  // Volumetric 3D Shimmering Jovian Aurora Curtains in upper sky vault!
  if (uAuroraStrength + uAuroraPulse > 0.01) {
    sky += sampleVolumetricAurora(rd, jitter);
  }

  // Blazing crisp distant Jovian Sun & layered Mie corona
  float sunCos = max(dot(rd, uSunDir), 1e-5);
  float sunCorona = pow(sunCos, 8.0) * 0.14
                  + pow(sunCos, 36.0) * 0.48
                  + pow(sunCos, 200.0) * 1.85
                  + pow(sunCos, 1400.0) * 7.2;
  sky += uSunColor * sunCorona * (1.0 - uStormIntensity * 0.48) * mix(1.0, 0.42, smoothstep(0.55, 1.2, uAuroraStrength));

  // Physically dispersed 22° Ice-Crystal Solar Halo & Parhelia (Sun Dogs)!
  sky += sampleIceHalo(rd);

  // Daytime crescent Galilean Moon (Europa) + pinpoint companion moon (Io)
  if (uMoonVisibility > 0.01) {
    vec3 moonDir = normalize(uSunDir + vec3(-0.46, 0.08, -0.06));
    float mCos = dot(rd, moonDir);
    float mRadius = 0.99983;
    if (mCos > mRadius) {
      vec3 mRight = normalize(cross(vec3(0.0, 1.0, 0.0), moonDir));
      vec3 mUp = cross(moonDir, mRight);
      vec2 mLocal = vec2(dot(rd - moonDir, mRight), dot(rd - moonDir, mUp)) / sqrt(max(1e-6, 1.0 - mRadius * mRadius));
      float r2 = dot(mLocal, mLocal);
      if (r2 < 1.0) {
        float mz = sqrt(max(0.0, 1.0 - r2));
        vec3 mNorm = normalize(mRight * mLocal.x + mUp * mLocal.y - moonDir * mz);
        float lit = smoothstep(-0.08, 0.42, dot(mNorm, uSunDir));
        float edgeAA = 1.0 - smoothstep(0.80, 1.0, r2);
        vec3 crescent = vec3(2.95, 2.72, 2.30) * (0.04 + 0.96 * lit);
        sky += crescent * edgeAA * uMoonVisibility;
      }
    }
    sky += vec3(0.85, 0.92, 1.0) * pow(max(1e-5, mCos), 950.0) * 0.16 * uMoonVisibility;

    vec3 ioDir = normalize(moonDir + vec3(0.044, -0.036, 0.008));
    float ioCos = dot(rd, ioDir);
    float ioDisc = smoothstep(0.9999935, 0.9999978, ioCos);
    sky += vec3(2.9, 2.45, 1.75) * (ioDisc + pow(max(1e-5, ioCos), 80000.0) * 0.45) * uMoonVisibility;
  }

  return sky;
}

void main() {
  // Reconstruct world-space ray direction from pixel UV
  vec2 ndc = vUv * 2.0 - 1.0;
  vec4 viewRay = uInvProjection * vec4(ndc, 1.0, 1.0);
  viewRay.xyz /= viewRay.w;
  vec3 rd = normalize((uInvView * vec4(viewRay.xyz, 0.0)).xyz);

  // Read exact scene geometry distance (creatures, solid bells, etc.)
  float rawDepth = texture(uSceneDepth, vUv).r;
  bool isSkyPixel = rawDepth >= 0.99995;
  float sceneDist = !isSkyPixel ? linearizeDepth(rawDepth) : 4800.0;
  vec3 viewFwd = normalize(viewRay.xyz);
  float raySceneDist = !isSkyPixel ? sceneDist / max(0.05, -viewFwd.z) : 4800.0;

  // Monumental 4,600m panoramic horizon (4x planetary scale via geometric far-step growth!)
  float maxMarchDist = min(4600.0, raySceneDist);

  // Decorrelated spatiotemporal blue-noise jitter (pairs cleanly with TAA!)
  vec2 noiseUv = gl_FragCoord.xy / 64.0;
  vec3 bn = texture(uBlueNoiseTex, noiseUv).rgb;
  float framePhase = float(uFrame % 64) * 0.61803398875;
  float jitter = fract(bn.r + framePhase);
  float auroraJitter = fract(bn.g + framePhase * 1.32471795724);

  float cosTheta = dot(rd, uSunDir);
  float hgSharp = min(hgPhase(cosTheta, 0.84), 1.65);
  float hgMed = min(hgPhase(cosTheta, 0.44), 0.78);
  float hgBack = hgPhase(cosTheta, -0.32);
  float directPhase = mix(hgBack, mix(hgMed, hgSharp, 0.56), 0.80);
  float secondPhase = mix(0.24, hgMed, 0.58);
  float hazePhase = 0.24 + 0.76 * min(hgPhase(cosTheta, 0.60), 1.02);

  float effAurora = (uAuroraStrength + uAuroraPulse * 0.85) * uFxMult;
  vec3 auroraBounceCol = mix(uAuroraColorA, uAuroraColorB, 0.34) * (0.34 * effAurora);
  float iridZone = smoothstep(0.72, 0.91, cosTheta) * (1.0 - smoothstep(0.986, 0.9995, cosTheta));
  float effIrid = uIridescence * uFxMult * iridZone;
  float frontAlign = uFrontStrength > 0.005 ? smoothstep(-0.35, 0.88, dot(rd, uFrontDir)) : 0.0;

  vec3 accumLight = vec3(0.0);
  float transmittance = 1.0;

  // Optical-weight-averaged cloud depth + near-camera density (captured cleanly at t = 0.8m on step 0 — zero redundant pre-loop fetch!)
  float weightedDistSum = 0.0;
  float weightSum = 0.0;
  float nearCloudDensity = 0.0;

  // Pull near-raymarching right up to the lens (t = 0.8m) with fine ~2.8m near steps (< 38m),
  // crisp ~7.4m mid-range steps, and smooth geometric growth out to 4,600m!
  float t = 0.8 + jitter * 2.4;
  float fineBaseStep = 7.6;
  int emptyStreak = 0;
  int farCloudSteps = 0;

  vec3 globalStormTint = vec3(0.0);
  for (int l = 0; l < 4; l++) {
    if (uLightningPos[l].w > 0.01) {
      globalStormTint += uLightningCol[l] * min(uLightningPos[l].w, 20.0) * 0.0012;
    }
  }

  for (int i = 0; i < 84; i++) {
    if (i >= uMaxSteps || t >= maxMarchDist || transmittance < 0.018) break;

    float nearStep = mix(2.8, fineBaseStep, smoothstep(10.0, 38.0, t));
    // Accelerate aggressively through empty air & beyond 1,800m; keep near/mid in-cloud steps smooth & anti-aliased!
    bool isEmptyAir = (emptyStreak >= 2);
    float farGrow = isEmptyAir
      ? (1.0 + t * 0.0022 + max(0.0, t - 650.0) * 0.0056)
      : (1.0 + t * 0.0015 + max(0.0, t - 1200.0) * 0.0036);
    float fineStep = nearStep * farGrow;
    float stepMult = isEmptyAir ? 2.75 : 1.0;
    float stepSize = min(fineStep * stepMult, maxMarchDist - t);
    if (stepSize <= 0.2) break;

    vec3 localPos = rd * t;
    vec3 worldPos = uCameraPos + uWorldOffset + localPos;

    float strataFactor = 0.5;
    float bandTintCue = 0.5;
    float detailAO = 1.0;
    float wispCue = 0.5;
    vec2 morphCue = vec2(0.0);
    bool useDetail = (t < 880.0 && !isEmptyAir);
    float density = sampleCloudDensity(worldPos, t, useDetail, strataFactor, bandTintCue, detailAO, wispCue, morphCue);

    if (t < 32.0 && density > 0.01) {
      nearCloudDensity = max(nearCloudDensity, clamp(density * 1.25 * (1.0 - t / 32.0), 0.0, 1.0));
    }

    // Cap in-cloud steps beyond 1,800m to prevent grazing far-deck loops while keeping 4.6km horizon crisp!
    if (t > 1800.0 && density > 0.003) {
      farCloudSteps++;
      if (farCloudSteps > 6) break;
    }

    // Silky back-step onto cloud surface when exiting coarse empty-air skipping -> eliminates stipple bands!
    if (density > 0.003 && isEmptyAir) {
      t = max(0.8, t - stepSize * 0.72);
      emptyStreak = 0;
      continue;
    }

    if (density <= 0.0018) {
      emptyStreak = min(emptyStreak + 1, 4);
    } else {
      emptyStreak = 0;
    }

    float nearFade = smoothstep(0.6, 5.5, t);
    density *= nearFade;

    // Keep upper pitch-black space 100% haze-free in Cosmos Twilight Canyon (zero brown veil over stars!)
    float twilightSkyClear = smoothstep(0.85, 1.38, uStarFieldStrength) * (1.0 - smoothstep(0.25, 0.75, uAuroraStrength));
    float spaceClear = 1.0 - twilightSkyClear * smoothstep(-0.02, 0.16, rd.y) * 0.96;
    float ambientHaze = (0.00014 + uHazeAmount * 0.00084) * nearFade * spaceClear;

    float fogBank = 0.0;
    float fogWispCue = 0.5;
    if (density <= 0.003 && spaceClear > 0.10) {
      fogBank = sampleVolumetricFogBank(worldPos, t, fogWispCue) * spaceClear;
      if (t < 64.0 && fogBank > 0.05) {
        nearCloudDensity = max(nearCloudDensity, fogBank * 0.38 * (1.0 - t / 64.0));
      }
    }

    float inCloudExtBoost = 1.0 + smoothstep(0.18, 0.78, nearCloudDensity) * 0.34 * (1.0 - smoothstep(18.0, 95.0, t));
    // Smooth distance extinction anti-aliasing prevents far-floor IGN dither dots!
    float farExtAA = mix(1.0, 0.76, smoothstep(800.0, 2400.0, t));
    float sigmaT = density * (0.058 * inCloudExtBoost * farExtAA) + fogBank * 0.0062 + ambientHaze * 0.014;

    if (sigmaT > 0.000004) {
      float stepTrans = exp(-sigmaT * stepSize);

      // Localized Glowing Storm-Lantern Illumination from Active HDR Lightning Superbolts
      vec3 lightningLight = vec3(0.0);
      for (int l = 0; l < 4; l++) {
        float lInt = uLightningPos[l].w;
        if (lInt > 0.01) {
          vec3 toBolt = uLightningPos[l].xyz - localPos;
          float d2 = dot(toBolt, toBolt);
          float normInt = min(lInt, 22.0) * 0.054;
          float coreFlash = normInt * 2.3 / (1.0 + d2 * 0.000055);
          float lantern = normInt * 0.62 / (1.0 + d2 * 0.0000095);
          lightningLight += uLightningCol[l] * (coreFlash + lantern) * (0.08 + 1.45 * smoothstep(0.015, 0.34, density));
        }
      }

      // Expanding 3D Bioluminescent Sonar Pulse illuminating volumetric smoke tendrils!
      vec3 sonarLight = vec3(0.0);
      if (uSonarStrength > 0.005) {
        float distFromSonar = length(localPos - uSonarOrigin);
        float sD = (distFromSonar - uSonarRadius) / 30.0;
        float eD = (distFromSonar - (uSonarRadius - 62.0)) / 42.0;
        float shell = exp(-(sD * sD));
        float echo = exp(-(eD * eD)) * 0.28;
        vec3 sonarCol = mix(vec3(0.18, 1.38, 1.90), vec3(0.64, 0.38, 1.80), echo / max(0.001, shell + echo));
        sonarLight = sonarCol * (shell + echo) * uSonarStrength * (0.14 + 1.20 * smoothstep(0.015, 0.30, density));
      }

      vec3 localColor;
      if (density > 0.0022) {
        // Multi-Scale Sun Optical Depth + Hyper-Granular Cauliflower & Cliff-Ridge Relief!
        float dSunMicro = 0.0;
        float dSunMid = 0.0;
        float sunTau = marchSunOpticalDepth(worldPos, uSunDir, t, dSunMicro, dSunMid) * 0.052;

        // Smoothly damp high-frequency micro-slope beyond 500m..1350m to eliminate distant floor stipple!
        float microLod = 1.0 - smoothstep(480.0, 1380.0, t);
        float granBoost = 1.0 + morphCue.y * 0.26;
        float microSlope = clamp((density - dSunMicro) * (2.95 * granBoost), -0.35, 1.0) * microLod;
        float macroSlope = clamp((density - dSunMid) * 1.55, -0.22, 1.0);
        float reliefBoost = clamp(0.54 + 0.62 * microSlope + 0.36 * macroSlope, 0.22, 1.80);

        float oct0 = exp(-sunTau * 1.24);
        float oct1 = exp(-sunTau * 0.36) * 0.42;
        float oct2 = exp(-sunTau * 0.095) * 0.20;

        float powder = 1.0 - 0.72 * exp(-density * 2.9);
        float powderTerm = mix(powder, 1.0, smoothstep(0.16, 0.84, cosTheta));

        // Blazing HDR golden/silver backlit rims along dark overhanging shelves, castles & sheared ribbons!
        float rimThin = exp(-sunTau * 0.82) * smoothstep(0.004, 0.24, density) * (0.65 + 0.65 * wispCue);
        float silverLining = rimThin * pow(max(1e-5, cosTheta), 11.0) * 2.25;

        float multiScatter = oct0 * powderTerm * reliefBoost * directPhase * 1.48
                           + oct1 * secondPhase * 0.92
                           + oct2 * 0.34
                           + silverLining;

        // Multi-band painted Jovian albedo: crisp 3:1 chocolate / caramel / cream alternating strata on canyon walls!
        float albedoCue = clamp(
          strataFactor * 0.44 + bandTintCue * (0.28 + 0.24 * morphCue.x) + max(0.0, microSlope) * 0.26 + wispCue * 0.08,
          0.0,
          1.0
        );
        vec3 bandAlbedo = mix(uCloudMid, uCloudLit, smoothstep(0.14, 0.82, albedoCue));
        // Strong 3:1 alternating dark-chocolate vs bright cream-caramel wall tiers (f534dc7d.jpg!)
        if (morphCue.x > 0.12) {
          float tierBright = smoothstep(0.24, 0.78, bandTintCue);
          vec3 tierDark = mix(uCloudShadow * 1.05, uCloudMid * 0.42, 0.30);
          vec3 tierLight = mix(uCloudMid * 1.10, uCloudLit * 1.15, tierBright);
          vec3 cliffBanded = mix(tierDark, tierLight, tierBright);
          bandAlbedo = mix(bandAlbedo, cliffBanded, clamp(morphCue.x * 0.88, 0.0, 0.88));
        }
        float litMix = smoothstep(0.0, 0.54, oct0 * reliefBoost + oct1 * 0.70);
        // Deep chiaroscuro shadow grounding (rich saturated dark chocolate-umber/indigo!)
        vec3 shadowAlbedo = mix(uCloudShadow * 1.08, uCloudMid * 0.40, 0.22);
        vec3 cloudAlbedo = mix(shadowAlbedo, bandAlbedo, litMix);

        vec3 sunLight = uSunColor * multiScatter * (1.0 - uStormIntensity * 0.32);

        // Deep dramatic chiaroscuro core occlusion inside massive overhangs & towering cloud walls!
        float vertCue = clamp(strataFactor * 0.68 + max(0.0, macroSlope) * 0.32, 0.0, 1.0);
        float coreOcclusion = mix(0.24, 1.0, exp(-sunTau * 0.34));
        vec3 ambientLight = mix(uAmbientBottom, uAmbientTop, vertCue) * coreOcclusion * detailAO;

        if (effAurora > 0.02) {
          ambientLight += auroraBounceCol * (0.28 + 0.72 * vertCue) * (0.5 + 0.5 * detailAO);
        }

        vec3 iridLight = vec3(0.0);
        if (effIrid > 0.01) {
          float thinWisp = exp(-sunTau * 1.15) * (0.35 + 0.65 * wispCue)
                         * smoothstep(0.002, 0.12, density) * (1.0 - smoothstep(0.16, 0.52, density));
          float phase = (1.0 - cosTheta) * 56.0 + density * 10.0 + detailAO * 3.8;
          vec3 rainbow = 0.5 + 0.5 * cos(phase + vec3(0.0, 2.094, 4.188));
          iridLight = mix(vec3(1.0), rainbow * 1.48, 0.82) * thinWisp * effIrid * 2.15;
        }

        localColor = cloudAlbedo * (sunLight + ambientLight)
                   + iridLight * uSunColor * 0.32
                   + (lightningLight + sonarLight) * (0.48 + 0.52 * bandAlbedo);

        // Subtle atmospheric perspective on distant 2km-4.6km cloud mountains (preserves crisp starry contrast!)
        float farAerial = smoothstep(1400.0, 4500.0, t) * (0.32 + 0.28 * uHazeAmount) * (1.0 - smoothstep(0.95, 1.38, uStarFieldStrength) * 0.45);
        vec3 horizonFog = mix(uFogColor * 0.88, uSkyHorizon * 0.82, 0.42);
        localColor = mix(localColor, horizonFog, clamp(farAerial, 0.0, 0.62));

        float edgeAA = smoothstep(0.0022, 0.010, density);
        vec3 fringeAir = uFogColor * (0.42 + 0.34 * hazePhase) + auroraBounceCol * 0.18;
        localColor = mix(fringeAir + lightningLight * 0.28 + sonarLight * 0.34, localColor, edgeAA);
      } else {
        // Open canyon air: Volumetric god-ray shadow taps enabled on Ultra/Cinematic only (radial shafts run on all qualities!)
        float shaftShadow = 1.0;
        if (uQualityLevel >= 2 && cosTheta > 0.16 && t < 1750.0 && transmittance > 0.16 && ((i & 1) == 0)) {
          float occl1 = sampleCloudMacroFast(worldPos + uSunDir * 115.0);
          float occl2 = sampleCloudMacroFast(worldPos + uSunDir * 310.0);
          shaftShadow = exp(-(occl1 * 3.1 + occl2 * 2.4));
        }
        float rayIntensity = (0.030 + 0.22 * min(hgPhase(cosTheta, 0.76), 1.55))
                           * (0.68 + 0.92 * uHazeAmount) * clamp(uFxMult, 0.0, 2.0);
        vec3 godRay = uSunColor * rayIntensity * shaftShadow * (1.0 - uStormIntensity * 0.40);
        vec3 airCol = uFogColor * (0.40 + 0.28 * hazePhase)
                    + godRay
                    + auroraBounceCol * 0.14
                    + lightningLight * 0.26
                    + sonarLight * 0.34;

        if (fogBank > 0.002) {
          vec3 mistAlbedo = mix(uFogColor * 0.96, mix(uCloudMid * 0.78, uCloudLit * 0.94, fogWispCue), 0.44);
          vec3 mistSun = uSunColor * (0.06 + 0.38 * hgMed) * shaftShadow * (1.0 - uStormIntensity * 0.38);
          vec3 mistAmbient = mix(uAmbientBottom, uAmbientTop, 0.45 + 0.35 * fogWispCue) * 0.46 + auroraBounceCol * 0.24;
          vec3 fogBankCol = mistAlbedo * (mistSun + mistAmbient)
                          + godRay * 0.62
                          + lightningLight * 0.68
                          + sonarLight * 0.74;
          float bankMix = clamp((fogBank * 0.0062) / max(1e-6, fogBank * 0.0062 + ambientHaze * 0.014), 0.0, 1.0);
          localColor = mix(airCol, fogBankCol, bankMix);
        } else {
          localColor = airCol;
        }
      }

      // Approaching atmospheric biome front gently tints distant 4.6km clouds & horizon first!
      if (uFrontStrength > 0.005 && t > 520.0) {
        float distFront = smoothstep(520.0, 2600.0, t) * uFrontStrength * (0.36 + 0.64 * frontAlign);
        localColor = mix(localColor, localColor * 0.52 + uFrontCloudTint * 0.48, clamp(distFront * 0.70, 0.0, 0.72));
      }

      float stepOpacity = 1.0 - stepTrans;
      float stepWeight = transmittance * stepOpacity;
      weightedDistSum += t * stepWeight;
      weightSum += stepWeight;

      vec3 integScatter = localColor * stepOpacity;
      accumLight += transmittance * integScatter;
      transmittance *= stepTrans;
    }

    t += stepSize;
  }

  // Composite infinite 3D Jovian atmospheric backdrop behind clouds for sky pixels
  float skyWeight = 0.0;
  if (isSkyPixel) {
    vec3 backdrop = sampleAtmosphericBackdrop(rd, auroraJitter, frontAlign);
    backdrop += globalStormTint;
    accumLight += transmittance * backdrop;
    skyWeight = transmittance;
    transmittance = 0.0;
  }

  float fallbackDist = isSkyPixel ? 4600.0 : raySceneDist;
  float weightedDist = (weightedDistSum + fallbackDist * skyWeight) / max(0.0001, weightSum + skyWeight);

  // Guard against HalfFloat NaN/Inf before MRT write
  if (any(isnan(accumLight)) || any(isinf(accumLight))) {
    accumLight = uFogColor * 0.5;
  }
  accumLight = clamp(accumLight, vec3(0.0), vec3(48.0));
  transmittance = clamp(transmittance, 0.0, 1.0);

  fragColor = vec4(accumLight, transmittance);
  fragMeta = vec4(clamp(weightedDist, 1.2, 4600.0), clamp(nearCloudDensity, 0.0, 1.0), rawDepth, 1.0);
}
`;
