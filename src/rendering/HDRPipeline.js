import * as THREE from 'three';
import { FULLSCREEN_VERT, VOLUMETRIC_CLOUDS_FRAG } from '../shaders/volumetricClouds.js';

/**
 * Full-HDR WebGL2 Rendering Pipeline (HalfFloatType throughout):
 * 1. Main 3D Scene Render -> HalfFloat RGBA + DepthTexture (creatures, lightning, sprites, diamond rain, virga, wisps)
 * 2. Adaptive-Resolution Volumetric Cloud Raymarching (MRT count: 2) ->
 *      Attachment 0: premultiplied HDR radiance + transmittance
 *      Attachment 1: optical-weighted cloud distance + near-camera vapor density + scene raw depth
 * 2.5. Camera-Reprojected Temporal Accumulation (TAA) on ping-pong HalfFloat history buffers:
 *      Floating-origin-safe world-delta reprojection + 3x3 Reinhard-YCoCg variance clipping +
 *      depth-edge rejection -> eliminates blue-noise grain & resolves 2m wispy smoke razor-sharp at 60 FPS!
 * 3. Snapped-Texel Depth-Aware Bilateral Upsample & Scene Compositing + In-Cloud Vapor Immersion
 * 4. 5-Level Dual-Kawase True HDR Bloom (Karis luminance-weighted prefilter)
 * 5. Final True Rec2020 AgX Filmic HDR Tone Mapping + Occluded Radial God-Rays + Vignette + Film Grain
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

  if (uResetHistory > 0.5) {
    fragColor = curr;
    return;
  }

  float cloudDist = max(meta.r, 1.5);
  float currRawDepth = meta.b;
  bool currIsSky = currRawDepth >= 0.99995;

  // Reconstruct world-space ray direction and reproject through previous camera rotation + world delta
  // (immune to 4096m floating-origin shifts and zero precision drift at arbitrary distances!)
  vec2 ndc = vUv * 2.0 - 1.0;
  vec4 viewRay = uInvProjection * vec4(ndc, 1.0, 1.0);
  viewRay.xyz /= viewRay.w;
  vec3 rd = normalize((uInvView * vec4(viewRay.xyz, 0.0)).xyz);

  vec3 prevLocalPos = rd * cloudDist + uCamDeltaWorld;
  vec4 prevClip = uPrevRotProj * vec4(prevLocalPos, 1.0);

  if (prevClip.w <= 0.001) {
    fragColor = curr;
    return;
  }

  vec2 prevUv = (prevClip.xy / prevClip.w) * 0.5 + 0.5;
  if (prevUv.x < 0.001 || prevUv.x > 0.999 || prevUv.y < 0.001 || prevUv.y > 0.999) {
    fragColor = curr;
    return;
  }

  // 3x3 Neighborhood AABB + Variance Statistics in Reinhard-YCoCg space + transmittance bounds
  vec3 m1 = vec3(0.0);
  vec3 m2 = vec3(0.0);
  vec3 minYcc = vec3(1e6);
  vec3 maxYcc = vec3(-1e6);
  float minA = 1.0;
  float maxA = 0.0;
  float depthEdgeCount = 0.0;

  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 tapUv = clamp(vUv + vec2(float(x), float(y)) * uCloudTexelSize, vec2(0.0005), vec2(0.9995));
      vec4 s = texture(uCurrCloudTex, tapUv);
      vec3 ycc = hdrToCompYCoCg(s.rgb);
      m1 += ycc;
      m2 += ycc * ycc;
      minYcc = min(minYcc, ycc);
      maxYcc = max(maxYcc, ycc);
      minA = min(minA, s.a);
      maxA = max(maxA, s.a);

      float nDepth = texture(uCurrMetaTex, tapUv).b;
      if ((nDepth >= 0.99995) != currIsSky) {
        depthEdgeCount += 1.0;
      }
    }
  }

  vec3 mean = m1 / 9.0;
  vec3 variance = max(vec3(0.0), (m2 / 9.0) - mean * mean);
  vec3 sigma = sqrt(variance);

  // Tight variance box clipped to true 3x3 min/max prevents any ghosting or ringing
  float gamma = depthEdgeCount > 0.5 ? 0.90 : 1.30;
  vec3 boxMin = max(minYcc, mean - sigma * gamma);
  vec3 boxMax = min(maxYcc, mean + sigma * gamma);

  vec4 histRaw = texture(uPrevCloudTex, prevUv);
  bool histInvalid = any(isnan(histRaw)) || any(isinf(histRaw));
  vec4 hist = histInvalid ? curr : vec4(sanitizeHdr(histRaw.rgb), clamp(histRaw.a, 0.0, 1.0));
  vec3 histYcc = clamp(hdrToCompYCoCg(hist.rgb), boxMin, boxMax);
  float histA = clamp(hist.a, minA, maxA);

  // Adaptive blend alpha: smooth 0.16 accumulation when steady, brisk 0.36+ on fast turns/edges/flashes
  vec2 uvVelPx = (prevUv - vUv) / uCloudTexelSize;
  float velFactor = clamp(length(uvVelPx) * 0.032, 0.0, 1.0);
  float edgeReject = clamp(depthEdgeCount * 0.14, 0.0, 0.45);
  float blendAlpha = histInvalid
    ? 1.0
    : clamp(mix(0.16, 0.36, velFactor) + edgeReject + uLightningDelta * 0.40, 0.15, 0.92);

  vec3 currYcc = hdrToCompYCoCg(curr.rgb);
  vec3 resolvedYcc = mix(histYcc, currYcc, blendAlpha);
  float resolvedA = mix(histA, curr.a, blendAlpha);

  fragColor = vec4(sanitizeHdr(compYCoCgToHdr(resolvedYcc)), clamp(resolvedA, 0.0, 1.0));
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

  // Snap bilateral taps to exact low-res cloud texel centers so each uSceneDepth tap
  // matches the exact depth sample marched by volumetricClouds.js (zero silhouette haloing!)
  vec2 baseCenter = (floor(vUv / uCloudTexelSize) + 0.5) * uCloudTexelSize;

  vec4 cloudSum = vec4(0.0);
  float weightSum = 0.0;
  bool nearDepthEdge = false;

  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 uv = clamp(baseCenter + vec2(float(x), float(y)) * uCloudTexelSize, vec2(0.0005), vec2(0.9995));
      float sRaw = texture(uSceneDepth, uv).r;
      bool sIsSky = sRaw >= 0.99995;
      if (isSkyPixel != sIsSky) {
        nearDepthEdge = true;
        continue;
      }

      vec4 c = texture(uCloudTex, uv);
      float spatialW = (x == 0 && y == 0) ? 1.0 : ((x == 0 || y == 0) ? 0.55 : 0.25);
      float depthW = 1.0;
      if (!isSkyPixel) {
        float sZ = linDepth(sRaw);
        float depthDiff = abs(centerZ - sZ) / max(14.0, centerZ * 0.12);
        depthW = exp(-depthDiff * depthDiff * 2.8);
        if (depthW < 0.85) nearDepthEdge = true;
      }

      float w = spatialW * depthW;
      cloudSum += c * w;
      weightSum += w;
    }
  }

  vec4 cloud;
  if (!nearDepthEdge) {
    // Pure sky/cloud or interior creature pixels: sharp hardware bilinear upsample of TAA-crisp clouds
    cloud = texture(uCloudTex, vUv);
  } else if (weightSum > 0.0005) {
    cloud = cloudSum / weightSum;
  } else {
    cloud = isSkyPixel ? texture(uCloudTex, vUv) : vec4(0.0, 0.0, 0.0, 1.0);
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
  float nearVapor = texture(uCloudMetaTex, vUv).g;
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
  fragColor = vec4(prev + up * 0.65, 1.0);
}
`;

const FINAL_AGX_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
layout(location = 0) out vec4 fragColor;

uniform sampler2D uHdrTex;
uniform sampler2D uBloomTex;
uniform vec2 uResolution;
uniform float uExposure;
uniform float uBloomStrength;
uniform float uTime;
uniform float uBoostAmount;
uniform float uLightningFlash;
uniform float uFxMult;
uniform vec2 uSunScreenPos;
uniform float uSunOnScreen;
uniform vec3 uSunColor;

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

  vec3 luma = vec3(dot(val, vec3(0.2126, 0.7152, 0.0722)));
  val = pow(max(val, vec3(1e-6)), vec3(1.12));
  val = mix(luma, val, 1.18);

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

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 centered = vUv - 0.5;
  float distSq = dot(centered, centered);

  // Subtle dynamic chromatic aberration during boost or shockwave lightning flash
  float chromaAmt = (0.0007 + uBoostAmount * 0.0040 + uLightningFlash * 0.0028) * distSq;
  vec3 hdr;
  if (chromaAmt > 0.00014) {
    vec2 dir = centered * chromaAmt;
    hdr.r = texture(uHdrTex, vUv + dir).r;
    hdr.g = texture(uHdrTex, vUv).g;
    hdr.b = texture(uHdrTex, vUv - dir).b;
  } else {
    hdr = texture(uHdrTex, vUv).rgb;
  }

  vec3 bloom = texture(uBloomTex, vUv).rgb;

  // Occluded Radial Crepuscular Sun Shafts (samples sunlit cloud breaks toward sun!)
  vec3 sunShafts = vec3(0.0);
  if (uSunOnScreen > 0.01 && uFxMult > 0.01) {
    vec2 toSun = uSunScreenPos - vUv;
    float sunDist = length(toSun);
    vec2 stepUv = toSun * (0.48 / 10.0);
    float dither = hash12(gl_FragCoord.xy + fract(uTime * 11.7) * 50.0);
    vec2 sampleUv = vUv + stepUv * dither;
    float weight = 1.0;
    vec3 shaftSum = vec3(0.0);
    for (int i = 0; i < 10; i++) {
      sampleUv += stepUv;
      vec2 clampedUv = clamp(sampleUv, vec2(0.002), vec2(0.998));
      vec3 bTap = texture(uBloomTex, clampedUv).rgb;
      shaftSum += bTap * weight;
      weight *= 0.84;
    }
    float radialAtten = exp(-sunDist * 1.42);
    sunShafts = shaftSum * (0.034 * radialAtten * uSunOnScreen * clamp(uFxMult, 0.0, 1.8));
  }

  vec3 combined = hdr + bloom * (uBloomStrength * 0.42) + sunShafts;

  // Dynamic exposure adaptation (smooth iris compression during close superbolts)
  float adaptExposure = uExposure / (1.0 + uLightningFlash * 0.28);
  vec3 mappedLinear = agxToneMapLinear(combined * adaptExposure);

  // Delicate photographic vignette in linear light
  float vig = 1.0 - smoothstep(0.30, 1.18, distSq * 1.45) * 0.28;
  mappedLinear *= vig;

  // SINGLE accurate Linear -> sRGB display encoding
  vec3 srgb = linearToSrgb(mappedLinear);

  // Fine cinema film grain (eliminates 8-bit banding in deep twilight/aurora skies)
  float grain = (hash12(gl_FragCoord.xy + fract(uTime * 17.3) * 100.0) - 0.5) * (1.6 / 255.0);
  srgb = clamp(srgb + grain, 0.0, 1.0);

  fragColor = vec4(srgb, 1.0);
}
`;

export const QUALITY_PRESETS = {
  medium: { volScale: 0.44, maxSteps: 44, lightSteps: 3, dprCap: 1.25, qualityLevel: 0 },
  high: { volScale: 0.52, maxSteps: 52, lightSteps: 4, dprCap: 1.5, qualityLevel: 1 },
  ultra: { volScale: 0.64, maxSteps: 64, lightSteps: 5, dprCap: 1.75, qualityLevel: 2 },
  cinematic: { volScale: 0.80, maxSteps: 78, lightSteps: 6, dprCap: 2.0, qualityLevel: 3 },
};

function _smoothstep(edge0, edge1, x) {
  const t = THREE.MathUtils.clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3.0 - 2.0 * t);
}

/**
 * Deterministic CPU cloud density probe matching the EXACT mid-canyon cloud-bank pods &
 * vertical deck rhythm in `volumetricClouds.js` (zero GPU readbacks!).
 * Accepts either `(worldPos, biome)` or `(worldPos, strataScale, cavernOpenness)`.
 * Returns `0..1` (0 = clear canyon vista, 0.65..1.0 = deep inside thick billowing cloud core!).
 */
export function sampleApproxCloudDensity(worldPos, biomeOrStrata = 1.0, cavernOpennessArg = 0.74) {
  const isBiomeObj = biomeOrStrata && typeof biomeOrStrata === 'object';
  const strataScale = isBiomeObj ? (biomeOrStrata.strataScale ?? 1.0) : (biomeOrStrata ?? 1.0);
  const cavernOpenness = isBiomeObj ? (biomeOrStrata.cavernOpenness ?? 0.74) : (cavernOpennessArg ?? 0.74);
  const cirrusStreaks = isBiomeObj ? (biomeOrStrata.cirrusStreaks ?? 0.32) : 0.32;
  const densityScale = isBiomeObj ? (biomeOrStrata.densityScale ?? 1.0) : 1.0;

  const cirrusMode = _smoothstep(0.65, 1.38, cirrusStreaks);

  // 1. Exact matching broad horizontal mid-canyon stratocumulus shelves (identical to volumetricClouds.js!)
  const bankPx = (worldPos.x + 260.0) * 0.0040;
  const bankPz = (worldPos.z + 390.0) * 0.0040;
  const bankPy = worldPos.y * 0.0135;
  const shelfVert = _smoothstep(0.20, 0.85, 0.5 + 0.5 * Math.cos(bankPy));
  const bankWave = Math.cos(bankPx) * Math.cos(bankPz);
  const midCanyonBank = _smoothstep(0.36, 0.90, bankWave) * shelfVert * (1.0 - cirrusMode * 0.58);

  // 2. Vertical repeating cloud decks & flanking canyon walls
  const deckPhase = (worldPos.y + 62.0) * 0.0066 * strataScale;
  const deckCos = Math.cos(deckPhase);
  const deckHi = -0.40 + (-0.84 - -0.40) * cavernOpenness;
  const deckLo = 0.46 + (-0.10 - 0.46) * cavernOpenness;
  const deckEnv = (1.0 - _smoothstep(deckHi, deckLo, deckCos)) * (1.0 - cirrusMode * 0.72);

  const flankWave = -Math.cos((worldPos.x + 120.0) * 0.004 + Math.sin(worldPos.z * 0.0019) * 1.1);
  const canyonFlank = _smoothstep(0.05, 0.82, flankWave) * (1.0 - cirrusMode * 0.82);

  const raw = Math.max(midCanyonBank * 0.96, deckEnv * 0.78 + canyonFlank * 0.30);
  return THREE.MathUtils.clamp(raw * (0.65 + 0.35 * densityScale), 0.0, 1.0);
}

export class HDRPipeline {
  constructor(renderer, cloudTextures) {
    this.renderer = renderer;
    this.quality = 'high';
    this.preset = QUALITY_PRESETS.high;
    this.frameCount = 0;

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

    // Pass 2: Volumetric Clouds MRT Buffer (0 = HDR radiance+transmittance, 1 = reprojection depth + vapor)
    this.cloudTarget = new THREE.WebGLRenderTarget(1, 1, {
      ...rtOpts,
      count: 2,
    });
    this.cloudTarget.textures[1].minFilter = THREE.NearestFilter;
    this.cloudTarget.textures[1].magFilter = THREE.NearestFilter;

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

    // Cloud Raymarch Material (MRT)
    this.cloudMaterial = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: VOLUMETRIC_CLOUDS_FRAG,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uShapeTex: { value: cloudTextures.shapeTex },
        uDetailTex: { value: cloudTextures.detailTex },
        uCurlTex: { value: cloudTextures.curlTex },
        uBlueNoiseTex: { value: cloudTextures.blueNoiseTex },
        uSceneDepth: { value: this.depthTex },

        uResolution: { value: new THREE.Vector2(1, 1) },
        uTime: { value: 0 },
        uFrame: { value: 0 },
        uMaxSteps: { value: this.preset.maxSteps },
        uLightSteps: { value: this.preset.lightSteps },
        uQualityLevel: { value: this.preset.qualityLevel },

        uCameraPos: { value: new THREE.Vector3() },
        uWorldOffset: { value: new THREE.Vector3() },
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
        uWindSpeed: { value: 1.0 },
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
        uResolution: { value: new THREE.Vector2(1, 1) },
        uExposure: { value: 1.15 },
        uBloomStrength: { value: 0.68 },
        uTime: { value: 0 },
        uBoostAmount: { value: 0 },
        uLightningFlash: { value: 0 },
        uFxMult: { value: 1.0 },
        uSunScreenPos: { value: new THREE.Vector2(0.5, 0.5) },
        uSunOnScreen: { value: 0 },
        uSunColor: { value: new THREE.Color(1, 0.9, 0.7) },
      },
    });

    this._sunProj = new THREE.Vector3();
    this._invView = new THREE.Matrix4();
    this._camForward = new THREE.Vector3();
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
   * Finds a guaranteed thick billowing mid-canyon cloud-bank core ahead/near `fromPos`
   * for Autopilot cloud-entry swoops or `window.__JOVIAN__.flyIntoCloud()`.
   */
  findNearestCloudCore(fromPos, forwardDir, biome) {
    const stepPeriod = Math.PI / 0.0040; // ~785m between broad horizontal cloud-bank shelves
    const fwd = forwardDir ? forwardDir.clone().normalize() : new THREE.Vector3(0, 0, -1);
    const searchOrigin = fromPos.clone().addScaledVector(fwd, 320);

    // Search nearby integer lattice peaks where cos(bankPx)*cos(bankPz) == +1 (i+j even!)
    const baseI = Math.round((searchOrigin.x + 260.0) / stepPeriod);
    const baseJ = Math.round((searchOrigin.z + 390.0) / stepPeriod);
    let bestPos = new THREE.Vector3(-260, 0, -390);
    let bestScore = -1e9;
    const cand = new THREE.Vector3();

    for (let di = -2; di <= 2; di++) {
      for (let dj = -2; dj <= 2; dj++) {
        const i = baseI + di;
        const j = baseJ + dj;
        if (((i + j) & 1) !== 0) continue; // Only peaks where cos(i*PI)*cos(j*PI) === +1!
        const cx = i * stepPeriod - 260.0;
        const cz = j * stepPeriod - 390.0;
        const yPeriod = (2.0 * Math.PI) / 0.0135;
        const cy = Math.round(fromPos.y / yPeriod) * yPeriod;

        cand.set(cx, cy, cz);
        const density = sampleApproxCloudDensity(cand, biome);
        const toCand = cand.clone().sub(fromPos);
        const dist = toCand.length();
        const align = dist > 1.0 ? toCand.dot(fwd) / dist : 1.0;
        const score = density * 2.4 + align * 0.6 - dist * 0.0008;
        if (score > bestScore) {
          bestScore = score;
          bestPos.copy(cand);
        }
      }
    }
    return bestPos;
  }

  setQuality(qualityKey) {
    if (!QUALITY_PRESETS[qualityKey]) return;
    this.quality = qualityKey;
    this.preset = QUALITY_PRESETS[qualityKey];
    this.cloudMaterial.uniforms.uMaxSteps.value = this.preset.maxSteps;
    this.cloudMaterial.uniforms.uLightSteps.value = this.preset.lightSteps;
    this.cloudMaterial.uniforms.uQualityLevel.value = this.preset.qualityLevel;
    this.resize(window.innerWidth, window.innerHeight);
  }

  resize(cssWidth, cssHeight) {
    const dpr = Math.min(window.devicePixelRatio || 1, this.preset.dprCap);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(cssWidth, cssHeight, false);

    const w = Math.max(2, Math.floor(cssWidth * dpr));
    const h = Math.max(2, Math.floor(cssHeight * dpr));
    this.width = w;
    this.height = h;

    this.volWidth = Math.max(2, Math.floor(w * this.preset.volScale));
    this.volHeight = Math.max(2, Math.floor(h * this.preset.volScale));

    this.sceneTarget.setSize(w, h);
    this.hdrTarget.setSize(w, h);
    this.cloudTarget.setSize(this.volWidth, this.volHeight);
    this.cloudHistoryTargets[0].setSize(this.volWidth, this.volHeight);
    this.cloudHistoryTargets[1].setSize(this.volWidth, this.volHeight);
    this.historyValid = false;

    const invVolW = 1.0 / this.volWidth;
    const invVolH = 1.0 / this.volHeight;
    this.cloudMaterial.uniforms.uResolution.value.set(this.volWidth, this.volHeight);
    this.taaMaterial.uniforms.uCloudTexelSize.value.set(invVolW, invVolH);
    this.compositeMaterial.uniforms.uCloudTexelSize.value.set(invVolW, invVolH);
    this.finalMaterial.uniforms.uResolution.value.set(w, h);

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
    this.frameCount++;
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
    cu.uFrame.value = this.frameCount;
    cu.uCameraPos.value.copy(camera.position);
    cu.uWorldOffset.value.copy(state.worldOffset);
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
    cu.uWindSpeed.value = state.windMultiplier;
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

    this.fsMesh.material = this.cloudMaterial;
    r.setRenderTarget(this.cloudTarget);
    r.render(this.fsScene, this.fsCamera);

    // 2.5. Camera-Reprojected Temporal Accumulation (TAA) on Volumetric Cloud Buffer
    this._currAbsPos.copy(camera.position).add(state.worldOffset);
    this._camDeltaWorld.copy(this._currAbsPos).sub(this._prevAbsPos);

    // Reset history automatically on frame 1, resize, teleport (>200m jump), or instant biome snap
    const skyLuma = b.skyZenith.r * 0.2126 + b.skyZenith.g * 0.7152 + b.skyZenith.b * 0.0722;
    const abruptBiomeJump = this.historyValid && Math.abs(skyLuma - this._prevSkyLuma) > 0.35;
    const teleported = this.historyValid && this._camDeltaWorld.lengthSq() > 40000;
    const resetHist = !this.historyValid || abruptBiomeJump || teleported;

    const readHistIdx = this.historyIndex;
    const writeHistIdx = 1 - this.historyIndex;
    const readTarget = this.cloudHistoryTargets[readHistIdx];
    const writeTarget = this.cloudHistoryTargets[writeHistIdx];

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
    this.fsMesh.material = this.bloomUpMat;
    let srcTex = this.bloomDownTargets[this.bloomLevels - 1].texture;
    let srcW = this.bloomDownTargets[this.bloomLevels - 1].width;
    let srcH = this.bloomDownTargets[this.bloomLevels - 1].height;
    for (let i = this.bloomLevels - 2; i >= 0; i--) {
      const dst = this.bloomUpTargets[i];
      this.bloomUpMat.uniforms.uInputTex.value = srcTex;
      this.bloomUpMat.uniforms.uPrevTex.value = this.bloomDownTargets[i].texture;
      this.bloomUpMat.uniforms.uTexelSize.value.set(1.0 / srcW, 1.0 / srcH);
      r.setRenderTarget(dst);
      r.render(this.fsScene, this.fsCamera);
      srcTex = dst.texture;
      srcW = dst.width;
      srcH = dst.height;
    }

    // 5. Final True AgX Filmic HDR Output Pass to Screen
    this._sunProj.copy(b.sunDir).multiplyScalar(1000).add(camera.position).project(camera);
    this._camForward.set(0, 0, -1).applyQuaternion(camera.quaternion);
    const sunDot = Math.max(0, this._camForward.dot(b.sunDir));
    const sunVis = Math.pow(sunDot, 2.0) * (1.0 - state.effectiveStorm * 0.45);

    const fu = this.finalMaterial.uniforms;
    fu.uBloomTex.value = this.bloomUpTargets[0].texture;
    fu.uExposure.value = state.exposure;
    fu.uBloomStrength.value = state.bloomStrength;
    fu.uTime.value = state.time;
    fu.uBoostAmount.value = state.boostAmount;
    fu.uLightningFlash.value = state.lightningFlash;
    fu.uFxMult.value = fxMult;
    fu.uSunScreenPos.value.set(this._sunProj.x * 0.5 + 0.5, this._sunProj.y * 0.5 + 0.5);
    fu.uSunOnScreen.value = sunVis;
    fu.uSunColor.value.copy(b.sunColor);

    this.fsMesh.material = this.finalMaterial;
    r.setRenderTarget(null);
    r.render(this.fsScene, this.fsCamera);
  }
}
