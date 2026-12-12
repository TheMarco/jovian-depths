import * as THREE from 'three';
import { CLOUD_SHADOW_FRAG, FULLSCREEN_VERT, SHADOW_ATLAS_SIZE, VOLUMETRIC_CLOUDS_FRAG } from '../shaders/volumetricClouds.js';

/**
 * Full-HDR WebGL2 Rendering Pipeline (HalfFloatType throughout):
 * 1. Main 3D Scene Render -> HalfFloat RGBA + DepthTexture (creatures, lightning, sprites, diamond rain, virga, wisps)
 * 2. Shared sun shadow volume and adaptive-resolution cloud raymarch (MRT count: 2) ->
 *      Attachment 0: premultiplied HDR radiance + transmittance
 *      Attachment 1: optical-weighted cloud distance + near-camera vapor density + sky coverage
 * 2.5. Camera-Reprojected Temporal Accumulation (TAA) on ping-pong HalfFloat history buffers:
 *      Floating-origin-safe world-delta reprojection + cross-neighborhood Reinhard-YCoCg variance clipping +
 *      depth-edge rejection and spatial filtering for newly revealed pixels.
 * 3. Snapped-Texel Depth-Aware Bilateral Upsample & Scene Compositing + In-Cloud Vapor Immersion
 * 4. 5-Level Dual-Kawase HDR Bloom
 * 5. Final True Rec2020 AgX Filmic HDR Tone Mapping + Vignette
 */

const CLOUD_TAA_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
layout(location = 0) out vec4 fragColor;

uniform sampler2D uCurrCloudTex;
uniform sampler2D uCurrMetaTex;
uniform sampler2D uPrevCloudTex;
uniform vec2 uCloudTexelSize;

uniform mat4 uInvProjection;
uniform mat4 uInvView;
uniform mat4 uPrevRotProj;
uniform vec3 uCamDeltaWorld;
uniform float uResetHistory;
uniform float uLightningDelta;

float max3(vec3 c) {
  return max(c.r, max(c.g, c.b));
}

vec3 sanitizeHdr(vec3 c) {
  if (any(isnan(c)) || any(isinf(c))) return vec3(0.0);
  return clamp(c, vec3(0.0), vec3(48.0));
}

// Max-channel-compressed YCoCg keeps EVERY channel strictly < 1.0 (even pure neon emerald/UV!),
// guaranteeing zero HalfFloat Inf/NaN explosions during 3x3 variance clamping!
vec3 hdrToCompYCoCg(vec3 c) {
  vec3 safe = sanitizeHdr(c);
  vec3 comp = safe / (1.0 + max3(safe));
  float Y  =  0.25 * comp.r + 0.50 * comp.g + 0.25 * comp.b;
  float Co =  0.50 * comp.r                 - 0.50 * comp.b;
  float Cg = -0.25 * comp.r + 0.50 * comp.g - 0.25 * comp.b;
  return vec3(Y, Co, Cg);
}

vec3 compYCoCgToHdr(vec3 ycc) {
  vec3 comp = vec3(
    ycc.x + ycc.y - ycc.z,
    ycc.x + ycc.z,
    ycc.x - ycc.y - ycc.z
  );
  comp = clamp(comp, vec3(0.0), vec3(0.985));
  float denom = max(0.015, 1.0 - max3(comp));
  return clamp(comp / denom, vec3(0.0), vec3(48.0));
}

void main() {
  vec4 currRaw = texture(uCurrCloudTex, vUv);
  vec4 curr = vec4(sanitizeHdr(currRaw.rgb), clamp(currRaw.a, 0.0, 1.0));
  vec4 meta = texture(uCurrMetaTex, vUv);

  float cloudDist = max(meta.r, 1.5);
  bool currIsSky = meta.b > 0.5;

  // Reconstruct world-space ray direction and reproject through previous camera rotation + world delta
  // (immune to 4096m floating-origin shifts and zero precision drift at arbitrary distances!)
  vec2 ndc = vUv * 2.0 - 1.0;
  vec4 viewRay = uInvProjection * vec4(ndc, 1.0, 1.0);
  viewRay.xyz /= viewRay.w;
  vec3 rd = normalize((uInvView * vec4(viewRay.xyz, 0.0)).xyz);

  vec3 prevLocalPos = rd * cloudDist + uCamDeltaWorld;
  vec4 prevClip = uPrevRotProj * vec4(prevLocalPos, 1.0);

  vec2 prevUv = (prevClip.xy / max(prevClip.w, 0.001)) * 0.5 + 0.5;
  bool reproject = uResetHistory < 0.5 && prevClip.w > 0.001 &&
      all(greaterThanEqual(prevUv, vec2(0.001))) && all(lessThanEqual(prevUv, vec2(0.999)));

  // 5-Tap Cross Neighborhood AABB + Variance Statistics in Reinhard-YCoCg space + transmittance bounds
  // (~45% fewer texture reads than 3x3 while preserving razor-sharp variance clipping & depth-edge rejection!)
  vec3 currYcc = hdrToCompYCoCg(curr.rgb);
  // A small spatial estimate also covers the first frame after a cut,
  // newly exposed sky and sharp lightning changes. Never cross silhouettes.
  vec4 spatial = curr * 2.0;
  vec3 m1 = currYcc;
  vec3 m2 = currYcc * currYcc;
  vec3 minYcc = currYcc;
  vec3 maxYcc = currYcc;
  float minA = curr.a;
  float maxA = curr.a;
  float depthEdgeCount = 0.0;

  const vec2 CROSS_OFFSETS[4] = vec2[4](
    vec2(-1.0,  0.0),
    vec2( 1.0,  0.0),
    vec2( 0.0, -1.0),
    vec2( 0.0,  1.0)
  );

  for (int i = 0; i < 4; i++) {
    vec2 tapUv = clamp(vUv + CROSS_OFFSETS[i] * uCloudTexelSize, vec2(0.0005), vec2(0.9995));
    vec4 s = texture(uCurrCloudTex, tapUv);
    if ((texture(uCurrMetaTex, tapUv).b > 0.5) != currIsSky) {
      depthEdgeCount += 1.0;
      s = curr;
    }
    spatial += s;
    vec3 ycc = hdrToCompYCoCg(s.rgb);
    m1 += ycc;
    m2 += ycc * ycc;
    minYcc = min(minYcc, ycc);
    maxYcc = max(maxYcc, ycc);
    minA = min(minA, s.a);
    maxA = max(maxA, s.a);
  }
  spatial *= 1.0 / 6.0;
  if (!reproject) {
    fragColor = spatial;
    return;
  }

  vec3 mean = m1 * 0.2;
  vec3 variance = max(vec3(0.0), (m2 * 0.2) - mean * mean);
  vec3 sigma = sqrt(variance);

  // Tight variance box clipped to true cross min/max prevents any ghosting or ringing
  float gamma = depthEdgeCount > 0.5 ? 0.88 : 1.28;
  vec3 boxMin = max(minYcc, mean - sigma * gamma);
  vec3 boxMax = min(maxYcc, mean + sigma * gamma);

  vec4 histRaw = texture(uPrevCloudTex, prevUv);
  bool histInvalid = any(isnan(histRaw)) || any(isinf(histRaw));
  if (histInvalid) {
    fragColor = spatial;
    return;
  }
  vec4 hist = vec4(sanitizeHdr(histRaw.rgb), clamp(histRaw.a, 0.0, 1.0));
  vec3 histYcc = clamp(hdrToCompYCoCg(hist.rgb), boxMin, boxMax);
  float histA = clamp(hist.a, minA, maxA);

  // Adaptive blend alpha: smooth 0.16 accumulation when steady, brisk 0.36+ on fast turns/edges/flashes
  vec2 uvVelPx = (prevUv - vUv) / uCloudTexelSize;
  float velFactor = clamp(length(uvVelPx) * 0.032, 0.0, 1.0);
  float edgeReject = clamp(depthEdgeCount * 0.18, 0.0, 0.48);
  float blendAlpha = clamp(mix(0.16, 0.36, velFactor) + edgeReject + uLightningDelta * 0.40, 0.15, 0.92);

  // Reduce variance along turbulent cloud rims using the neighborhood we
  // already fetched. Retain the center sample on bright pinpoints.
  float filterAmount = smoothstep(0.012, 0.070, sigma.x) * 0.68
                     * (1.0 - smoothstep(0.55, 0.9, currYcc.x));
  vec3 filtered = mix(currYcc, mean, filterAmount);
  vec3 resolvedYcc = mix(histYcc, filtered, blendAlpha);
  float resolvedA = mix(histA, curr.a, blendAlpha);

  vec4 resolved = vec4(compYCoCgToHdr(resolvedYcc), clamp(resolvedA, 0.0, 1.0));
  fragColor = mix(resolved, spatial, uLightningDelta * 0.55);
}
`;

const BILATERAL_COMPOSITE_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
layout(location = 0) out vec4 fragColor;

uniform sampler2D uSceneColor;
uniform sampler2D uSceneDepth;
uniform sampler2D uCloudTex;
uniform sampler2D uCloudMetaTex;
uniform vec2 uCloudTexelSize;
uniform float uNear;
uniform float uFar;
uniform float uTime;
uniform float uFxMult;
uniform float uFogBankDensity;
uniform float uCamCloudDensity;
uniform float uFlightBoost;
uniform vec3 uVaporColor;
uniform vec3 uCloudLit;
uniform vec3 uAccentColor;

float linDepth(float d) {
  float z = d * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear));
}

void main() {
  vec4 sceneCol = texture(uSceneColor, vUv);
  float centerRawDepth = texture(uSceneDepth, vUv).r;
  bool isSkyPixel = centerRawDepth >= 0.99995;
  float centerZ = isSkyPixel ? 2400.0 : linDepth(centerRawDepth);

  // One filtered metadata tap gives both near mist and the fraction of
  // sky in this footprint. Only silhouettes and solids need depth taps.
  vec2 mistSky = texture(uCloudMetaTex, vUv).gb;
  vec4 cloud = texture(uCloudTex, vUv);
  if (!isSkyPixel || mistSky.y < 0.9995) {
    vec2 cell = vUv / uCloudTexelSize - 0.5;
    vec2 origin = (floor(cell) + 0.5) * uCloudTexelSize;
    vec2 dx = vec2(uCloudTexelSize.x, 0.0);
    vec2 dy = vec2(0.0, uCloudTexelSize.y);
    vec4 depths = vec4(texture(uSceneDepth, origin).r, texture(uSceneDepth, origin + dx).r,
                       texture(uSceneDepth, origin + dy).r, texture(uSceneDepth, origin + dx + dy).r);
    vec4 sky = step(vec4(0.99995), depths);
    vec2 f = fract(cell);
    vec4 weights = vec4(1.0 - f.x, f.x, 1.0 - f.x, f.x)
                 * vec4(1.0 - f.y, 1.0 - f.y, f.y, f.y);
    if (isSkyPixel) {
      weights *= sky;
    } else {
      vec4 z = vec4(linDepth(depths.x), linDepth(depths.y), linDepth(depths.z), linDepth(depths.w));
      vec4 diff = (z - centerZ) / max(14.0, centerZ * 0.12);
      weights *= (1.0 - sky) * exp(-2.8 * diff * diff);
    }
    float total = dot(weights, vec4(1.0));
    if (total > 0.0001 && total < 0.997) {
      cloud = (texture(uCloudTex, origin) * weights.x + texture(uCloudTex, origin + dx) * weights.y
             + texture(uCloudTex, origin + dy) * weights.z + texture(uCloudTex, origin + dx + dy) * weights.w) / total;
    } else if (total <= 0.0001 && !isSkyPixel) {
      cloud = vec4(0.0, 0.0, 0.0, 1.0);
    }
  }

  vec3 finalHdr = isSkyPixel
    ? cloud.rgb * (1.0 - clamp(sceneCol.a, 0.0, 1.0)) + sceneCol.rgb
    : sceneCol.rgb * cloud.a + cloud.rgb;

  // Authentic Airplane-Through-Thick-Clouds Immersion (100% singularity-free & depth-aware!):
  // - ZERO polar atan()/log(rad) spokes — soft drifting Cartesian 2D FBM mist billows only
  //   (3D WISP cards provide real 3D parallax vapor whipping past the lens!)
  // - Depth-aware backlit cloud-milk obscuration: distant sky & far creatures (>125m) dissolve
  //   85-95% seamlessly into luminous cloud mist (zero dark cutout ink stamps!), while close
  //   silhouettes at 15-55m loom organically out of the fog!
  float nearVapor = mistSky.x;
  float inCloud = max(nearVapor, uCamCloudDensity * 0.92);
  if (inCloud > 0.015 && uFxMult > 0.01) {
    // Singularity-free drifting Cartesian 2D billowing mist variation (zero center pinch!)
    vec2 mp = vUv * vec2(3.4, 2.3) + vec2(uTime * (0.14 + uFlightBoost * 0.16), -uTime * 0.07);
    vec2 warp = vec2(
      sin(mp.y * 2.1 + uTime * 0.45) * 0.36 + cos(mp.x * 1.7 - uTime * 0.32) * 0.24,
      cos(mp.x * 2.3 - uTime * 0.38) * 0.34 + sin(mp.y * 1.9 + uTime * 0.41) * 0.22
    );
    vec2 wp2 = mp + warp;
    float billow1 = 0.5 + 0.5 * (sin(wp2.x * 2.4 + wp2.y * 1.5) * cos(wp2.y * 2.1 - wp2.x * 1.1));
    float billow2 = 0.5 + 0.5 * (sin(wp2.x * 5.1 - wp2.y * 3.8 + uTime * 0.7) * cos(wp2.y * 4.6 + wp2.x * 2.9 - uTime * 0.5));
    float mistTex = clamp(0.68 * billow1 + 0.32 * billow2, 0.0, 1.0);

    float entryBand = smoothstep(0.015, 0.46, inCloud);
    float coreImmersion = smoothstep(0.28, 0.88, inCloud);
    float fogBoost = clamp(0.84 + uFogBankDensity * 0.22, 0.84, 1.32);

    // Depth-aware obscuration: close silhouettes (12..55m) emerge softly; >125m & sky dissolve 85-95%!
    float depthFog = isSkyPixel ? 1.0 : smoothstep(10.0, 130.0, centerZ);
    float nearLensMist = entryBand * (0.05 + 0.16 * mistTex) * fogBoost * smoothstep(2.0, 18.0, centerZ);
    float deepWhiteout = coreImmersion * (0.72 + 0.22 * mistTex) * depthFog;
    float entryVeil = entryBand * (0.18 + 0.24 * mistTex) * depthFog;
    float totalVeil = clamp(max(deepWhiteout, entryVeil + nearLensMist) * clamp(uFxMult, 0.0, 1.35), 0.0, 0.94);

    // Luminous sunlit backlit cloud-milk color (smoothly varies with billowing internal scatter!)
    vec3 milkLow = uVaporColor * 1.12;
    vec3 milkHi = mix(uCloudLit * 1.02, uAccentColor * 0.92, 0.14);
    vec3 cloudMilk = mix(milkLow, milkHi, 0.38 + 0.44 * mistTex + 0.18 * coreImmersion);
    finalHdr = mix(finalHdr, cloudMilk, totalVeil);
  }

  fragColor = vec4(finalHdr, 1.0);
}
`;

const BLOOM_PREFILTER_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
layout(location = 0) out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uTexelSize;
uniform float uThreshold;
uniform float uKnee;

float karisWeight(vec3 c) {
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return 1.0 / (1.0 + luma);
}

void main() {
  vec3 c0 = min(texture(uInputTex, vUv + vec2(-0.5, -0.5) * uTexelSize).rgb, vec3(42.0));
  vec3 c1 = min(texture(uInputTex, vUv + vec2( 0.5, -0.5) * uTexelSize).rgb, vec3(42.0));
  vec3 c2 = min(texture(uInputTex, vUv + vec2(-0.5,  0.5) * uTexelSize).rgb, vec3(42.0));
  vec3 c3 = min(texture(uInputTex, vUv + vec2( 0.5,  0.5) * uTexelSize).rgb, vec3(42.0));

  float w0 = karisWeight(c0);
  float w1 = karisWeight(c1);
  float w2 = karisWeight(c2);
  float w3 = karisWeight(c3);
  vec3 col = (c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3) / max(0.0001, w0 + w1 + w2 + w3);

  float br = max(col.r, max(col.g, col.b));
  float rq = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  rq = (rq * rq) / (4.0 * uKnee + 0.00001);
  float contrib = max(rq, br - uThreshold) / max(br, 0.0001);
  fragColor = vec4(col * contrib, 1.0);
}
`;

const BLOOM_DOWN_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
layout(location = 0) out vec4 fragColor;

uniform sampler2D uInputTex;
uniform vec2 uTexelSize;

void main() {
  vec3 sum = texture(uInputTex, vUv).rgb * 4.0;
  sum += texture(uInputTex, vUv - uTexelSize).rgb;
  sum += texture(uInputTex, vUv + uTexelSize).rgb;
  sum += texture(uInputTex, vUv + vec2(uTexelSize.x, -uTexelSize.y)).rgb;
  sum += texture(uInputTex, vUv - vec2(uTexelSize.x, -uTexelSize.y)).rgb;
  fragColor = vec4(sum * 0.125, 1.0);
}
`;

const BLOOM_UP_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
layout(location = 0) out vec4 fragColor;

uniform sampler2D uInputTex;
uniform sampler2D uPrevTex;
uniform vec2 uTexelSize;
uniform float uRadius;

void main() {
  vec2 d = uTexelSize * uRadius;
  vec3 sum = vec3(0.0);
  sum += texture(uInputTex, vUv + vec2(-d.x * 2.0, 0.0)).rgb;
  sum += texture(uInputTex, vUv + vec2(-d.x,  d.y)).rgb * 2.0;
  sum += texture(uInputTex, vUv + vec2( 0.0,   d.y * 2.0)).rgb;
  sum += texture(uInputTex, vUv + vec2( d.x,  d.y)).rgb * 2.0;
  sum += texture(uInputTex, vUv + vec2( d.x * 2.0, 0.0)).rgb;
  sum += texture(uInputTex, vUv + vec2( d.x, -d.y)).rgb * 2.0;
  sum += texture(uInputTex, vUv + vec2( 0.0,  -d.y * 2.0)).rgb;
  sum += texture(uInputTex, vUv + vec2(-d.x, -d.y)).rgb * 2.0;
  vec3 up = sum / 12.0;
  vec3 prev = texture(uPrevTex, vUv).rgb;
  // Bloom includes lightning. Keep it symmetric around each source and
  // leave directional sunlight to the volumetric cloud pass.
  fragColor = vec4(prev + up * 0.65, 1.0);
}
`;

const FINAL_AGX_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
layout(location = 0) out vec4 fragColor;

uniform sampler2D uHdrTex;
uniform sampler2D uBloomTex;
uniform float uBloomStrength;
uniform float uExposure;
uniform float uBoostAmount;
uniform float uLightningFlash;
uniform float uAmmoniaLight;

// Exact Rec2020 AgX Filmic HDR Tone Mapping (Troy Sobotka / Blender 4 / Filament)
const mat3 LINEAR_SRGB_TO_REC2020 = mat3(
  vec3(0.6274, 0.0691, 0.0164),
  vec3(0.3293, 0.9195, 0.0880),
  vec3(0.0433, 0.0113, 0.8956)
);

const mat3 LINEAR_REC2020_TO_SRGB = mat3(
  vec3( 1.6605, -0.1246, -0.0182),
  vec3(-0.5876,  1.1329, -0.1006),
  vec3(-0.0728, -0.0083,  1.1187)
);

const mat3 AGX_INSET = mat3(
  vec3(0.856627153315983,  0.137318972929847,  0.11189821299995),
  vec3(0.0951212405381588, 0.761241990602591,  0.0767994186031903),
  vec3(0.0482516061458583, 0.101439036467562,  0.811302368396859)
);

const mat3 AGX_OUTSET = mat3(
  vec3( 1.1271005818144368,  -0.1413297634984383, -0.14132976349843826),
  vec3(-0.11060664309660323,  1.157823702216272,  -0.11060664309660294),
  vec3(-0.016493938717834573,-0.016493938717834257, 1.2519364065950405)
);

vec3 agxDefaultContrastApprox(vec3 x) {
  vec3 x2 = x * x;
  vec3 x4 = x2 * x2;
  return + 15.5     * x4 * x2
         - 40.14    * x4 * x
         + 31.96    * x4
         - 6.868    * x2 * x
         + 0.4298   * x2
         + 0.1191   * x
         - 0.00232;
}

vec3 agxToneMapLinear(vec3 val) {
  val = max(val, vec3(0.0));
  val = LINEAR_SRGB_TO_REC2020 * val;
  val = AGX_INSET * val;

  val = max(val, vec3(1e-10));
  val = (log2(val) - (-12.47393)) / (4.026069 - (-12.47393));
  val = clamp(val, 0.0, 1.0);

  val = agxDefaultContrastApprox(val);

  // Add contrast around the sunlit decks while keeping the toe open for night flight.
  // Apply the look in AgX space, before returning to linear Rec. 2020.
  val = clamp(val, 0.0, 1.0);
  float y = dot(val, vec3(0.2627, 0.6780, 0.0593));
  float contrast = 1.0 + (y - 0.90) * (1.0 - y) * 2.5 * smoothstep(0.08, 0.60, y);
  float saturation = 1.68 - smoothstep(0.12, 0.40, length(val - y)) * 0.46;
  val = mix(vec3(y), val, saturation) * contrast;
  // Keep a cool skylight component in the shaded portions of the clouds.
  float shade = smoothstep(0.2, 0.5, y) * (1.0 - smoothstep(0.52, 0.77, y));
  val += vec3(-0.028, 0.006, 0.058) * shade;

  val = AGX_OUTSET * val;
  val = pow(max(val, vec3(1e-6)), vec3(2.2));
  val = LINEAR_REC2020_TO_SRGB * val;
  return clamp(val, 0.0, 1.0);
}

vec3 linearToSrgb(vec3 c) {
  vec3 safe = max(c, vec3(0.0));
  vec3 lo = safe * 12.92;
  vec3 hi = 1.055 * pow(max(safe, vec3(1e-6)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), safe));
}

void main() {
  vec2 centered = vUv - 0.5;
  float distSq = dot(centered, centered);

  // Boost adds lens fringing. Bright flashes only affect exposure.
  float chromaAmt = (0.0007 + uBoostAmount * 0.0040) * distSq;
  vec3 hdr;
  if (chromaAmt > 0.00014) {
    vec2 dir = centered * chromaAmt;
    hdr.r = texture(uHdrTex, vUv + dir).r;
    hdr.g = texture(uHdrTex, vUv).g;
    hdr.b = texture(uHdrTex, vUv - dir).b;
  } else {
    hdr = texture(uHdrTex, vUv).rgb;
  }

  vec3 combined = hdr + texture(uBloomTex, vUv).rgb * (uBloomStrength * 0.29);

  // Dynamic exposure adaptation (smooth iris compression during close superbolts)
  float adaptExposure = uExposure / (1.0 + uLightningFlash * 0.28);
  vec3 mappedLinear = agxToneMapLinear(combined * adaptExposure);

  // Warm transmitted sunlight and cool scattered skylight in the upper deck.
  // The weight follows the same spatial blend as the volumetric atmosphere.
  float light = dot(mappedLinear, vec3(0.2126, 0.7152, 0.0722));
  float sunlit = smoothstep(0.08, 0.48, light);
  vec3 lightTint = mix(vec3(0.54, 0.76, 1.28), vec3(1.26, 0.80, 0.49), sunlit);
  float dusk = uAmmoniaLight * (1.0 - smoothstep(0.60, 0.98, light));
  mappedLinear *= mix(vec3(1.0), lightTint, dusk);

  // Delicate photographic vignette in linear light
  float vig = 1.0 - smoothstep(0.05, 0.56, distSq) * 0.44;
  mappedLinear *= vig;

  // SINGLE accurate Linear -> sRGB display encoding
  vec3 srgb = linearToSrgb(mappedLinear);

  fragColor = vec4(srgb, 1.0);
}
`;

export const QUALITY_PRESETS = {
  medium: { volScale: 0.48, minVolScale: 0.30, maxSteps: 44, lightSteps: 3, dprCap: 1.25, qualityLevel: 0 },
  high: { volScale: 0.56, minVolScale: 0.32, maxSteps: 52, lightSteps: 3, dprCap: 1.5, qualityLevel: 1 },
  ultra: { volScale: 0.68, minVolScale: 0.34, maxSteps: 64, lightSteps: 4, dprCap: 1.75, qualityLevel: 2 },
  cinematic: { volScale: 0.82, minVolScale: 0.37, maxSteps: 76, lightSteps: 5, dprCap: 2.0, qualityLevel: 3 },
};

const WEATHER_INV_SCALE = 1.0 / 7200.0;
let _sharedWeatherData = null;
let _sharedWeatherSize = 0;

function _smoothstep(edge0, edge1, x) {
  const t = THREE.MathUtils.clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3.0 - 2.0 * t);
}

function _sampleWeatherCPU(x, z, y, vortexStrength = 0.6) {
  if (!_sharedWeatherData || !_sharedWeatherSize) {
    return { r: 0.45, g: 0.5, b: 0.5, a: 0.5 };
  }
  const swirlExcess = Math.max(0.0, vortexStrength - 0.85);
  let u = x * WEATHER_INV_SCALE;
  let v = z * WEATHER_INV_SCALE;
  u += Math.sin(v * Math.PI * 2.0 + y * 0.0006) * (0.018 + swirlExcess * 0.024);
  if (swirlExcess > 0.01) {
    v += Math.cos(u * Math.PI * 2.0) * (0.022 * swirlExcess);
  }
  const size = _sharedWeatherSize;
  const fx = (((u % 1.0) + 1.0) % 1.0) * size;
  const fy = (((v % 1.0) + 1.0) % 1.0) * size;
  const ix = Math.floor(fx) % size;
  const iy = Math.floor(fy) % size;
  const idx = (iy * size + ix) * 4;
  return {
    r: _sharedWeatherData[idx] / 255.0,
    g: _sharedWeatherData[idx + 1] / 255.0,
    b: _sharedWeatherData[idx + 2] / 255.0,
    a: _sharedWeatherData[idx + 3] / 255.0,
  };
}

/**
 * Deterministic CPU cloud density probe matching the V7 Macro Weather Atlas & vertical
 * stratosphere ceiling in `volumetricClouds.js` (zero GPU readbacks!).
 * Accepts either `(worldPos, biome)` or `(worldPos, strataScale, cavernOpenness)`.
 * Returns `0..1` (0 = clear canyon/stratosphere air, 0.65..1.0 = deep inside thick billowing cloud!).
 */
export function sampleApproxCloudDensity(worldPos, biomeOrStrata = 1.0, cavernOpennessArg = 0.74) {
  const isBiomeObj = biomeOrStrata && typeof biomeOrStrata === 'object';
  const strataScale = isBiomeObj ? (biomeOrStrata.strataScale ?? 1.0) : (biomeOrStrata ?? 1.0);
  const cavernOpenness = isBiomeObj ? (biomeOrStrata.cavernOpenness ?? 0.74) : (cavernOpennessArg ?? 0.74);
  const cirrusStreaks = isBiomeObj ? (biomeOrStrata.cirrusStreaks ?? 0.32) : 0.32;
  const densityScale = isBiomeObj ? (biomeOrStrata.densityScale ?? 1.0) : 1.0;
  const vortexStrength = isBiomeObj ? (biomeOrStrata.vortexStrength ?? 0.6) : 0.6;
  const canyonStrength = isBiomeObj ? (biomeOrStrata.canyonWallStrength ?? 1.0) : 1.0;
  const castleStrength = isBiomeObj ? (biomeOrStrata.castleTowerStrength ?? 1.0) : 1.0;

  const w = _sampleWeatherCPU(worldPos.x, worldPos.z, worldPos.y, vortexStrength);
  const localTopAlt = 515.0 + w.a * 175.0 + w.r * 135.0;
  const stratCloudFade = 1.0 - _smoothstep(localTopAlt - 125.0, localTopAlt + 75.0, worldPos.y);
  if (stratCloudFade <= 0.01) return 0.0;

  const cirrusMode = _smoothstep(0.65, 1.38, cirrusStreaks);
  const abyssZone = _smoothstep(-320.0, -780.0, worldPos.y);

  // 1. Mid-canyon organic shelves (exact match to TYPE E in volumetricClouds.js)
  const shelfVert = _smoothstep(0.26, 0.86, 0.5 + 0.5 * Math.cos((worldPos.y + (w.a - 0.5) * 160.0) * 0.0125));
  const shelfCell = _smoothstep(0.54, 0.88, w.r * 0.58 + w.b * 0.42);
  const midCanyonBank = shelfCell * shelfVert * (1.0 - cirrusMode * 0.66) * (1.0 - abyssZone * 0.25);

  // 2. Rolling cloud-sea decks (TYPE A)
  const topoY = (w.a - 0.5) * 180.0 + (w.g - 0.5) * 95.0;
  const deckPhase = (worldPos.y + topoY + 52.0) * 0.0060 * strataScale;
  const deckLo = 0.42 + (-0.06 - 0.42) * cavernOpenness - abyssZone * 0.12;
  const deckHi = -0.42 + (-0.84 - -0.42) * cavernOpenness;
  const deckEnv = (1.0 - _smoothstep(deckHi, deckLo, Math.cos(deckPhase))) * (1.0 - cirrusMode * 0.76);
  const basinWindow = _smoothstep(0.18 + (0.44 - 0.18) * cavernOpenness, 0.56 + (0.80 - 0.56) * cavernOpenness, w.b);
  const seaMask = deckEnv * (0.20 + 0.76 * basinWindow);

  // 3. Convective thunderheads (TYPE B) & curved Juno canyon walls (TYPE C)
  const baseAlt = -215.0 + (w.a - 0.5) * 140.0 - abyssZone * 280.0;
  const towerH = 380.0 + w.r * 340.0 + w.a * 110.0;
  const hFrac = THREE.MathUtils.clamp((worldPos.y - baseAlt) / Math.max(180.0, towerH), -0.1, 1.15);
  const towerProfile = _smoothstep(-0.02, 0.14, hFrac) * (1.0 - _smoothstep(0.68, 1.04, hFrac));
  const castleMask = _smoothstep(0.46 + (0.62 - 0.46) * cavernOpenness, 0.88, w.r) * towerProfile * Math.min(1.25, castleStrength * 0.9);
  const ridgeField = w.g * 0.62 + w.r * 0.38;
  const cliffMask = _smoothstep(0.50 + (0.64 - 0.50) * cavernOpenness, 0.86, ridgeField) * Math.min(1.25, canyonStrength * 0.85);

  const raw = Math.min(1.0, Math.max(midCanyonBank * 0.92, seaMask * 0.86 + castleMask * 0.72 + cliffMask * 0.58)) * stratCloudFade;
  return THREE.MathUtils.clamp(raw * (0.65 + 0.35 * densityScale), 0.0, 1.0);
}

export class HDRPipeline {
  constructor(renderer, cloudTextures) {
    this.renderer = renderer;
    this.quality = 'high';
    this.preset = QUALITY_PRESETS.high;

    if (cloudTextures?.weatherData) {
      _sharedWeatherData = cloudTextures.weatherData;
      _sharedWeatherSize = cloudTextures.weatherSize || 256;
    }

    // Silent 60 FPS Dynamic Resolution Scaler state
    this.autoScaleEnabled = true;
    // A manual choice pins scene resolution. Cloud TAA can still budget its
    // separate buffer. Offline recording opts out of both controllers.
    this.renderScale = null;
    this._autoPixels = 2800000;
    this._slowSeconds = 0;
    this._fastSeconds = 0;
    this._stableSeconds = 0;
    this.dynamicVolScale = this.preset.volScale;
    this.isAutoScaled = false;
    this._emaFrameMs = 16.0;
    this._warmupFrames = 0;
    this._scaleCooldown = 0;
    this._lastResizeCssW = 1;
    this._lastResizeCssH = 1;

    this.width = 1;
    this.height = 1;
    this.volWidth = 1;
    this.volHeight = 1;

    // Temporal Reprojection (TAA) state
    this.historyIndex = 0;
    this.historyValid = false;
    this._prevAbsPos = new THREE.Vector3();
    this._currAbsPos = new THREE.Vector3();
    this._camDeltaWorld = new THREE.Vector3();
    this._currRotView = new THREE.Matrix4();
    this._prevRotProj = new THREE.Matrix4();
    this._prevLightningFlash = 0;
    this._prevSkyLuma = 0;
    this._prevEclipseAmount = 0;
    this._vaporColor = new THREE.Color();

    // Shared fullscreen quad scene
    this.fsCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.fsGeo = new THREE.PlaneGeometry(2, 2);
    this.fsMesh = new THREE.Mesh(this.fsGeo, null);
    this.fsMesh.frustumCulled = false;
    this.fsScene = new THREE.Scene();
    this.fsScene.add(this.fsMesh);

    const rtOpts = {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    };

    // Pass 1: Main 3D Scene HDR Buffer + DepthTexture
    this.depthTex = new THREE.DepthTexture(1, 1);
    this.depthTex.type = THREE.UnsignedIntType;
    this.depthTex.format = THREE.DepthFormat;
    this.depthTex.minFilter = THREE.NearestFilter;
    this.depthTex.magFilter = THREE.NearestFilter;

    this.sceneTarget = new THREE.WebGLRenderTarget(1, 1, {
      ...rtOpts,
      depthBuffer: true,
      depthTexture: this.depthTex,
    });

    // Pass 2: Clouds (0 = HDR radiance + transmittance, 1 = distance, vapor, sky coverage)
    this.cloudTarget = new THREE.WebGLRenderTarget(1, 1, {
      ...rtOpts,
      count: 2,
    });

    // Pass 2.5: Ping-Pong Temporal Accumulation History Buffers
    this.cloudHistoryTargets = [
      new THREE.WebGLRenderTarget(1, 1, rtOpts),
      new THREE.WebGLRenderTarget(1, 1, rtOpts),
    ];

    // Pass 3: Full-Res HDR Composite Buffer
    this.hdrTarget = new THREE.WebGLRenderTarget(1, 1, rtOpts);

    // Pass 4: 5-Level Dual-Kawase HDR Bloom Mip Chain
    this.bloomLevels = 5;
    this.bloomDownTargets = [];
    this.bloomUpTargets = [];
    for (let i = 0; i < this.bloomLevels; i++) {
      this.bloomDownTargets.push(new THREE.WebGLRenderTarget(1, 1, rtOpts));
      this.bloomUpTargets.push(new THREE.WebGLRenderTarget(1, 1, rtOpts));
    }

    this.shadowAtlas = new THREE.WebGLRenderTarget(...SHADOW_ATLAS_SIZE, rtOpts);

    // Cloud Raymarch Material (MRT)
    this.cloudMaterial = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: VOLUMETRIC_CLOUDS_FRAG,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uShadowAtlas: { value: this.shadowAtlas.texture },
        uShapeTex: { value: cloudTextures.shapeTex },
        uDetailTex: { value: cloudTextures.detailTex },
        uCurlTex: { value: cloudTextures.curlTex },
        uWeatherTex: { value: cloudTextures.weatherTex },
        uSceneDepth: { value: this.depthTex },

        uSamplePhase: { value: 0 },
        uTime: { value: 0 },
        uMaxSteps: { value: this.preset.maxSteps },
        uLightSteps: { value: this.preset.lightSteps },

        uCameraPos: { value: new THREE.Vector3() },
        uWorldOffset: { value: new THREE.Vector3() },
        uAltitudeY: { value: 0.0 },
        uInvProjection: { value: new THREE.Matrix4() },
        uInvView: { value: new THREE.Matrix4() },
        uNear: { value: 0.5 },
        uFar: { value: 2600 },

        uSkyZenith: { value: new THREE.Color() },
        uSkyHorizon: { value: new THREE.Color() },
        uSkyAbyss: { value: new THREE.Color() },
        uSunColor: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(0.36, 0.34, -0.87) },
        uCloudLit: { value: new THREE.Color() },
        uCloudMid: { value: new THREE.Color() },
        uCloudShadow: { value: new THREE.Color() },
        uAmbientTop: { value: new THREE.Color() },
        uAmbientBottom: { value: new THREE.Color() },
        uFogColor: { value: new THREE.Color() },
        uAuroraColorA: { value: new THREE.Color(0x12ffb8) },
        uAuroraColorB: { value: new THREE.Color(0x9e3bff) },
        uAccentColor: { value: new THREE.Color(0xffd28c) },

        uFrontSkyHorizon: { value: new THREE.Color(0xe3bd88) },
        uFrontCloudTint: { value: new THREE.Color(0xfbedd4) },
        uFrontStrength: { value: 0.0 },
        uFrontDir: { value: new THREE.Vector3(0.18, 0.04, -0.98).normalize() },

        uDensityScale: { value: 1.0 },
        uStrataScale: { value: 1.0 },
        uVortexStrength: { value: 0.6 },
        uHazeAmount: { value: 0.3 },
        uFogBankDensity: { value: 0.9 },
        uFlowTime: { value: 0.0 },
        uFlow: { value: new THREE.Vector4(1, 1, 0, 0) },
        uRainVeil: { value: 0 },
        uStormIntensity: { value: 0.45 },
        uMoonVisibility: { value: 1.0 },

        uBillowSharpness: { value: 1.0 },
        uWispCurl: { value: 1.0 },
        uCirrusStreaks: { value: 0.3 },
        uCavernOpenness: { value: 0.72 },
        uTurbulenceFreq: { value: 1.0 },
        uAuroraStrength: { value: 0.0 },
        uAuroraPulse: { value: 0.0 },
        uSunDogHalo: { value: 0.3 },
        uIridescence: { value: 0.25 },
        uTurbulenceMult: { value: 1.0 },
        uFxMult: { value: 1.0 },

        uCanyonWallStrength: { value: 1.0 },
        uCastleTowerStrength: { value: 1.0 },
        uRibbonShearStrength: { value: 0.85 },
        uStarFieldStrength: { value: 0.15 },

        uLenticularStrength: { value: 0.95 },
        uMammatusStrength: { value: 0.18 },
        uWaveBillowStrength: { value: 0.85 },

        uEclipseAmount: { value: 0.0 },
        uEclipseDir: { value: new THREE.Vector3(0.36, 0.34, -0.87).normalize() },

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
            new THREE.Color(0x9be2ff),
            new THREE.Color(0x9be2ff),
            new THREE.Color(0x9be2ff),
            new THREE.Color(0x9be2ff),
          ],
        },

        uSonarOrigin: { value: new THREE.Vector3() },
        uSonarRadius: { value: 0 },
        uSonarStrength: { value: 0 },
      },
    });

    // Share the current weather and solar uniforms. The shadow pass never
    // samples the texture it writes.
    const shadowUniforms = { ...this.cloudMaterial.uniforms };
    delete shadowUniforms.uShadowAtlas;
    this.shadowMaterial = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: CLOUD_SHADOW_FRAG,
      depthWrite: false,
      depthTest: false,
      uniforms: shadowUniforms,
    });

    // Temporal Accumulation (TAA) Resolve Material
    this.taaMaterial = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: CLOUD_TAA_FRAG,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uCurrCloudTex: { value: this.cloudTarget.textures[0] },
        uCurrMetaTex: { value: this.cloudTarget.textures[1] },
        uPrevCloudTex: { value: this.cloudHistoryTargets[0].texture },
        uCloudTexelSize: { value: new THREE.Vector2(1, 1) },
        uInvProjection: { value: new THREE.Matrix4() },
        uInvView: { value: new THREE.Matrix4() },
        uPrevRotProj: { value: new THREE.Matrix4() },
        uCamDeltaWorld: { value: new THREE.Vector3() },
        uResetHistory: { value: 1.0 },
        uLightningDelta: { value: 0.0 },
      },
    });

    // Bilateral Cloud Composite Material
    this.compositeMaterial = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BILATERAL_COMPOSITE_FRAG,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uSceneColor: { value: this.sceneTarget.texture },
        uSceneDepth: { value: this.depthTex },
        uCloudTex: { value: this.cloudHistoryTargets[0].texture },
        uCloudMetaTex: { value: this.cloudTarget.textures[1] },
        uCloudTexelSize: { value: new THREE.Vector2(1, 1) },
        uNear: { value: 0.5 },
        uFar: { value: 2600 },
        uTime: { value: 0 },
        uFxMult: { value: 1.0 },
        uFogBankDensity: { value: 0.9 },
        uCamCloudDensity: { value: 0.0 },
        uFlightBoost: { value: 0.0 },
        uVaporColor: { value: new THREE.Color(0xcab69b) },
        uCloudLit: { value: new THREE.Color(0xfbedd4) },
        uAccentColor: { value: new THREE.Color(0xffd28c) },
      },
    });

    // Bloom Materials
    this.bloomPrefilterMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLOOM_PREFILTER_FRAG,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uInputTex: { value: this.hdrTarget.texture },
        uTexelSize: { value: new THREE.Vector2(1, 1) },
        uThreshold: { value: 1.24 },
        uKnee: { value: 0.50 },
      },
    });

    this.bloomDownMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLOOM_DOWN_FRAG,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uInputTex: { value: null },
        uTexelSize: { value: new THREE.Vector2(1, 1) },
      },
    });

    this.bloomUpMat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLOOM_UP_FRAG,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uInputTex: { value: null },
        uPrevTex: { value: null },
        uTexelSize: { value: new THREE.Vector2(1, 1) },
        uRadius: { value: 1.35 },
      },
    });

    // Final AgX Tone Mapping Material
    this.finalMaterial = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: FINAL_AGX_FRAG,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uHdrTex: { value: this.hdrTarget.texture },
        uBloomTex: { value: this.bloomUpTargets[0].texture },
        uBloomStrength: { value: 0.68 },
        uExposure: { value: 1.15 },
        uBoostAmount: { value: 0 },
        uLightningFlash: { value: 0 },
        uAmmoniaLight: { value: 0 },
      },
    });

    this._invView = new THREE.Matrix4();
  }

  // Reprojection samples normalized UVs. Keep the last completed frame at
  // its original size and only resize the other target before overwriting it.
  // Both targets converge to the new dimensions in two frames without a copy.
  _prepareHistoryTarget() {
    const target = this.cloudHistoryTargets[1 - this.historyIndex];
    target.setSize(this.volWidth, this.volHeight);
    return target;
  }

  resetHistory() {
    this.historyValid = false;
  }

  /**
   * Instance helper matching GPU `sampleCloudDensity` mid-canyon cloud banks & decks (`0..1`).
   */
  sampleApproxCloudDensity(worldPos, biomeOrStrata, cavernOpenness) {
    return sampleApproxCloudDensity(worldPos, biomeOrStrata, cavernOpenness);
  }

  /**
   * Finds a guaranteed thick billowing cloud core ahead/near `fromPos` via the V7 Macro Weather Atlas
   * for Autopilot cloud-entry swoops or `window.__JOVIAN__.flyIntoCloud()`.
   */
  findNearestCloudCore(fromPos, forwardDir, biome) {
    const fwd = forwardDir ? forwardDir.clone().normalize() : new THREE.Vector3(0, 0, -1);
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    if (right.lengthSq() < 1e-4) right.set(1, 0, 0);
    right.normalize();

    let bestPos = fromPos.clone().addScaledVector(fwd, 420);
    let bestScore = -1e9;
    const cand = new THREE.Vector3();

    // Radial-grid probe across 240m..1050m ahead to pick an organic storm shelf or thunderhead core
    const targetY = THREE.MathUtils.clamp(fromPos.y, -380, 260);
    for (let r = 240; r <= 1040; r += 160) {
      for (let a = -3; a <= 3; a++) {
        const lateral = a * 185;
        for (let dy = -90; dy <= 90; dy += 90) {
          cand.copy(fromPos).addScaledVector(fwd, r).addScaledVector(right, lateral);
          cand.y = targetY + dy;
          const density = sampleApproxCloudDensity(cand, biome);
          const dist = cand.distanceTo(fromPos);
          const align = Math.max(0, (cand.x - fromPos.x) * fwd.x + (cand.z - fromPos.z) * fwd.z) / Math.max(1, dist);
          const score = density * 2.6 + align * 0.55 - dist * 0.0007;
          if (score > bestScore) {
            bestScore = score;
            bestPos.copy(cand);
          }
        }
      }
    }
    return bestPos;
  }

  // Respond to sustained pressure first in the expensive volumetric pass.
  // Resize the whole scene much less frequently and only in Auto mode.
  updateAdaptivePerformance(frameMs, dtSec) {
    if (!this.autoScaleEnabled || frameMs <= 0 || frameMs > 450) return;
    const ms = Math.min(frameMs, 95);
    const k = 1 - Math.exp(-dtSec * 5.0);
    this._emaFrameMs += (ms - this._emaFrameMs) * k;
    this._scaleCooldown = Math.max(0, this._scaleCooldown - dtSec);
    if (++this._warmupFrames < 10 || this._scaleCooldown > 0) return;

    const { minVolScale: floor, volScale: ceiling } = this.preset;
    const cost = this._emaFrameMs;
    const slow = cost > 18.8;
    const fast = cost < 14.2;
    const atFloor = this.dynamicVolScale <= floor + 0.005;
    this._slowSeconds = slow && atFloor ? this._slowSeconds + dtSec : 0;
    this._fastSeconds = fast ? this._fastSeconds + dtSec : 0;
    // A vsynced 60 Hz display never reports sub-14 ms frames. After a long
    // stable stretch try one small increase, backing off if it misses budget.
    this._stableSeconds = cost < 17.3 ? this._stableSeconds + dtSec : 0;
    const stable = this._stableSeconds > 8;

    if (this.renderScale === null) {
      const area = this.width * this.height;
      if (this._slowSeconds > 0.62 && area > 1460000) {
        this._autoPixels = Math.max(1440000, area * Math.max(0.62, Math.min(0.84, 16.67 / cost)));
        this.resize(this._lastResizeCssW, this._lastResizeCssH);
        return;
      }
      if ((this._fastSeconds > 2.2 || stable) && this._sceneReduced) {
        this._autoPixels = area * (fast ? 1.14 : 1.08);
        // Keep the existing cloud pixel budget as the scene grows.
        this.resize(this._lastResizeCssW, this._lastResizeCssH, this.volWidth * this.volHeight);
        return;
      }
    }

    let next = this.dynamicVolScale;
    if (slow && !atFloor) {
      // Cost scales approximately with the number of pixels, not their width.
      next = Math.max(floor, next * THREE.MathUtils.clamp(Math.sqrt(16.2 / cost), 0.66, 0.93));
    } else if ((this._fastSeconds > 0.85 || stable) && next < ceiling) {
      next = Math.min(ceiling, next + (fast ? 0.035 : 0.015));
    }
    if (next === this.dynamicVolScale) return;
    this.dynamicVolScale = next;
    this.isAutoScaled = this._sceneReduced || next < ceiling - 0.005;
    this._scaleCooldown = 0.45;
    this._slowSeconds = this._fastSeconds = 0;
    if (slow || stable) this._stableSeconds = 0;
    this._applyCloudBufferScale();
  }

  setRenderScale(scale) {
    if (scale !== null && (!Number.isFinite(scale) || scale < 0.5 || scale > 1)) return;
    this.renderScale = scale;
    this._autoPixels = 2800000;
    this.dynamicVolScale = this.preset.volScale;
    this.resize(this._lastResizeCssW, this._lastResizeCssH);
  }

  _applyCloudBufferScale() {
    const targetVolW = Math.max(2, Math.floor(this.width * this.dynamicVolScale));
    const targetVolH = Math.max(2, Math.floor(this.height * this.dynamicVolScale));
    if (Math.abs(targetVolW - this.volWidth) < 6 && Math.abs(targetVolH - this.volHeight) < 6) {
      return;
    }
    this.volWidth = targetVolW;
    this.volHeight = targetVolH;

    this.cloudTarget.setSize(this.volWidth, this.volHeight);

    const invVolW = 1.0 / this.volWidth;
    const invVolH = 1.0 / this.volHeight;
    this.taaMaterial.uniforms.uCloudTexelSize.value.set(invVolW, invVolH);
    this.compositeMaterial.uniforms.uCloudTexelSize.value.set(invVolW, invVolH);
  }

  setQuality(qualityKey) {
    if (!QUALITY_PRESETS[qualityKey]) return;
    this.quality = qualityKey;
    this.preset = QUALITY_PRESETS[qualityKey];
    this.dynamicVolScale = this.preset.volScale;
    this.isAutoScaled = false;
    this._autoPixels = 2800000;
    this.cloudMaterial.uniforms.uMaxSteps.value = this.preset.maxSteps;
    this.cloudMaterial.uniforms.uLightSteps.value = this.preset.lightSteps;
    this.resize(this._lastResizeCssW, this._lastResizeCssH);
  }

  resize(cssWidth, cssHeight, cloudBudget = 560000 + this.preset.qualityLevel * 86000) {
    this._lastResizeCssW = cssWidth;
    this._lastResizeCssH = cssHeight;
    const presetDpr = Math.min(window.devicePixelRatio || 1, this.preset.dprCap);
    const area = Math.max(1, cssWidth * cssHeight);
    const autoDpr = Math.min(presetDpr, Math.sqrt(this._autoPixels / area));
    const dpr = !this.autoScaleEnabled ? presetDpr :
      this.renderScale === null ? autoDpr : this.renderScale * presetDpr;
    this._sceneReduced = this.renderScale === null && dpr < presetDpr - 0.001;
    // Set the backing store once. CSS dimensions and the DOM HUD never scale.
    this.renderer.setDrawingBufferSize(cssWidth, cssHeight, dpr);
    const w = Math.max(2, Math.floor(cssWidth * dpr));
    const h = Math.max(2, Math.floor(cssHeight * dpr));
    this.width = w;
    this.height = h;

    this._warmupFrames = 0;
    this._emaFrameMs = 16.67;
    this._scaleCooldown = 0.38;
    this._slowSeconds = this._fastSeconds = this._stableSeconds = 0;
    const effScale = this.autoScaleEnabled
      ? THREE.MathUtils.clamp(Math.min(this.dynamicVolScale, Math.sqrt(cloudBudget / (w * h))),
          this.preset.minVolScale, this.preset.volScale)
      : this.preset.volScale;
    this.dynamicVolScale = effScale;
    this.isAutoScaled = this._sceneReduced || effScale < this.preset.volScale - 0.005;
    this.volWidth = Math.max(2, Math.floor(w * effScale));
    this.volHeight = Math.max(2, Math.floor(h * effScale));

    this.sceneTarget.setSize(w, h);
    this.hdrTarget.setSize(w, h);
    this.cloudTarget.setSize(this.volWidth, this.volHeight);

    const invVolW = 1.0 / this.volWidth;
    const invVolH = 1.0 / this.volHeight;
    this.taaMaterial.uniforms.uCloudTexelSize.value.set(invVolW, invVolH);
    this.compositeMaterial.uniforms.uCloudTexelSize.value.set(invVolW, invVolH);

    // Resize 5-level Kawase bloom pyramid
    let bw = Math.max(2, Math.floor(w * 0.5));
    let bh = Math.max(2, Math.floor(h * 0.5));
    for (let i = 0; i < this.bloomLevels; i++) {
      this.bloomDownTargets[i].setSize(bw, bh);
      this.bloomUpTargets[i].setSize(bw, bh);
      bw = Math.max(2, Math.floor(bw * 0.5));
      bh = Math.max(2, Math.floor(bh * 0.5));
    }
  }

  render(scene, camera, state) {
    const r = this.renderer;

    // 1. Render Main 3D Scene (creatures, lightning, sprites, diamond rain, virga, vapor cards)
    r.setRenderTarget(this.sceneTarget);
    r.setClearColor(0x000000, 0);
    r.clear(true, true, false);
    r.render(scene, camera);

    // 2. Sync Cloud Raymarcher Uniforms & Render Volumetric Clouds (MRT)
    const cu = this.cloudMaterial.uniforms;
    const b = state.biome;
    const turbMult = state.turbulenceMultiplier ?? 1.0;
    const fxMult = state.fxMultiplier ?? 1.0;
    const auroraPulse = state.auroraPulse ?? 0.0;

    cu.uTime.value = state.time;
    cu.uSamplePhase.value = (cu.uSamplePhase.value + 0.61803398875) % 1;
    cu.uCameraPos.value.copy(camera.position);
    cu.uWorldOffset.value.copy(state.worldOffset);
    cu.uAltitudeY.value = state.altitudeY ?? (camera.position.y + state.worldOffset.y);
    cu.uInvProjection.value.copy(camera.projectionMatrixInverse);
    this._invView.copy(camera.matrixWorld);
    cu.uInvView.value.copy(this._invView);
    cu.uNear.value = camera.near;
    cu.uFar.value = camera.far;

    cu.uSkyZenith.value.copy(b.skyZenith);
    cu.uSkyHorizon.value.copy(b.skyHorizon);
    cu.uSkyAbyss.value.copy(b.skyAbyss);
    cu.uSunColor.value.copy(b.sunColor);
    cu.uSunDir.value.copy(b.sunDir);
    cu.uCloudLit.value.copy(b.cloudLit);
    cu.uCloudMid.value.copy(b.cloudMid);
    cu.uCloudShadow.value.copy(b.cloudShadow);
    cu.uAmbientTop.value.copy(b.ambientTop);
    cu.uAmbientBottom.value.copy(b.ambientBottom);
    cu.uFogColor.value.copy(b.fogColor);
    if (b.auroraColorA) cu.uAuroraColorA.value.copy(b.auroraColorA);
    if (b.auroraColorB) cu.uAuroraColorB.value.copy(b.auroraColorB);
    if (b.accentColor) cu.uAccentColor.value.copy(b.accentColor);

    if (b.frontSkyHorizon) cu.uFrontSkyHorizon.value.copy(b.frontSkyHorizon);
    if (b.frontCloudTint) cu.uFrontCloudTint.value.copy(b.frontCloudTint);
    cu.uFrontStrength.value = b.frontStrength ?? 0.0;
    if (b.frontDirection) cu.uFrontDir.value.copy(b.frontDirection);

    cu.uDensityScale.value = b.densityScale * state.densityMultiplier;
    cu.uStrataScale.value = b.strataScale;
    cu.uVortexStrength.value = b.vortexStrength;
    cu.uHazeAmount.value = b.hazeAmount;
    cu.uFogBankDensity.value = b.fogBankDensity ?? 0.9;
    cu.uFlowTime.value = state.weather?.phase ?? state.time * state.windMultiplier;
    if (state.weather) cu.uFlow.value.copy(state.weather.flow);
    cu.uRainVeil.value = (state.weather?.density ?? b.rainDensity) * fxMult;
    cu.uStormIntensity.value = state.effectiveStorm;
    cu.uMoonVisibility.value = b.moonVisibility;

    cu.uBillowSharpness.value = b.billowSharpness ?? 1.0;
    cu.uWispCurl.value = b.wispCurl ?? 1.0;
    cu.uCirrusStreaks.value = b.cirrusStreaks ?? 0.3;
    cu.uCavernOpenness.value = b.cavernOpenness ?? 0.7;
    cu.uTurbulenceFreq.value = b.turbulenceFreq ?? 1.0;
    cu.uAuroraStrength.value = b.auroraStrength ?? 0.0;
    cu.uAuroraPulse.value = auroraPulse;
    cu.uSunDogHalo.value = b.sunDogHalo ?? 0.25;
    cu.uIridescence.value = b.iridescence ?? 0.2;
    cu.uTurbulenceMult.value = turbMult;
    cu.uFxMult.value = fxMult;

    cu.uCanyonWallStrength.value = b.canyonWallStrength ?? 1.0;
    cu.uCastleTowerStrength.value = b.castleTowerStrength ?? 1.0;
    cu.uRibbonShearStrength.value = b.ribbonShearStrength ?? 0.85;
    cu.uStarFieldStrength.value = b.starFieldStrength ?? 0.15;

    cu.uLenticularStrength.value = b.lenticularStrength ?? 0.45;
    cu.uMammatusStrength.value = b.mammatusStrength ?? 0.35;
    cu.uWaveBillowStrength.value = b.waveBillowStrength ?? 0.65;

    const eclipseAmount = THREE.MathUtils.clamp(state.eclipseAmount ?? 0.0, 0.0, 1.0);
    cu.uEclipseAmount.value = eclipseAmount;
    if (state.eclipseDir) {
      cu.uEclipseDir.value.set(
        state.eclipseDir.x ?? 0,
        state.eclipseDir.y ?? 0,
        state.eclipseDir.z ?? -1
      );
      if (cu.uEclipseDir.value.lengthSq() > 1e-6) {
        cu.uEclipseDir.value.normalize();
      } else {
        cu.uEclipseDir.value.copy(b.sunDir);
      }
    } else {
      cu.uEclipseDir.value.copy(b.sunDir);
    }

    // Active lightning bolts (camera-relative)
    for (let i = 0; i < 4; i++) {
      const bolt = state.activeBolts[i];
      if (bolt) {
        cu.uLightningPos.value[i].set(
          bolt.pos.x - camera.position.x,
          bolt.pos.y - camera.position.y,
          bolt.pos.z - camera.position.z,
          bolt.intensity
        );
        cu.uLightningCol.value[i].copy(bolt.color);
      } else {
        cu.uLightningPos.value[i].set(0, 0, 0, 0);
      }
    }

    // Active Sonar Wave (camera-relative)
    cu.uSonarOrigin.value.copy(state.sonar.origin).sub(camera.position);
    cu.uSonarRadius.value = state.sonar.radius;
    cu.uSonarStrength.value = state.sonar.strength;

    this.fsMesh.material = this.shadowMaterial;
    r.setRenderTarget(this.shadowAtlas);
    r.render(this.fsScene, this.fsCamera);

    this.fsMesh.material = this.cloudMaterial;
    r.setRenderTarget(this.cloudTarget);
    r.render(this.fsScene, this.fsCamera);

    // 2.5. Camera-Reprojected Temporal Accumulation (TAA) on Volumetric Cloud Buffer
    this._currAbsPos.copy(camera.position).add(state.worldOffset);
    this._camDeltaWorld.copy(this._currAbsPos).sub(this._prevAbsPos);

    // Reset history automatically on frame 1, teleport (>200m jump), instant biome snap, or instant eclipse snap
    const skyLuma = b.skyZenith.r * 0.2126 + b.skyZenith.g * 0.7152 + b.skyZenith.b * 0.0722;
    const abruptBiomeJump = this.historyValid && Math.abs(skyLuma - this._prevSkyLuma) > 0.35;
    const abruptEclipseJump = this.historyValid && Math.abs(eclipseAmount - this._prevEclipseAmount) > 0.25;
    const teleported = this.historyValid && this._camDeltaWorld.lengthSq() > 40000;
    const resetHist = !this.historyValid || abruptBiomeJump || abruptEclipseJump || teleported;

    const readHistIdx = this.historyIndex;
    const writeHistIdx = 1 - this.historyIndex;
    const readTarget = this.cloudHistoryTargets[readHistIdx];
    const writeTarget = this._prepareHistoryTarget();

    const tu = this.taaMaterial.uniforms;
    tu.uCurrCloudTex.value = this.cloudTarget.textures[0];
    tu.uCurrMetaTex.value = this.cloudTarget.textures[1];
    tu.uPrevCloudTex.value = readTarget.texture;
    tu.uInvProjection.value.copy(camera.projectionMatrixInverse);
    tu.uInvView.value.copy(this._invView);
    tu.uPrevRotProj.value.copy(this._prevRotProj);
    tu.uCamDeltaWorld.value.copy(this._camDeltaWorld);
    tu.uResetHistory.value = resetHist ? 1.0 : 0.0;
    tu.uLightningDelta.value = Math.min(1.0, Math.abs((state.lightningFlash || 0) - this._prevLightningFlash) * 2.5);

    this.fsMesh.material = this.taaMaterial;
    r.setRenderTarget(writeTarget);
    r.render(this.fsScene, this.fsCamera);

    // Save camera rotation-only ViewProj & absolute world position for next frame's reprojection
    this._currRotView.copy(camera.matrixWorldInverse);
    this._currRotView.elements[12] = 0;
    this._currRotView.elements[13] = 0;
    this._currRotView.elements[14] = 0;
    this._prevRotProj.multiplyMatrices(camera.projectionMatrix, this._currRotView);
    this._prevAbsPos.copy(this._currAbsPos);
    this._prevLightningFlash = state.lightningFlash || 0;
    this._prevSkyLuma = skyLuma;
    this._prevEclipseAmount = eclipseAmount;
    this.historyIndex = writeHistIdx;
    this.historyValid = true;

    // 3. Bilateral Depth-Aware Composite (Scene + TAA-Resolved Clouds + Airplane Cloud-Entry Vapor Rush)
    const camCloudDensity =
      state.cameraCloudDensity ?? this.sampleApproxCloudDensity(this._currAbsPos, b);
    const compU = this.compositeMaterial.uniforms;
    compU.uCloudTex.value = writeTarget.texture;
    compU.uCloudMetaTex.value = this.cloudTarget.textures[1];
    compU.uNear.value = camera.near;
    compU.uFar.value = camera.far;
    compU.uTime.value = state.time;
    compU.uFxMult.value = fxMult;
    compU.uFogBankDensity.value = b.fogBankDensity ?? 0.9;
    compU.uCamCloudDensity.value = camCloudDensity;
    compU.uFlightBoost.value = state.boostAmount || 0;
    this._vaporColor.copy(b.fogColor).lerp(b.cloudLit, 0.42);
    compU.uVaporColor.value.copy(this._vaporColor);
    compU.uCloudLit.value.copy(b.cloudLit);
    if (b.accentColor) compU.uAccentColor.value.copy(b.accentColor);

    this.fsMesh.material = this.compositeMaterial;
    r.setRenderTarget(this.hdrTarget);
    r.render(this.fsScene, this.fsCamera);

    // 4. Dual-Kawase HDR Bloom Pass
    this.bloomPrefilterMat.uniforms.uTexelSize.value.set(1.0 / this.width, 1.0 / this.height);
    this.fsMesh.material = this.bloomPrefilterMat;
    r.setRenderTarget(this.bloomDownTargets[0]);
    r.render(this.fsScene, this.fsCamera);

    this.fsMesh.material = this.bloomDownMat;
    for (let i = 1; i < this.bloomLevels; i++) {
      const prev = this.bloomDownTargets[i - 1];
      this.bloomDownMat.uniforms.uInputTex.value = prev.texture;
      this.bloomDownMat.uniforms.uTexelSize.value.set(1.0 / prev.width, 1.0 / prev.height);
      r.setRenderTarget(this.bloomDownTargets[i]);
      r.render(this.fsScene, this.fsCamera);
    }

    // Upsample & accumulate bloom pyramid
    const bloomU = this.bloomUpMat.uniforms;
    this.fsMesh.material = this.bloomUpMat;
    let srcTex = this.bloomDownTargets[this.bloomLevels - 1].texture;
    let srcW = this.bloomDownTargets[this.bloomLevels - 1].width;
    let srcH = this.bloomDownTargets[this.bloomLevels - 1].height;
    for (let i = this.bloomLevels - 2; i >= 0; i--) {
      const dst = this.bloomUpTargets[i];
      bloomU.uInputTex.value = srcTex;
      bloomU.uPrevTex.value = this.bloomDownTargets[i].texture;
      bloomU.uTexelSize.value.set(1.0 / srcW, 1.0 / srcH);
      r.setRenderTarget(dst);
      r.render(this.fsScene, this.fsCamera);
      srcTex = dst.texture;
      srcW = dst.width;
      srcH = dst.height;
    }

    // 5. Final True AgX Filmic HDR Output Pass to Screen
    const fu = this.finalMaterial.uniforms;
    fu.uBloomTex.value = this.bloomUpTargets[0].texture;
    fu.uBloomStrength.value = state.bloomStrength;
    fu.uExposure.value = state.exposure;
    fu.uBoostAmount.value = state.boostAmount;
    fu.uLightningFlash.value = state.lightningFlash;
    fu.uAmmoniaLight.value = (b.weights?.[0] ?? 0) * (1 - eclipseAmount);

    this.fsMesh.material = this.finalMaterial;
    r.setRenderTarget(null);
    r.render(this.fsScene, this.fsCamera);
  }
}
