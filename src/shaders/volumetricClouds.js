/**
 * Infinite 3D Jovian Volumetric Cloudscape & True Vertical Strata Shader (GLSL3 / WebGL2 MRT — V8)
 *
 * Planetary cloud morphologies and Galilean moon eclipses
 * - 3 Brand-New Real Planetary Cloud Types organically integrated into the 2D Weather Atlas + 3D detail:
 *     F) Lenticular Stacked Wave-Disc Clouds (uLenticularStrength): sleek aerodynamic multi-tier saucer
 *        stacks hovering above ridges/peaks (+110m..+460m) with silky wind-carved cores & silver rims.
 *     G) Mammatus Hanging Storm Pouches (uMammatusStrength): bulbous velvety cellular lobes sagging
 *        beneath supercell anvil bases & storm ceilings, erupting into sculpted glow during superbolts.
 *     H) Kelvin-Helmholtz Breaking Wave Billows & Gravity-Wave Streets (uWaveBillowStrength): curling
 *        ocean-wave shear crests along zonal wind boundaries + parallel undulating stratospheric wave ribs.
 * - Live Galilean Moon Eclipse Shadow Cone (uEclipseAmount, uEclipseDir): sweeping Io/Europa umbra
 *   dimming direct sunlight to ~10%, blazing copper-gold penumbra cloud rims, sharpening overhead stars
 *   & auroras during totality, and dark moon silhouette transiting Jupiter's sun with solar corona!
 *
 * NASA Juno + IMAX Photorealism & 60 FPS Architecture:
 * - Seamless 512^2 RGBA Macro Weather Atlas (`uWeatherTex`, 7.2km x 7.2km tile):
 *     Eliminates periodic cos(x)*cos(z) grids & cuts 3D texture reads by ~65% while generating
 *     distinct non-repeating convective supercell anvils, flat-bottomed cauliflower thunderheads,
 *     curving Juno-style banded canyon walls, wide sunlit basins, and sheared upper cirrus ribbons.
 * - True Vertical Altitude Strata (`uAltitudeY` + continuous `wp.y`, soft planetary extremes — zero hard walls):
 *     1. High Stratosphere / Exosphere (> +620m): Break above the cloud tops into Jupiter's curved
 *        electric-blue/gold Rayleigh limb, pitch-black star vault, gossamer ring arc & hovering moons.
 *     2. Upper Ammonia Citadels (+140m..+620m): Crisp sunlit ivory/gold cloud peaks & 22° ice halos.
 *     3. Ammonium-Hydrosulfide Canyons (-440m..+140m): Monumental terracotta/ochre banded storm cliffs.
 *     4. Abyssal Water-Cloud Supercell (< -440m): Extinguishing sunlight, crushing indigo gloom,
 *        amplified km-wide storm-lantern superbolts, and subtle deep geothermal interior underglow.
 * - 4-Octave Chromatic Multiple Scattering + Cool Sky-Crevice Fill + Warm Planetary Bounce +
 *   Mile-Wide Cloud-on-Cloud Macro Shadows + Volumetric Crepuscular God-Rays on ALL quality levels +
 *   Physical Wavelength-Tinted Aerial Perspective out to 4.6km.
 * - Strict Apple Metal HalfFloat NaN/Inf safety throughout.
 */

import { CLOUD_TIME_SCALE } from '../world/weatherField.js';
import { AIR_END, AIR_START } from '../entities/visibility.js';
import { CLOUD_GRADE_GLSL } from '../rendering/cloudGrade.js';
import { CLOUD_COVER_GLSL } from '../world/cloudCover.js';
import { MAX_BODIES } from '../entities/bodyField.js';
import { BOLT_VOLUME_SPAN } from '../world/boltLightVolume.js';

export const FULLSCREEN_VERT = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Shared with the flight and audio density probe. Units are cycles per metre.
export const CLOUD_SHAPE_FREQUENCY = [0.00078, 0.00085, 0.00078];

const CLOUD_FIELD = /* glsl */ `
precision highp float;
precision highp sampler3D;

uniform sampler3D uShapeTex;
uniform sampler3D uBillowTex;
uniform sampler3D uDetailTex;
uniform sampler3D uCurlTex;
uniform sampler2D uWeatherTex;
uniform sampler2D uCeilingTex;
uniform sampler2D uSceneDepth;

uniform float uTime;
uniform int uMaxSteps;
uniform vec2 uMarchIntervals[84];
uniform int uLightSteps;

uniform vec3 uCameraPos;
uniform vec3 uWorldOffset;
uniform float uAltitudeY;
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

// Approaching Horizon Atmospheric Front Uniforms (smooth gradual biome roll-in)
uniform vec3 uFrontSkyHorizon;
uniform vec3 uFrontCloudTint;
uniform float uFrontStrength;
uniform vec3 uFrontDir;

// Biome Morphology & Multi-Type Cloud Architecture Uniforms
uniform float uDensityScale;
uniform float uStrataScale;
uniform float uVortexStrength;
uniform float uHazeAmount;
uniform float uFogBankDensity;
uniform float uFlowTime;
uniform vec4 uFlow; // shear, lift, local front strength, turbulent energy
uniform vec4 uWakeBody;
uniform vec4 uWakeFlow;
uniform vec4 uCloudProfile; // convection, shear, precipitation, ice
uniform float uRainVeil;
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

// V8 Planetary Cloud Morphology Uniforms (Lenticular, Mammatus, Kelvin-Helmholtz / Gravity Waves)
uniform float uLenticularStrength;
uniform float uMammatusStrength;
uniform float uWaveBillowStrength;

// V8 Live Galilean Moon Eclipse Shadow Cone Uniforms
uniform float uEclipseAmount;
uniform vec3 uEclipseDir;
uniform float uHorizon; // how much of the far sky is painted
uniform sampler2D uSkyAir; // the painting's haze, by bearing and elevation
uniform float uSkyAirDim;
uniform float uSkyHaze;

// Active HDR Lightning Bolts illuminating clouds locally from within
uniform vec4 uLightningPos[4];
uniform vec3 uLightningCol[4];

const float PI = 3.14159265359;
const float WEATHER_INV_SCALE = 0.0001388889; // 1 / 7200m seamless planetary weather tile

float cloudTime() { return uFlowTime * ${CLOUD_TIME_SCALE}; }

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
// Seamless 2D Macro Weather Atlas Lookup (7.2km x 7.2km tile, zonal jet shear!)
//   R: Convective supercell / thunderhead massif
//   G: NASA Juno sinuous zonal cloud-band river & anticyclonic canyon eddy
//   B: Wide sunlit sky-basin / rolling cumulus cloud-sea coverage
//   A: Local convective top height & sheared anvil crown elevation
// ============================================================================
vec2 weatherUV(vec3 p) {
  float swirlExcess = max(0.0, uVortexStrength - 0.85);
  vec2 uv = p.xz * WEATHER_INV_SCALE;
  // Subtle planetary zonal bend + cyclonic amphitheater curvature without grid repeats
  uv.x += sin(uv.y * 6.2831853 + p.y * 0.0006) * (0.018 + swirlExcess * 0.024);
  if (swirlExcess > 0.01) {
    uv.y += cos(uv.x * 6.2831853) * (0.022 * swirlExcess);
  }
  return uv;
}
vec4 sampleWeather(vec3 p) {
  return texture(uWeatherTex, weatherUV(p));
}

// evalMacroCloudMask is bounded by stratCloudFade. At localTop + 72 m
// it is already below the 0.08 density cutoff, even for a solid column.
bool aboveColumn(vec2 uv, float y) {
  return y > 630.0 && y > 577.0 + textureLod(uCeilingTex, uv, 0.0).r * 510.0;
}
${CLOUD_COVER_GLSL}
// ============================================================================
// Live Galilean Moon Eclipse Shadow Cone (ZERO Texture Reads!)
// Projects a sweeping Io/Europa umbra + fiery burnt-copper/rose-gold penumbra
// cone parallel to uSunDir across clouds & sky as uEclipseAmount sweeps 0..1.
// ============================================================================
// The signed sweep changes sides during the central hold. Preserve the
// impact parameter of partial transits instead of flipping the offset there.
vec2 eclipseOffset(vec3 sunRight) {
  float along = 2.0 * smoothstep(-0.056, 0.056, dot(uEclipseDir, sunRight)) - 1.0;
  float across = sqrt(max(0.0, 1.0 - along * along));
  return mat2(0.96, -0.28, 0.28, 0.96) * vec2(along, across) * (1.0 - uEclipseAmount);
}

void evalEclipseShadowCone(vec3 localPos, vec3 coneOrigin, out float umbra, out float penumbra) {
  float eAmt = uEclipseAmount;
  vec3 rel = localPos - coneOrigin;
  vec3 perp = rel - uSunDir * dot(rel, uSunDir);
  float distToAxis = length(perp);

  float umbraRadius = mix(520.0, 1420.0, eAmt);
  float penWidth = 640.0;

  float ingressMask = smoothstep(0.02, 0.28, eAmt);
  float coneUmbra = (1.0 - smoothstep(umbraRadius * 0.68, umbraRadius + penWidth * 0.42, distToAxis)) * ingressMask;

  float penOffset = (distToAxis - (umbraRadius + penWidth * 0.14)) / max(180.0, penWidth * 0.56);
  float conePen = exp(-(penOffset * penOffset)) * ingressMask;

  // Global totality floor for nearby clouds at deep totality while distant outer clouds still glow copper!
  float deepTotality = smoothstep(0.76, 0.99, eAmt) * (1.0 - smoothstep(900.0, 2200.0, length(localPos)));
  umbra = clamp(max(coneUmbra, deepTotality * 0.96), 0.0, 1.0);
  penumbra = clamp(conePen * (1.0 - umbra * 0.45), 0.0, 1.0);
}

// ============================================================================
// Ultra-Fast Macro Cloud Envelope (ZERO 3D Texture Reads -> Blazing Empty-Air Skip!)
// Drives:
//   A) Endless Rolling Cumulus Cloud-Sea Floor + Deep Abyssal Water-Cloud Decks
//   B) Asymmetric Flat-Bottomed Convective Thunderheads with Flared Anvil Crowns
//   C) Curving NASA Juno Banded Canyon Walls (zero parallel cos corridors!)
//   D) High-Altitude Wind-Sheared Diagonal Stratus / Cirrus Ribbons
//   E) Organic Mid-Canyon Navigable Shelves (for airplane cloud-entry immersion!)
//   F) Lenticular Stacked Wave-Disc Clouds hovering above peaks (+110m..+460m)
//   G) Mammatus Hanging Storm Pouches sagging beneath anvil & storm deck ceilings
//   H) Kelvin-Helmholtz Breaking Wave Billows & Parallel Gravity-Wave Streets
//   + True Vertical Altitude Strata soft planetary breakout above +540m..+780m!
// ============================================================================
float evalMacroCloudMask(
  vec3 wp,
  vec3 p,
  vec4 weather,
  float distToCam,
  bool includeFineMorph,
  out float strataFactor,
  out float bandTintCue,
  out float anvilCue,
  out vec4 morphCue,
  out float waveCue,
  out vec3 layers
) {
  layers = vec3(0.0);
  float openFactor = clamp(uCavernOpenness, 0.22, 0.96);
  float swirlExcess = max(0.0, uVortexStrength - 0.85);

  // Soft Planetary Stratosphere Breakout Ceiling (+520m..+790m modulated by local thunderhead top!)
  // Wide feather + 3D shape perturbation eliminates horizontal contour terracing at shallow grazing angles!
  float localTopAlt = 505.0 + weather.a * 195.0 + weather.r * 145.0;
  float stratCloudFade = 1.0 - smoothstep(localTopAlt - 195.0, localTopAlt + 125.0, wp.y);

  // Cosmos Twilight & Polar Aurora upper vault carving (keeps zenith clean for stars & auroras)
  float twilightMode = smoothstep(0.55, 1.32, uStarFieldStrength) * (1.0 - smoothstep(0.25, 0.75, uAuroraStrength));
  float auroraOpenMode = smoothstep(0.65, 1.25, uAuroraStrength);
  float twilightCliffBias = 0.0;
  float upperSpaceCut = stratCloudFade;
  if (twilightMode > 0.01) {
    float rightSlope = max(0.0, (wp.x + 85.0 + sin(wp.z * 0.0014) * 140.0) * 0.52);
    float ceilingY = 34.0 + rightSlope;
    float cutMask = 1.0 - smoothstep(ceilingY - 42.0, ceilingY + 68.0, wp.y);
    upperSpaceCut *= mix(1.0, cutMask, twilightMode * 0.96);
    float rightWall = smoothstep(-20.0, 420.0, wp.x + sin(wp.z * 0.0014) * 140.0);
    twilightCliffBias = rightWall * cutMask * twilightMode;
  }
  if (auroraOpenMode > 0.01) {
    // Keep the ceiling continuous when a polar sky blends into twilight.
    float polarCut = 1.0 - smoothstep(185.0, 340.0, wp.y);
    upperSpaceCut *= mix(1.0, polarCut, auroraOpenMode * 0.82 * (1.0 - twilightMode));
  }

  // Open air or a drifting front. Below the density cutoff nothing else matters.
  float keep = coverKeep(wp, weather);
  upperSpaceCut *= keep;

  if (upperSpaceCut <= 0.005 || keep <= 0.08) {
    strataFactor = 0.85;
    bandTintCue = weather.g;
    anvilCue = 0.0;
    morphCue = vec4(0.0);
    waveCue = 0.0;
    return 0.0;
  }

  // Altitude-varying vertical deck topography (modulated by weather.a & weather.g — ZERO flat planes!)
  float topoY = (weather.a - 0.5) * 180.0 + (weather.g - 0.5) * 95.0;
  // Rolling convective cells lift the sea and the middle shelf together.
  float lift = (wp.y - p.y) * (0.75 + 0.52 * weather.r);
  float yLocal = wp.y + topoY - lift;

  // Deep Abyssal Water-Cloud Supercell Deck density intensification below -420m
  float abyssZone = 1.0 - smoothstep(-780.0, -320.0, wp.y);

  // TYPE A: Rolling Cumulus Cloud-Sea Decks (Ammonia main floor around -135m..-370m + deeper abyssal decks!)
  // Repeating soft vertical deck rhythm ONLY below the stratosphere ceiling so diving down feels endless!
  float deckWaveY = (yLocal + 52.0) * (0.0060 * uStrataScale);
  float deckCos = cos(deckWaveY);
  float deckSin = sin(deckWaveY);
  float deckLo = mix(0.42, -0.06, openFactor) - abyssZone * 0.12;
  float deckHi = mix(-0.42, -0.84, openFactor);
  float deckEnvelope = 1.0 - smoothstep(deckHi, deckLo, deckCos);

  // Form overlapping layers at the altitude of the air parcel. The field
  // stays put when the observer climbs above it or dives through it.
  float convection = uCloudProfile.x;
  float shear = uCloudProfile.y;
  float moisture = smoothstep(0.28, 0.72, dot(weather.rb, vec2(0.54, 0.46)));

  // Nimbostratus joins the lower banks in wet weather. Broken altocumulus
  // sits higher in stable air, leaving space for rising convective towers.
  layers.x = (1.0 - smoothstep(105.0, 340.0, abs(yLocal + 180.0)))
           * uCloudProfile.z * (0.32 + 0.68 * moisture);
  float midHeight = wp.y + topoY * 0.60 - lift;
  float midDeck = smoothstep(65.0, 230.0, midHeight) * (1.0 - smoothstep(318.0, 512.0, midHeight));
  layers.y = midDeck * (0.71 + 0.29 * smoothstep(0.22, 0.74, weather.b))
           * (1.0 - 0.56 * convection) * (1.0 - 0.55 * uCloudProfile.w);

  // Wispy fall streaks in the high, cold belt. Wind pulls parallel
  // streamers off the tops, while local ice supply breaks up the rows.
  float iceHeight = wp.y - 545.0 + topoY * 0.46 - lift;
  float iceZone = 1.0 - smoothstep(32.0, 183.0, abs(iceHeight));
  if (iceZone > 0.0) {
    float feather = sin(p.z * 0.015 + p.x * 0.003 + weather.g * 5.5
                      + shear * clamp(iceHeight * 0.013, -1.6, 1.6));
    float iceSupply = smoothstep(0.24, 0.74, weather.a * 0.56 + weather.g * 0.44);
    layers.z = iceZone * iceSupply * (0.55 + 0.47 * uCloudProfile.w + 0.19 * shear)
             * (0.84 + 0.26 * feather);
  }
  float cirrusMode = min(1.0, layers.z + uCloudProfile.w * smoothstep(-40.0, 470.0, wp.y) * 0.52);
  layers.z = cirrusMode;
  if (twilightMode > 0.01) {
    float twilightFloor = 1.0 - smoothstep(-145.0, -45.0, wp.y + (weather.a - 0.5) * 55.0);
    deckEnvelope = max(deckEnvelope, twilightFloor * twilightMode);
  }

  // Wide sunlit basins & plunging planetary chasms carved non-periodically by weather.b!
  float basinWindow = smoothstep(mix(0.18, 0.44, openFactor), mix(0.56, 0.80, openFactor), weather.b);
  // Rolling banks below the flight corridor coalesce into a lower deck,
  // with clear shafts left in the quieter regions of the weather map.
  float lowerBank = smoothstep(150.0, 375.0, -yLocal)
                  * (0.72 + 0.28 * smoothstep(0.15, 0.60, weather.b));
  float seaCover = max(max(basinWindow, lowerBank * 0.93), twilightMode * 0.65);
  float cumulusSeaMask = deckEnvelope * mix(0.24, 1.04, seaCover) * (1.0 - cirrusMode * 0.67);

  // TYPE B: Asymmetric Convective Cumulonimbus Thunderheads & Flared Anvil Crowns!
  // Real Nubis vertical convective profile: flat dark condensation base -> steep rocky cauliflower tower -> flared anvil cap!
  float baseAlt = -215.0 + (weather.a - 0.5) * 140.0 - abyssZone * 280.0;
  float towerH = 300.0 + weather.r * 340.0 + weather.a * 110.0 + 2.4 * lift + 29.0 * uFlow.y
               + convection * (108.0 + 170.0 * weather.r);
  float hFrac = clamp((wp.y - baseAlt) / max(180.0, towerH), -0.1, 1.15);
  // Sharp flat condensation base, solid waist, tapered crown, plus flared wind-sheared anvil at hFrac 0.76..0.98!
  float flatBase = smoothstep(-0.02, 0.14, hFrac);
  float crownTaper = 1.0 - smoothstep(0.68, 1.04, hFrac);
  float anvilBand = smoothstep(0.66, 0.84, hFrac) * (1.0 - smoothstep(0.90, 1.06, hFrac));
  float towerCell = smoothstep(mix(0.46, 0.62, openFactor), 0.88, weather.r + 0.10 * convection);
  float anvilCell = smoothstep(mix(0.34, 0.50, openFactor), 0.80,
      weather.r + weather.a * 0.18 + anvilBand * uFlow.x * (weather.g - 0.28) * 0.26);
  float castleTowerMask = max(towerCell * flatBase * crownTaper, anvilCell * anvilBand * (0.57 + 0.44 * convection + 0.16 * shear))
                        * clamp(uCastleTowerStrength * 0.92, 0.0, 1.32)
                        * (1.0 - cirrusMode * 0.85);
  anvilCue = clamp(anvilBand * anvilCell, 0.0, 1.0);

  // TYPE C: Sweeping Curving NASA Juno Banded Canyon Walls & Anticyclonic Cliffs!
  float canyonCliffMask = 0.0;
  float cliffStriation = 0.5;
  if (uCanyonWallStrength > 0.04 && cirrusMode < 0.92) {
    // Organic curving ridge walls derived from weather.g & weather.r (ZERO straight cos(x) corridors!)
    float ridgeField = weather.g * 0.62 + weather.r * 0.38;
    float wallRaw = max(smoothstep(mix(0.50, 0.64, openFactor), 0.86, ridgeField), twilightCliffBias * 1.15);
    if (wallRaw > 0.01) {
      float foldedY = wp.y - lift + (weather.b - 0.5) * (22.0 + 23.0 * swirlExcess);
      float striaWave = 0.5 + 0.5 * sin(foldedY * (0.028 + swirlExcess * 0.012) + weather.g * 9.5 + weather.a * 4.8);
      cliffStriation = smoothstep(0.18, 0.82, striaWave);
      canyonCliffMask = wallRaw * (0.80 + 0.16 * cliffStriation)
                      * clamp(uCanyonWallStrength * 0.90, 0.0, 1.35)
                      * (1.0 - cirrusMode * 0.80);
    }
  }

  // TYPE D: Long Wind-Sheared Diagonal Stratus Ribbons & Upper Cirrus Slashes
  float shearRibbonMask = 0.0;
  float ribbonAmt = clamp(uRibbonShearStrength * 0.58 + uCirrusStreaks * 0.44, 0.0, 1.35);
  if (ribbonAmt > 0.16) {
    float streamer = sin(p.z * 0.009 + p.x * 0.0026 + weather.g * 6.0 + deckWaveY * 4.8);
    float ribBand = smoothstep(0.24, 0.88, cos(deckWaveY - 1.32 + (weather.a - 0.5) * 1.6));
    ribBand *= 1.0 + streamer * (0.09 + 0.19 * cirrusMode) * uFlow.x;
    float ribHoriz = smoothstep(0.36, 0.82, weather.g * 0.55 + weather.a * 0.45);
    shearRibbonMask = ribBand * ribHoriz * clamp(ribbonAmt * 0.78, 0.0, 0.92);
  }

  // TYPE E: Organic Navigable Mid-Canyon Cloud Shelves (matches CPU weather probe for airplane cloud-entry!)
  float shelfVert = smoothstep(0.26, 0.86, 0.5 + 0.5 * cos((wp.y - lift + (weather.a - 0.5) * 160.0) * 0.0125));
  float shelfCell = smoothstep(0.54, 0.88, weather.r * 0.58 + weather.b * 0.42);
  float midCanyonBank = shelfCell * shelfVert * (1.0 - cirrusMode * 0.66) * (1.0 - abyssZone * 0.25);

  // TYPE F: Lifted lenticular caps with rounded, shadowed undersides.
  float lenticularMask = 0.0;
  float lenticularCue = 0.0;
  if (includeFineMorph && uLenticularStrength > 0.04 && distToCam < 1850.0 && wp.y > 0.0 && wp.y < 640.0) {
    float lentDistFade = 1.0 - smoothstep(1100.0, 1850.0, distToCam);
    float ridgePresence = smoothstep(0.36, 0.72, weather.r * 0.56 + weather.a * 0.44);
    if (ridgePresence > 0.01 && lentDistFade > 0.005) {
      vec2 lPos = p.xz * 0.00056 + vec2((weather.g - 0.5) * 0.32, (weather.b - 0.5) * 0.28);
      vec2 cellId = floor(lPos);
      vec2 cellLocal = fract(lPos) - 0.5;
      float cellRnd = hash21(cellId + vec2(11.7, 37.3));
      float cellRnd2 = hash21(cellId + vec2(53.1, 19.4));
      float siteActive = smoothstep(0.28, 0.48, cellRnd) * ridgePresence * lentDistFade;
      if (siteActive > 0.01) {
        // Guaranteed inside cell bounds (max offset 0.08 + max radius 0.36 = 0.44 < 0.50 -> ZERO seam clipping!)
        vec2 cOff = (vec2(cellRnd, cellRnd2) - 0.5) * 0.16;
        vec2 dl = cellLocal - cOff;
        float ang = (cellRnd2 - 0.5) * 0.72 + (weather.g - 0.5) * 0.42;
        float ca = cos(ang);
        float sa = sin(ang);
        vec2 dr = vec2(dl.x * ca - dl.y * sa, dl.x * sa + dl.y * ca);
        vec2 lensCoord = vec2(dr.x * 2.75, dr.y * 3.85);
        float r2 = dot(lensCoord, lensCoord);
        if (r2 < 1.04) {
          float r = sqrt(max(0.0, r2));
          // The windward shoulder thickens with lift.
          float disc1Y = 172.0 + cellRnd2 * 126.0 + (weather.a - 0.5) * 62.0 + dr.x * 48.0 * uFlow.x;
          float halfH1 = 88.0 + cellRnd * 29.0;
          float lens1 = max(0.0, 1.0 - r * r);
          float saucer1 = 0.0;
          if (lens1 > 0.0) {
            float dome1 = lens1 * 22.0;
            float vHalf1 = max(36.0, halfH1 * sqrt(max(1e-5, lens1)));
            float d1 = abs(wp.y - (disc1Y + dome1)) / vHalf1;
            saucer1 = (1.0 - smoothstep(0.16, 1.0, d1)) * (1.0 - smoothstep(0.55, 1.0, r));
          }
          // Upper cap
          float rad2 = r / 0.68;
          float lens2 = max(0.0, 1.0 - rad2 * rad2);
          float saucer2 = 0.0;
          if (lens2 > 0.0) {
            float disc2Y = disc1Y + 151.0 + cellRnd * 26.0;
            float halfH2 = 73.0 + cellRnd2 * 19.0;
            float dome2 = lens2 * 18.0;
            float vHalf2 = max(34.0, halfH2 * sqrt(max(1e-5, lens2)));
            float d2 = abs(wp.y - (disc2Y + dome2)) / vHalf2;
            saucer2 = (1.0 - smoothstep(0.16, 1.0, d2)) * (1.0 - smoothstep(0.55, 1.0, rad2));
          }
          float discMask = max(saucer1, saucer2 * 0.92);
          lenticularMask = discMask * siteActive * clamp(uLenticularStrength * 1.05, 0.0, 1.38);
          lenticularCue = clamp(lenticularMask * 1.45, 0.0, 1.0);
        }
      }
    }
  }

  // TYPE G: Mammatus Hanging Storm Pouches (sagging beneath supercell anvils & dark storm ceilings!)
  float mammatusSagMask = 0.0;
  float mammatusCue = 0.0;
  if (includeFineMorph && uMammatusStrength > 0.04 && cirrusMode < 0.84) {
    float anvilUnder = smoothstep(0.45, 0.64, hFrac) * (1.0 - smoothstep(0.68, 0.82, hFrac)) * anvilCell;
    float deckUnder = smoothstep(0.08, 0.78, deckSin)
                    * smoothstep(0.05, 0.56, deckEnvelope)
                    * (1.0 - smoothstep(0.70, 0.96, deckEnvelope))
                    * smoothstep(0.30, 0.74, weather.r * 0.64 + weather.g * 0.36);
    float mamZone = clamp(max(anvilUnder * 1.18, deckUnder * 0.98), 0.0, 1.0)
                  * clamp(uMammatusStrength * (0.76 + 0.42 * uStormIntensity), 0.0, 1.38)
                  * (1.0 - cirrusMode * 0.80);
    mammatusSagMask = mamZone * 0.76;
    mammatusCue = clamp(mamZone * 1.35, 0.0, 1.0);
  }

  // TYPE H: Kelvin-Helmholtz Breaking Wave Billows & Parallel Stratospheric Gravity-Wave Streets!
  float waveBillowMask = 0.0;
  waveCue = 0.0;
  if (includeFineMorph && uWaveBillowStrength > 0.04 && distToCam < 1900.0) {
    float waveDistFade = 1.0 - smoothstep(1150.0, 1900.0, distToCam);
    // 1) Breaking Kelvin-Helmholtz ocean-wave shear crests along zonal belt boundaries (weather.g ~ 0.5)
    float beltEdge = 1.0 - abs(weather.g * 2.0 - 1.0);
    float khBand = smoothstep(0.34, 0.88, beltEdge)
                 * smoothstep(-155.0, 45.0, wp.y)
                 * (1.0 - smoothstep(285.0, 440.0, wp.y));
    if (khBand > 0.01) {
      float shearY = 82.0 + (weather.a - 0.5) * 140.0 + sin(p.z * 0.0011) * 52.0;
      float dy = (wp.y - shearY) / (80.0 + 34.0 * weather.r);
      if (abs(dy) < 1.65) {
        float along = p.x * 0.0125 + p.z * 0.0038 + weather.g * 4.5 - cloudTime() * 0.115;
        // Asymmetric Gerstner shear lean: upper crests lean forward & curl over like breaking surf!
        float leanPhase = along - clamp(dy, -1.0, 1.2) * (1.08 + 0.62 * uFlow.x);
        float breakWave = sin(leanPhase + sin(leanPhase) * 0.58);
        float crestD = dy - (0.30 + 0.52 * breakWave);
        float crestLip = exp(-(crestD * crestD) * 2.8);
        float curlSpiral = smoothstep(0.20, 0.88, sin(leanPhase - 0.82 + dy * 1.88))
                         * smoothstep(-0.34, 0.70, dy)
                         * (1.0 - smoothstep(0.74, 1.24, dy));
        float khWave = clamp(crestLip * 0.86 + curlSpiral * 0.62, 0.0, 1.0) * khBand;
        waveBillowMask = max(waveBillowMask, khWave * 0.92);
        waveCue = max(waveCue, khWave);
      }
    }

    // 2) Gravity-wave streets with deeper, rising crests.
    float gwAlt = smoothstep(35.0, 125.0, wp.y) * (1.0 - smoothstep(300.0, 430.0, wp.y));
    float gwZone = smoothstep(0.30, 0.78, weather.b * 0.55 + weather.g * 0.45) * gwAlt;
    if (gwZone > 0.01) {
      float gwCoord = (p.x * 0.62 - p.z * 0.78) * 0.0185
                    + weather.g * 5.8 - cloudTime() * 0.075
                    + sin((p.x * 0.78 + p.z * 0.62) * 0.0016) * 2.4;
      float gwRib = smoothstep(0.18, 0.88, 0.5 + 0.5 * sin(gwCoord));
      float gwCenterY = 185.0 + (weather.a - 0.5) * 110.0 + sin(gwCoord) * 24.0;
      float gwD = (wp.y - gwCenterY) / (64.0 + 38.0 * gwRib);
      float gwThick = exp(-(gwD * gwD));
      float gwMask = gwRib * gwThick * gwZone * 0.82;
      waveBillowMask = max(waveBillowMask, gwMask);
      waveCue = max(waveCue, gwMask * 0.85);
    }

    float wScale = clamp(uWaveBillowStrength, 0.0, 1.45) * waveDistFade;
    waveBillowMask *= wScale * (0.76 + 0.48 * shear);
    waveCue = clamp(waveCue * wScale * 1.25, 0.0, 1.0);
  }

  float macroMask = clamp(
    cumulusSeaMask
    + layers.x * 0.94 + layers.y * 0.92 + layers.z * iceZone * 0.89
    + canyonCliffMask * 0.92
    + castleTowerMask * 0.96
    + shearRibbonMask * 0.82
    + midCanyonBank * 0.84
    + lenticularMask * 0.96
    + mammatusSagMask * 0.72
    + waveBillowMask * 0.88,
    0.0,
    1.0
  ) * upperSpaceCut;

  strataFactor = clamp(
    0.44 + 0.36 * (-deckSin)
    + clamp(hFrac, 0.0, 1.0) * castleTowerMask * 0.38
    + canyonCliffMask * 0.14
    + anvilCue * 0.22
    + lenticularCue * 0.34
    - mammatusCue * 0.26,
    0.0,
    1.0
  );
  float zonalBand = 0.5 + 0.5 * sin(wp.y * (0.016 + swirlExcess * 0.008) + weather.g * 6.8 + weather.a * 3.4);
  bandTintCue = clamp(mix(zonalBand, cliffStriation, clamp(canyonCliffMask * 0.88, 0.0, 0.85)), 0.0, 1.0);
  morphCue = vec4(
    clamp(canyonCliffMask * 1.15, 0.0, 1.0),
    clamp((castleTowerMask + cumulusSeaMask * 0.72 + layers.y * 0.72)
        * (1.0 - shearRibbonMask * 0.55 - anvilCue * 0.32 - lenticularCue * 0.75), 0.0, 1.0),
    lenticularCue,
    mammatusCue
  );
  return macroMask;
}

// ============================================================================
// Shared cloud motion, shape and density for view and shadow rays
// ============================================================================
// Advect density and its shadow through the same counterflowing belts.
// The oscillating displacement is bounded even after a long flight.
vec3 advectCloud(vec3 wp, out float trail) {
  trail = 0.0;
  // Bend the existing density field around the animal and curl it back
  // downstream. Shadow rays see the same distortion as the camera.
  if (uWakeFlow.w > 0.004) {
    vec3 d = wp - uWakeBody.xyz;
    float r = uWakeBody.w;
    if (dot(d,d) < 16.0 * r * r) {
      float axial = dot(d, uWakeFlow.xyz);
      vec3 radial = d - axial * uWakeFlow.xyz;
      float envelope = max(0.0, 1.0 - (dot(radial,radial) * 0.29 +
        pow(abs(axial - r * 0.8), 2.0) * 0.13) / (r * r));
      float swirl = clamp(axial / r, 0.0, 1.7);
      // Reuse the deformation's cross section for the excited wake. This
      // unused result is eliminated in the shadow and bolt vertex passes.
      if (axial > 0.12 * r && envelope > 0.0) {
        float age = axial / r;
        vec3 side = radial / r;
        vec3 eddy = textureLod(uCurlTex, d * (0.075 / r) - uWakeFlow.xyz * (uFlowTime * 0.024), 0.0).xyz - 0.5;
        vec3 lateral = cross(uWakeFlow.xyz, vec3(0.2, 1.0, 0.1));
        vec3 w = side + eddy * (0.46 + 0.22 * age);
        vec3 arms = lateral * (0.28 + 0.16 * age) + cross(lateral, uWakeFlow.xyz) * 0.14 * sin(age * 3.2);
        float width = 0.15 + 0.075 * age;
        float distance2 = min(dot(w - arms, w - arms), dot(w + arms, w + arms));
        trail = exp(-distance2 / (width * width) - 0.78 * age) * smoothstep(0.12, 0.78, age)
              * smoothstep(0.0, 0.42, envelope) * (0.38 + 2.2 * abs(eddy.x));
      }
      wp -= (radial * 0.32 + cross(uWakeFlow.xyz, radial) * swirl * 0.35 +
        uWakeFlow.xyz * 0.24 * r) * envelope * envelope * uWakeFlow.w;
    }
  }
  float phase = cloudTime();
  float shear = sin(wp.y * 0.0053 + wp.z * 0.00082 + 0.14 * sin(phase * 0.16));
  float roll = sin(wp.x * 0.0034 + wp.z * 0.0021 - phase * 0.43
                 + 0.82 * sin(wp.y * 0.009 - wp.z * 0.0031 + phase * 0.58));
  float shearAmp = uFlow.x * uTurbulenceMult;
  return wp + vec3(-phase * 1.8 + shear * (22.0 + roll * 12.0) * shearAmp,
                   -roll * uFlow.y * uTurbulenceMult * 12.0,
                   -phase * 0.44 - roll * 11.0 * shearAmp);
}

// View and light rays must meet the same billows. Scaling world coordinates
// by local weather or camera distance folds the field more with every km
// flown. Keep a fixed lattice and bound the wind displacement in metres.
const vec3 SHAPE_FREQUENCY = vec3(${CLOUD_SHAPE_FREQUENCY.join(', ')});
vec3 cloudShapePosition(vec3 p, vec4 weather, float anvil, float cirrus) {
  vec3 q = p + (weather.gab - 0.5) * vec3(1.0, 0.38, 1.0)
             * (48.0 + 25.0 * uVortexStrength);
  q.x -= smoothstep(40.0, 345.0, p.y) * (anvil * 38.0 + cirrus * 72.0) * uFlow.x;
  return q;
}

float cloudBody(vec4 shape, vec3 layers, float anvil, vec4 morph) {
  // R contains round Perlin-Worley cells. G is ridged noise, whose
  // maxima form thin membranes. Use it for texture on the cell surface.
  float cell = mix(shape.r, shape.g, clamp(0.32 - 0.12 * uBillowSharpness, 0.12, 0.30));
  // The same cell joins a broad rain deck below or separates into a
  // group of smaller domes in the middle of the atmosphere.
  cell = mix(cell, 0.48 + shape.a * 0.26, 0.66 * layers.x);
  cell = mix(cell, smoothstep(0.26, 0.78, shape.r), layers.y * 0.55);
  float body = mix(cell, shape.b, 0.64 * layers.z + 0.18 * anvil);
  float lens = 0.55 + 0.26 * shape.r + 0.19 * shape.a;
  body = mix(body, lens, morph.z * 0.67);
  if (morph.w > 0.0) {
    float lobe = smoothstep(0.24, 0.78, shape.r);
    float pocket = smoothstep(0.29, 0.76, shape.a * 0.58 + shape.g * 0.42);
    body = mix(body, clamp(lobe + (pocket - 0.5) * 0.32, 0.0, 1.0), morph.w * 0.62);
  }
  return body;
}

float bodyDensity(float body, float mask, float cirrus, float lens) {
  float openFactor = clamp(uCavernOpenness, 0.22, 0.96);
  float coverage = mix(0.86, 0.66, openFactor) + uStormIntensity * 0.10
                 - cirrus * 0.10 + lens * 0.14;
  float fill = min(mask * coverage, 0.96);
  return (body + fill - 1.0) / max(0.24, fill);
}

// Three nested world-aligned 48³ grids. Each Z slice is a 48² tile,
// packed eight across. The outer grid covers the full 4.6 km march.
const vec3 CELL_METRES = vec3(18.0, 62.0, 220.0);
vec3 gridOrigin(float pitch) {
  return floor((uCameraPos + uWorldOffset) / pitch) - 23.5;
}
`;

export const SHADOW_ATLAS_SIZE = [384, 864];
export const CLOUD_SHADOW_FRAG = /* glsl */ `
${CLOUD_FIELD}
layout(location = 0) out vec4 fragColor;
// ============================================================================
// Ultra-Lean 2-Tap Macro Density (1 2D Weather + 1 3D Shape) for Sun Shadows
// ============================================================================
float sampleCloudMacroFast(vec3 wp) {
  if (wp.y > 917.0) return 0.0;
  float trail;
  vec3 p = advectCloud(wp, trail);

  vec2 uv = weatherUV(p);
  if (aboveColumn(uv, wp.y)) return 0.0;
  vec4 weather = texture(uWeatherTex, uv);
  float ds, db, da, dw;
  vec4 dm;
  // Nearby wave caps and hanging lobes also block the sun. Evaluate
  // their profile here in the shared atlas, once per grid point.
  float dist = length(wp - (uCameraPos + uWorldOffset));
  vec3 layers;
  float macroMask = evalMacroCloudMask(wp, p, weather, dist, dist < 1900.0, ds, db, da, dm, dw, layers);
  if (macroMask <= 0.08) return 0.0;

  vec3 q = cloudShapePosition(p, weather, da, layers.z);
  vec4 shape = texture(uShapeTex, q * SHAPE_FREQUENCY);
  float d = bodyDensity(cloudBody(shape, layers, da, dm), macroMask, layers.z, dm.z);
  // Approximate the mean erosion of the view pass without detail lookups.
  return max(0.0, d - 0.12) * 1.42 * uDensityScale;
}

// ============================================================================
// Blazing-Fast 2D Macro Weather Shadow Projection (Mile-Wide Cloud Shadows & God-Rays!)
// Checks at +520m & +1,280m along uSunDir using ONLY coarse storm massifs/cliffs/cloud sea!
// ============================================================================
float sampleMacroWeatherShadow(vec3 wp, vec3 sunDir) {
  vec3 windBase = -cloudTime() * vec3(1.8, 0.0, 0.44);

  vec3 p1 = wp + sunDir * 520.0;
  if (p1.y > 970.0 && sunDir.y >= 0.0) return 0.0;
  vec4 w1 = sampleWeather(p1 + windBase);
  float ds, db, da, dw;
  vec4 dm;
  vec3 layers;
  float m1 = evalMacroCloudMask(p1, p1 + windBase, w1, 2000.0, false, ds, db, da, dm, dw, layers);

  vec3 p2 = wp + sunDir * 1280.0;
  if (p2.y > 970.0) return m1 * 0.72;
  vec4 w2 = sampleWeather(p2 + windBase);
  float m2 = evalMacroCloudMask(p2, p2 + windBase, w2, 2000.0, false, ds, db, da, dm, dw, layers);

  return clamp(m1 * 0.72 + m2 * 0.56, 0.0, 1.35);
}

float marchSunOpticalDepth(vec3 wp, vec3 sunDir, out float dSunMid) {
  float tau = 0.0;
  float dist = 16.0;
  float stepLen = 22.0;
  dSunMid = 0.0;
  for (int i = 0; i < 5; i++) {
    if (i >= uLightSteps) break;
    float d = sampleCloudMacroFast(wp + sunDir * dist);
    if (i == 0) dSunMid = d;
    tau += d * stepLen;
    if (tau > 86.0) break;
    dist += stepLen;
    stepLen *= 1.88;
  }

  return tau;
}

// Long shadow rays are shared by all camera rays crossing this volume.
// Rebuild in the current wind, sun and biome each frame, with no time lag.
void main() {
  ivec2 pixel = ivec2(gl_FragCoord.xy);
  ivec2 tile = pixel / 48;
  int level = tile.y / 6;
  int z = (tile.y % 6) * 8 + tile.x;
  float pitch = CELL_METRES[level];
  vec3 wp = (gridOrigin(pitch) + vec3(pixel % 48, z)) * pitch;

  // Only the receiving point must be in view. The light ray can still
  // trace off-screen banks. Two cells cover the full trilinear footprint
  // (at most sqrt(3) cells), even at a frustum corner or during a roll.
  vec3 view = (wp - (uCameraPos + uWorldOffset)) * mat3(uInvView);
  vec2 slope = vec2(uInvProjection[0][0], uInvProjection[1][1]);
  float pad = 2.0 * pitch;
  vec2 extent = (pad - view.z) * slope + pad;
  if (view.z > pad || any(greaterThan(abs(view.xy), extent)) ||
      dot(view, view) > 576.0 * pitch * pitch || wp.y > 917.0 + pad) {
    fragColor = vec4(0.0);
    return;
  }

  float midDensity;
  float tau = marchSunOpticalDepth(wp, uSunDir, midDensity);
  // A second path reaches a shaded shoulder through the lobe overhead.
  // Share this short broken ray across the whole cell. The fourth channel
  // carries both unobstructed sky and light redirected by the lobe.
  vec3 shoulder = wp + vec3(0.0, 42.0, 0.0);
  float overhead = sampleCloudMacroFast(shoulder);
  float sky = exp(-5.2 * overhead);
  float farBlock = sampleMacroWeatherShadow(wp, uSunDir);
  if (overhead > 0.004) {
    float blocker = sampleCloudMacroFast(shoulder + uSunDir * 54.0);
    float incoming = exp(-2.75 * blocker - 0.85 * farBlock);
    sky += (1.0 - sky) * incoming * exp(-1.5 * overhead) * 0.92;
  }
  fragColor = vec4(tau, midDensity, farBlock, sky);
}
`;

// The clouds read the atlas for their own shading, solid bodies for theirs (see
// skyLight.js). Both name their own uniforms. `eye` is the camera in cloud space.
export const shadowLookup = (name, atlas, eye) => /* glsl */ `
vec3 ${name}Origin(float pitch) { return floor(${eye} / pitch) - 23.5; }

vec4 ${name}Level(vec3 wp, int level) {
  float pitch = level == 0 ? 18.0 : level == 1 ? 62.0 : 220.0; // CELL_METRES
  vec3 p = clamp(wp / pitch - ${name}Origin(pitch), 0.0, 47.0);
  // Sample inside the texel centers so bilinear filtering never crosses tiles.
  vec2 uv = (p.xy + 0.5) / 48.0 + vec2(0.0, float(level * 6));
  float z = min(floor(p.z), 46.0);
  vec2 a = vec2(mod(z, 8.0), floor(z / 8.0));
  vec2 b = vec2(mod(z + 1.0, 8.0), floor((z + 1.0) / 8.0));
  return mix(textureLod(${atlas}, (uv + a) / vec2(8.0, 18.0), 0.0),
             textureLod(${atlas}, (uv + b) / vec2(8.0, 18.0), 0.0), p.z - z);
}

vec4 ${name}(vec3 wp, float distanceAlongRay) {
  // Blend before reaching the edge, even for an axial ray just before
  // the camera crosses a grid cell. Snapped origins keep the light stable.
  if (distanceAlongRay >= 22.0 * 62.0) return ${name}Level(wp, 2);
  int level = distanceAlongRay < 22.0 * 18.0 ? 0 : 1;
  vec4 shadow = ${name}Level(wp, level);
  float fade = smoothstep(17.0, 22.0, distanceAlongRay / (level == 0 ? 18.0 : 62.0));
  if (fade > 0.0) shadow = mix(shadow, ${name}Level(wp, level + 1), fade);
  return shadow;
}
`;

const SHADOW_LOOKUP = /* glsl */ `
uniform sampler2D uShadowAtlas;
${shadowLookup('cloudShadow', 'uShadowAtlas', '(uCameraPos + uWorldOffset)')}
`;

const CLOUD_DENSITY = /* glsl */ `
float sampleCloudDensity(
  vec3 wp,
  float distToCam,
  bool highDetail,
  out float strataFactor,
  out float bandTintCue,
  out float upperBank,
  out float detailAO,
  out float sunSlope,
  out float wispCue,
  out vec4 morphCue,
  out vec4 outWeather,
  out float trail
) {
  // Billows turn more slowly than airborne mist. Never scale time by
  // distance: the noise would slide across the cloud as the camera moves.
  float t = uFlowTime * (0.018 / 8.0);
  float turbBoost = clamp(uTurbulenceMult, 0.3, 2.2);
  float turbFreq = uTurbulenceFreq * (0.76 + 0.24 * turbBoost);
  float curlStrength = uWispCurl * (0.55 + 0.45 * turbBoost);

  vec3 p = advectCloud(wp, trail);

  // Preserve the ray lattice even when a column is empty. Changing the
  // step length here causes an entire row of distant crests to shimmer.
  upperBank = 0.0;
  detailAO = 1.0;
  sunSlope = 0.0;
  wispCue = 0.5;
  vec2 uv = weatherUV(p);
  if (aboveColumn(uv, wp.y)) {
    strataFactor = 0.85;
    bandTintCue = 0.5;
    morphCue = vec4(0.0);
    outWeather = vec4(0.0);
    return 0.0;
  }
  vec4 weather = texture(uWeatherTex, uv);
  outWeather = weather;

  float anvilCue = 0.0;
  float waveCue = 0.0;
  vec3 layers;
  float macroMask = evalMacroCloudMask(wp, p, weather, distToCam, true, strataFactor, bandTintCue, anvilCue, morphCue, waveCue, layers);

  if (macroMask <= 0.08) return 0.0;

  float lenticularCue = morphCue.z;
  float mammatusCue = morphCue.w;

  float cirrusMode = layers.z;
  float pillowLod = 1.0 - smoothstep(550.0, 1850.0, distToCam);
  vec3 q = cloudShapePosition(p, weather, anvilCue, cirrusMode);
  vec4 shapeSample = texture(uShapeTex, q * SHAPE_FREQUENCY);
  float baseShape = cloudBody(shapeSample, layers, anvilCue, morphCue);

  float d = bodyDensity(baseShape, macroMask, cirrusMode, lenticularCue);

  wispCue = clamp(
    cirrusMode * 0.55
    + anvilCue * 0.62
    + waveCue * 0.46
    + lenticularCue * 0.32
    + (1.0 - smoothstep(0.02, 0.32, d)) * 0.65,
    0.0,
    1.0
  );
  morphCue.y *= pillowLod;

  // One coherent field for the near and distant marches. Fade out the small
  // turrets first, then the larger shoulders. Keep the mean erosion at range.
  float nearWeight = 1.0 - smoothstep(390.0, 880.0, distToCam);
  float mediumWeight = 1.0 - smoothstep(990.0, 1750.0, distToCam);
  float silky = clamp(cirrusMode * 0.70 + lenticularCue * 0.74 + 0.26 * anvilCue + 0.65 * layers.x, 0.0, 1.0);
  // Keep a narrow shell outside the nominal boundary for detached tufts.
  // Ice, rain decks and lenses retain their smoother contours.
  upperBank = smoothstep(125.0, 315.0, wp.y) * (1.0 - silky) * mediumWeight;
  float fringe = (0.155 + 0.025 * upperBank) * mediumWeight * (1.0 - 0.88 * silky);
  if (d <= -fringe) return 0.0;
  float cellStrength = mix(0.74, 1.14, clamp(0.48 * uBillowSharpness + 0.62 * morphCue.y
                           + 0.42 * mammatusCue, 0.0, 1.0)) * (1.0 - 0.64 * silky);
  vec4 detail = vec4(0.0);
  if (mediumWeight > 0.0) {
    vec3 flow = vec3(0.24, 0.06, -0.12) * t;
    vec3 warp = vec3(0.0);
    if (highDetail) {
      vec4 eddy = texture(uCurlTex, p * 0.00145 + flow * 0.34);
      float roll = curlStrength * (1.0 + waveCue * 0.42)
                 * (1.0 - 0.72 * silky) * nearWeight;
      warp = (eddy.rgb - 0.5) * (21.0 * roll);
      wispCue += eddy.a * 0.23 * nearWeight;
    }

    // Rounded lobes about 75 m across with smaller heads growing on them.
    // The texture stores the outward slope alongside each density sample.
    vec3 pos = p + warp;
    vec4 heads = texture(uBillowTex, pos * 0.00335 + flow * 0.58);
    detail = heads * 2.0 - 1.0;
    if (highDetail) {
      vec4 tips = texture(uBillowTex, (pos.zxy + 0.35 * warp.zxy) * 0.0104 + flow.zxy * 1.42);
      vec4 tip = tips.yzxw * 2.0 - 1.0;
      detail.xyz += tip.xyz * nearWeight * 0.97;
      detail.w += tip.w * nearWeight * (0.61 + 0.13 * turbFreq);
      // A gust at the camera can ruffle nearby filaments, never the wall
      // behind them. Fade the displacement, keeping the noise phase fixed.
      if (distToCam < 540.0 && d < 0.55) {
        float edge = (1.0 - smoothstep(190.0, 540.0, distToCam)) * (1.0 - smoothstep(0.22, 0.55, d));
        float gust = (1.0 - smoothstep(18.0, 140.0, distToCam)) * min(uFlow.w, 1.6);
        vec3 loose = pos + warp * (0.21 * gust);
        vec4 tuft = texture(uBillowTex, loose * 0.024 + flow * 2.7) * 2.0 - 1.0;
        detail += tuft * vec4(0.61, 0.61, 0.61, 0.38) * edge;
      }
    }
    // Fill the gap between 75 m heads and 24 m tips on upper banks.
    // These lobes are wider than they are tall so grazing rays keep
    // resolving them after the fine tips have faded.
    float crest = upperBank * (1.0 - 0.7 * nearWeight) * (1.0 - smoothstep(0.22, 0.59, d));
    if (crest > 0.0) {
      vec3 uvw = pos.yzx * vec3(0.0084, 0.0054, 0.0054) + flow.yzx;
      vec4 lobe = texture(uBillowTex, uvw).zxyw * 2.0 - 1.0;
      detail += lobe * vec4(0.91, 1.28, 0.91, 0.56) * crest;
    }
    // Wind-combed ice fibres stay anchored even as shear varies.
    if (cirrusMode > 0.1) {
      vec3 ice = vec3(p.x, p.y, p.z + 0.20 * p.x) * vec3(0.00095, 0.0048, 0.0056);
      float fibre = texture(uDetailTex, ice + flow * 0.38).b;
      detail.w += (fibre - 0.58) * 2.4 * smoothstep(0.1, 0.8, cirrusMode);
    }
    detail *= mediumWeight * cellStrength;
  }

  // Let bright lobes push out of the body while the valleys recede.
  // Roll the outer density down gently so the last wisps transmit light.
  float edgeWeight = 1.0 - smoothstep(0.13, 0.57, d);
  float erosion = (0.16 - 0.39 * detail.w) * (0.28 + 0.72 * edgeWeight)
                * (1.0 - 0.58 * lenticularCue);
  float tuftGrowth = fringe * smoothstep(0.12, 0.72, detail.w);
  d += edgeWeight * tuftGrowth - max(0.012, erosion);
  d *= smoothstep(0.0, 0.14, d);
  d *= 1.0 + edgeWeight * (0.42 + 0.36 * detail.w) * cellStrength;

  sunSlope = clamp(dot(detail.xyz, uSunDir) * 1.68, -0.92, 0.92);
  detailAO = clamp(0.87 + 0.72 * detail.w + 0.59 * detail.y, 0.24, 1.56);
  wispCue = clamp(wispCue + (1.0 - smoothstep(0.02, 0.22, d)) * 0.33, 0.0, 1.0);

  return max(0.0, d) * 1.42 * uDensityScale;
}

float cloudExtinction(float density, float distanceAlongRay) {
  return density * 0.058 * mix(1.0, 0.76, smoothstep(800.0, 2400.0, distanceAlongRay));
}
`;

// Evaluate the same advected cloud field at ribbon endpoints. Stopping at
// the actual channel keeps a clear strike visible against a cloudy sky.
export const LIGHTNING_OCCLUSION_VERT = /* glsl */ `
${CLOUD_FIELD}
${CLOUD_DENSITY}
float boltOpticalDepth(vec3 endpoint) {
  vec3 ray = endpoint - uCameraPos;
  float range = length(ray);
  float stepSize = range / 28.0;
  float tau = 0.0;
  // Fixed fractions keep neighbouring endpoints and shared joints coherent.
  for (int i = 0; i < 28; ++i) {
    float f = (float(i) + 0.5) / 28.0;
    float t = f * range;
    vec3 wp = uCameraPos + uWorldOffset + ray * f;
    float strata, band, upper, ao, slope, wisp;
    vec4 morph, weather;
    float trail;
    float d = sampleCloudDensity(wp, t, t < 880.0, strata, band, upper, ao, slope, wisp, morph, weather, trail);
    tau += cloudExtinction(d, t) * smoothstep(0.6, 5.5, t) * stepSize;
    if (tau >= 9.0) return 9.0;
  }
  return tau;
}
`;

export const VOLUMETRIC_CLOUDS_FRAG = /* glsl */ `
${CLOUD_FIELD}
${CLOUD_DENSITY}
${SHADOW_LOOKUP}
uniform sampler3D uBoltLightTex;
uniform vec3 uWakeLight;
uniform vec4 uProbe;
uniform int uBodyCount;
uniform vec4 uBody[${MAX_BODIES}];      // place from the camera, radius
uniform vec4 uBodyGlow[${MAX_BODIES}];  // light it gives off, how solid its shade is
uniform vec4 uBodyDrift[${MAX_BODIES}]; // where its vapour trails to, how much there is
uniform int uLightningCount;
uniform ivec4 uBoltChannels;
in vec2 vUv;
layout(location = 0) out vec4 fragColor;
layout(location = 1) out vec4 fragMeta;

${CLOUD_GRADE_GLSL}

// Angular backscatter for the fictional droplet decks. The angular centre
// always follows the antisolar direction. A projected probe can cross it,
// but can't drag the rings around the sky. Evaluated once per viewing ray.
vec3 cloudGlory(vec3 rd) {
  vec3 delta = rd + uSunDir;
  float r2 = dot(delta, delta);
  if (r2 > 0.021 || rd.y >= -0.04) return vec3(0.0);
  float radius = sqrt(r2);
  vec3 bands = radius / vec3(0.049, 0.043, 0.038);
  vec3 primary = (bands - 1.0) * 4.1;
  vec3 outer = (bands - 1.78) * 3.7;
  vec3 phase = exp(-primary * primary) + 0.22 * exp(-outer * outer);
  float droplets = (1.0 - smoothstep(0.30, 0.95, uCloudProfile.w))
                 * (1.0 - smoothstep(0.16, 0.78, uStormIntensity));
  return (phase + 0.58 * exp(-r2 * 1280.0)) * droplets * uFxMult
       * smoothstep(0.04, 0.18, -rd.y) * smoothstep(50.0, 375.0, uAltitudeY)
       * (1.0 - smoothstep(0.15, 0.94, uEclipseAmount));
}

// Penumbra of the capsule and the drogue projected along the incoming
// sunlight. Distances are camera-relative to retain precision after wraps.
float probeShadow(vec3 samplePos) {
  vec3 q = samplePos - uProbe.xyz;
  float depth = -dot(q, uSunDir);
  if (depth <= 0.0 || depth > 1150.0) return 0.0;
  vec3 perpendicular = q + depth * uSunDir;
  float penumbra = 0.014 * depth + 0.5;
  float size = uProbe.w;
  float body = 1.0 - smoothstep(0.2 * size, 0.48 * size + penumbra, length(perpendicular));
  float up = sqrt(max(0.001, 1.0 - uSunDir.y * uSunDir.y));
  vec2 canopy = vec2(dot(perpendicular.xz, vec2(uSunDir.z, -uSunDir.x)) / up,
                     perpendicular.y / up - 1.64 * size * up);
  vec2 axes = size * vec2(0.86, 0.3 + 0.45 * abs(uSunDir.y));
  float fabric = 1.0 - smoothstep(0.36, 1.0, length(canopy / (axes + penumbra)));
  return max(body, 0.66 * fabric) * size / (size + penumbra)
       * smoothstep(0.0, size, depth) * (1.0 - smoothstep(450.0, 1150.0, depth));
}

// The animals, as the air around them feels them. Returns the sunlight they
// leave in x and the skylight in y. The sun is wide in a sky full of cloud, so
// their shade is soft from the start and fades out below them.
vec2 bodyShade(vec3 p) {
  vec2 light = vec2(1.0);
  for (int i = 0; i < uBodyCount; i++) {
    vec3 q = p - uBody[i].xyz;
    float size = uBody[i].w, depth = -dot(q, uSunDir), solid = uBodyGlow[i].w;
    light.y *= 1.0 - 0.55 * solid * exp(-dot(q, q) / (size * size * 1.7));
    if (depth < -0.6 * size || depth > 820.0) continue;
    float soft = 0.22 * size + 0.085 * max(depth, 0.0);
    float across = length(q + depth * uSunDir);
    float share = size / (size + 0.7 * soft);
    light.x *= 1.0 - 0.92 * solid * share * share * (1.0 - smoothstep(max(0.0, 0.85 * size - soft), 0.9 * size + soft, across))
      * smoothstep(-0.6 * size, 0.5 * size, depth) * (1.0 - smoothstep(380.0, 820.0, depth));
  }
  return light;
}

vec3 bodyGlow(vec3 p) {
  vec3 glow = vec3(0.0);
  for (int i = 0; i < uBodyCount; i++) {
    vec3 q = (p - uBody[i].xyz) / uBody[i].w;
    float d2 = dot(q, q);
    // Falls off faster than a lamp in clear air: the cloud drinks it up.
    if (d2 < 12.0) glow += uBodyGlow[i].rgb * pow(1.0 - d2 / 12.0, 2.0) * 1.9 / (0.45 + d2);
  }
  return glow;
}

// Vapour that gathers under a body and trails off behind it. It joins the
// density of the clouds, so sun, shade and the living light fall on it too.
float bodyVeil(vec3 p, vec3 wp) {
  float veil = 0.0;
  for (int i = 0; i < uBodyCount; i++) {
    float size = uBody[i].w;
    vec3 q = (p - uBody[i].xyz) / size;
    if (dot(q, q) > 16.0) continue;
    vec3 back = uBodyDrift[i].xyz;
    float along = clamp(dot(q, back), 0.0, 2.8);
    q -= back * along * 0.82;
    q.y = q.y * (q.y > 0.0 ? 1.25 : 0.8) + 0.18; // it hangs rather than rises
    float r = length(q) / (1.0 + 0.14 * along);
    if (r > 1.9) continue;
    float shell = smoothstep(1.9, 1.15, r) * smoothstep(0.45, 1.0, r + 0.5 * along)
                * smoothstep(0.62, -0.60, q.y);
    // Strands as wide as a tenth of the body, drawn out along its wake.
    vec3 at = wp / max(24.0, size);
    at -= back * dot(at, back) * 0.55;
    vec4 broad = texture(uShapeTex, at * 0.31 + back * uFlowTime * 0.006);
    vec4 fine = texture(uDetailTex, at * 0.92 + vec3(0.0, uFlowTime * 0.011, 0.0));
    float wisp = broad.r * 0.66 + fine.r * 0.34;
    veil += uBodyDrift[i].w * shell * smoothstep(0.50, 0.86, wisp + 0.10 * shell) * (1.0 - 0.25 * along) * min(1.0, 45.0 / size);
  }
  return veil;
}

// ============================================================================
// Layered 3D Curl-Textured Valley Mist Banks (1–2 reads, skipped in high stratosphere!)
// ============================================================================
float sampleVolumetricFogBank(vec3 wp, float distToCam, float front, out float fogWispCue) {
  fogWispCue = 0.5;
  float effFog = uFogBankDensity * (0.40 + 0.60 * clamp(uFxMult, 0.0, 1.8));
  float stratCut = 1.0 - smoothstep(260.0, 560.0, wp.y);
  if (effFog <= 0.14 || stratCut <= 0.02 || distToCam > 1100.0) return 0.0;

  float t = uFlowTime * 0.022;
  vec3 fp = wp + vec3(-t * 153.0, t * 4.2, -t * 36.0);
  fp.y -= sin(fp.x * 0.010 + fp.z * 0.006 - t * 15.0) * (9.0 + 19.0 * uFlow.w);

  float valleyWave = 0.5 + 0.5 * sin((wp.y + sin(wp.x * 0.0019 + wp.z * 0.0016) * 95.0 + 90.0) * 0.0102 * uStrataScale);
  float layerMask = smoothstep(0.28, 0.88, valleyWave);
  if (layerMask <= 0.01) return 0.0;

  vec4 fMacro = texture(uShapeTex, fp * vec3(0.00064, 0.00084, 0.00064));
  float bankShape = fMacro.r * 0.64 + fMacro.g * 0.24 + fMacro.b * 0.12;
  float bankDensity = smoothstep(0.40, 0.84, bankShape) * layerMask;
  if (bankDensity <= 0.002) return 0.0;

  // Advect the near wisps through the bank in 3D. They share its lighting,
  // depth cutoff and wind. Only occupied foreground samples need detail.
  fogWispCue = bankShape;
  if (distToCam < 156.0) {
    float close = 1.0 - smoothstep(48.0, 156.0, distToCam);
    vec4 vapour = texture(uDetailTex, fp * 0.006 + t * vec3(-0.41, 0.19, 0.26));
    float tuft = smoothstep(0.25, 0.79, dot(vapour.rga, vec3(0.58, 0.24, 0.18)));
    bankDensity *= mix(1.0, 0.35 + 2.1 * tuft, close);
    fogWispCue = mix(bankShape, tuft, close * 0.56);
  }
  float distEnv = smoothstep(2.0, 18.0, distToCam) * (1.0 - smoothstep(780.0, 1100.0, distToCam));
  return bankDensity * effFog * distEnv * stratCut * mix(0.22, 1.0, front);
}

// ============================================================================
// Volumetric 3D Shimmering Jovian Aurora Curtains (8 smoothly offset steps)
// ============================================================================
vec3 sampleVolumetricAurora(vec3 rd, float jitter, float stratBoost, float eclipseTotality) {
  float effAurora = (uAuroraStrength + uAuroraPulse * 0.85 + stratBoost * 0.38 + eclipseTotality * 0.58) * uFxMult;
  if (effAurora <= 0.015 || rd.y < -0.06) return vec3(0.0);

  vec3 accum = vec3(0.0);
  vec2 worldDrift = (uCameraPos.xz + uWorldOffset.xz) * 0.00011;
  float horizonMask = smoothstep(-0.02, 0.16, rd.y);
  float tAnim = uTime * 0.10;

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
      float lowerEdgeFlare = exp(-(edgeD * edgeD)) * 1.20;

      vec3 col = mix(uAuroraColorA * 1.38, uAuroraColorB * 1.48, smoothstep(0.24, 0.78, frac));
      col += uAuroraColorA * lowerEdgeFlare * 0.48;

      float distFade = exp(-length(proj - worldDrift) * 0.24);
      accum += col * curtain * (0.28 + 1.30 * raySpark) * (vertProfile + lowerEdgeFlare * 0.22) * distFade;
    }
  }

  vec3 rawAurora = accum * (effAurora * horizonMask * (2.20 / float(AURORA_STEPS)) * (1.0 + uAuroraPulse * 0.45));
  return rawAurora / (1.0 + rawAurora * 0.28);
}

// ============================================================================
// Physically Dispersed 22° Ice-Crystal Solar Halo, Parhelia (Sun Dogs) & Arcs
// ============================================================================
vec3 sampleIceHalo(vec3 rd, float sunAtten) {
  float strength = uSunDogHalo * uFxMult * (1.0 - uStormIntensity * 0.55) * sunAtten;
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
  vec3 halo22 = vec3(hR * 1.15, hG * 1.00, hB * 1.10) * ringEnv * 0.74;

  vec3 sunRight = normalize(cross(vec3(0.0, 1.0, 0.0), uSunDir));
  vec3 sunUp = cross(uSunDir, sunRight);
  float azimX = dot(rd, sunRight);
  float elevY = dot(rd, sunUp);

  float eH = elevY / 0.055;
  float horizAlign = exp(-(eH * eH));
  float dogRing = smoothstep(20.6, 22.0, deg) * exp(-max(0.0, deg - 22.2) * 0.42);
  float dogSide = smoothstep(0.24, 0.36, abs(azimX));
  vec3 dogPrism = mix(vec3(1.50, 0.68, 0.28), vec3(1.12, 1.30, 1.60), smoothstep(21.4, 23.6, deg));
  vec3 sunDogs = dogPrism * horizAlign * dogRing * dogSide * 2.45;

  float aT = azimX / 0.16;
  float topMask = smoothstep(0.26, 0.38, elevY) * exp(-(aT * aT));
  vec3 upperArc = vec3(1.22, 1.15, 1.02) * ringEnv * topMask * 0.88;

  float eP = elevY / 0.018;
  float parhelic = exp(-(eP * eP)) * smoothstep(0.78, 0.96, cosGamma) * 0.14;

  // The refraction angle stays fixed, but the crystal layer drifts through
  // the sightline. Break the ring into arcs wherever the ice thins out.
  vec3 sheet = rd * vec3(0.85, 1.45, 0.85) + vec3(-0.008, 0.001, 0.003) * cloudTime();
  vec4 ice = texture(uShapeTex, sheet);
  float cover = smoothstep(0.28, 0.74, mix(ice.b, ice.a, 0.38));
  float mistMod = mix(0.16, 1.02, cover) * (1.0 - 0.32 * min(uRainVeil, 1.0));
  vec3 sunTint = mix(vec3(1.0), normalize(max(uSunColor, vec3(0.01))) * 1.4, 0.45);
  return (halo22 + sunDogs + upperArc + vec3(parhelic)) * sunTint * mistMod * strength;
}

// ============================================================================
// Multi-Size High-Altitude Starry Space Vault + Sweeping Jovian Gossamer Ring!
// ============================================================================
vec3 sampleStarField(vec3 rd, float stratFactor, float horizonDip, float eclipseTotality) {
  float starVis = clamp(max(max(uStarFieldStrength, stratFactor * 1.55), eclipseTotality * 1.38), 0.0, 1.65);
  float aboveLimb = rd.y - horizonDip;
  if (starVis <= 0.04 || aboveLimb < -0.02) return vec3(0.0);

  float elevFade = smoothstep(-0.01, mix(0.26, 0.07, max(stratFactor, eclipseTotality * 0.82)), aboveLimb);
  vec2 dome = rd.xz / (max(0.02, rd.y + 0.42));
  vec3 stars = vec3(0.0);

  // Layer 1: Dense faint pinpoint cosmic dust stars
  vec2 g1 = dome * 245.0;
  float r1 = hash21(floor(g1));
  if (r1 > 0.985) {
    vec2 f1 = fract(g1) - 0.5;
    float d1 = exp(-dot(f1, f1) * 44.0);
    vec3 c1 = mix(vec3(0.80, 0.89, 1.14), vec3(1.14, 0.96, 0.80), fract(r1 * 57.3));
    stars += c1 * d1 * 1.08;
  }

  // Layer 2: Crisp medium bright stars with delicate atmospheric scintillation
  vec2 g2 = dome * 135.0 + vec2(17.3, -9.1);
  float r2 = hash21(floor(g2));
  if (r2 > 0.9905) {
    vec2 f2 = fract(g2) - 0.5;
    float d2 = exp(-dot(f2, f2) * 32.0);
    float tw2 = 0.82 + 0.18 * sin(uTime * 2.4 + r2 * 820.0);
    vec3 c2 = mix(vec3(0.85, 0.95, 1.24), vec3(1.26, 1.04, 0.82), fract(r2 * 91.7));
    stars += c2 * d2 * tw2 * 2.45;
  }

  // Layer 3: Rare sparkling hero stars
  vec2 g3 = dome * 58.0 + vec2(-23.7, 31.4);
  float r3 = hash21(floor(g3));
  if (r3 > 0.9942) {
    vec2 f3 = fract(g3) - 0.5;
    float d3 = exp(-dot(f3, f3) * 26.0) + exp(-dot(f3, f3) * 6.5) * 0.22;
    float tw3 = 0.86 + 0.14 * sin(uTime * 1.8 + r3 * 640.0);
    vec3 c3 = mix(vec3(0.92, 0.98, 1.32), vec3(1.36, 1.15, 0.86), fract(r3 * 43.9));
    stars += c3 * d3 * tw3 * 3.55;
  }

  // Delicate backlit Jovian Gossamer & Main Ring arc sweeping across stratospheric space!
  float ringVis = max(max(0.0, starVis - 1.0), stratFactor * 1.15);
  if (ringVis > 0.02) {
    float ringPlane = rd.y * 0.76 + rd.x * 0.44 - rd.z * 0.22 - 0.30;
    float mainBand = exp(-(ringPlane * ringPlane) * 340.0);
    float gossamerHalo = exp(-(ringPlane * ringPlane) * 42.0) * 0.24;
    float ringFade = smoothstep(0.02, 0.28, aboveLimb);
    float ringForward = 0.65 + 0.75 * pow(max(1e-5, dot(rd, uSunDir)), 4.0);
    stars += vec3(0.46, 0.36, 0.25) * (mainBand + gossamerHalo) * ringFade * ringForward * ringVis * 0.72;
  }

  return stars * elevFade * starVis;
}

// Keep the corona in solar coordinates. Curving the angular noise with radius
// lets fine polar filaments open into broader equatorial plumes.
float coronaNoise(vec2 p) {
  vec2 cell = floor(p);
  vec2 w = fract(p);
  w = w * w * (3.0 - 2.0 * w);
  return mix(mix(hash21(cell), hash21(cell + vec2(1, 0)), w.x),
             mix(hash21(cell + vec2(0, 1)), hash21(cell + vec2(1, 1)), w.x), w.y);
}

vec3 eclipsedSun(vec2 p, vec2 center, float pixel, out float occultation) {
  // Angular distances in units of the solar radius. The moon is slightly
  // larger than the photosphere, so the final crescent closes before midpass.
  const float moonRadius = 1.125;
  float r = length(p);
  float limb = length(p - center) - moonRadius;
  float visible = smoothstep(-pixel, pixel, limb);
  occultation = 1.0 - visible;
  if (r > 6.0) return vec3(0.0);

  // Limb darkening and real overlap of the two discs form the crescent.
  float photosphere = 1.0 - smoothstep(1.0 - pixel, 1.0 + pixel, r);
  float mu = sqrt(max(0.0, 1.0 - r * r));
  vec3 light = vec3(31.0, 22.0, 12.0) * photosphere * (0.40 + 0.60 * mu);
  float height = max(0.0, r - 1.0);
  vec2 radial = mat2(0.966, 0.259, -0.259, 0.966) * p / max(r, 0.001);
  vec2 field = radial * vec2(1.0, 1.0 + 0.35 * height);
  float body = coronaNoise(field * 4.5);
  field += vec2(-radial.y, radial.x) * (body - 0.5) * height * 0.30;
  float strands = coronaNoise(field * 28.0);
  float fine = mix(coronaNoise(field * 112.0), 0.5, smoothstep(0.004, 0.026, pixel));
  float plume = 0.33 + 0.85 * body + 0.62 * strands + 0.32 * fine;
  float falloff = 4.1 - 1.57 * radial.x * radial.x - 1.15 * body;
  light += vec3(0.51, 0.62, 0.78) * exp(-height * falloff) * plume * plume;
  light += vec3(1.85, 1.62, 1.25) * exp(-height * 9.0) * plume;
  // Small knots of ionised gas remain visible above the occulted photosphere.
  float prominence = smoothstep(0.64, 0.94, strands) * smoothstep(0.26, 0.74, fine);
  light += vec3(16.0, 0.50, 0.28) * prominence * exp(-height * 11.0);
  light *= visible;

  // At second and third contact the last exposed point sits on the lunar
  // limb. Its optical glare spills over the silhouette as the lens stops down.
  float separation = length(center);
  float contact = separation - (moonRadius - 1.0);
  float bead = smoothstep(-0.019, 0.0, contact) * (1.0 - smoothstep(0.021, 0.14, contact));
  if (bead > 0.0) {
    vec2 q = p - center + moonRadius * center / separation;
    float d = length(q);
    float ring = exp(-abs(limb) / max(0.018, pixel)) * (0.55 + 0.62 * strands);
    light = light * (1.0 - 0.78 * bead) + vec3(2.6, 2.18, 1.68) * ring * bead;

    // Compact white core, warm scattered light and diffraction from the iris.
    float core = 42.0 * exp(-d * d * 58.0);
    float halo = 10.0 * exp(-d * 6.4) + 0.72 * exp(-d * 2.4);
    vec2 axis = mat2(0.985, 0.174, -0.174, 0.985) * q;
    float width = 0.011 + 0.012 * d + pixel;
    float flare = exp(-abs(axis.y) / width) + 0.72 * exp(-abs(axis.x) / width);
    flare *= 6.0 * exp(-d * 3.3);
    light += bead * (vec3(core) + vec3(1.0, 0.77, 0.47) * halo + vec3(1.0, 0.91, 0.78) * flare);
  }
  return light;
}

// ============================================================================
// Infinite 3D Jovian Atmospheric Backdrop + Curved Stratospheric Planetary Limb
// ============================================================================
vec3 sampleAtmosphericBackdrop(vec3 rd, float jitter, float frontAlign, float stratFactor, float abyssDepth) {
  // Subtle planetary curvature horizon dip when ascending above +600m into High Stratosphere!
  float horizonDip = -stratFactor * 0.145;
  float up = rd.y - horizonDip;

  // V8 Galilean Moon Eclipse atmospheric totality & burnt-copper penumbra horizon glow
  float eAmt = clamp(uEclipseAmount, 0.0, 1.0);
  float eclipseTotality = smoothstep(0.32, 0.96, eAmt);
  float eclipseTwilight = smoothstep(0.06, 0.88, eAmt);

  // Stratosphere transitions zenith cleanly into razor-sharp orbital pitch-black space; Abyss darkens to indigo gloom!
  vec3 effZenith = mix(uSkyZenith, vec3(0.0008, 0.0018, 0.0055), stratFactor * 0.99);
  vec3 effHorizon = mix(uSkyHorizon, mix(uSkyHorizon * 0.24, vec3(0.18, 0.46, 0.94), 0.64), stratFactor * 0.86);
  vec3 effAbyss = mix(uSkyAbyss, vec3(0.015, 0.022, 0.048), abyssDepth * 0.78);

  if (eAmt > 0.005) {
    // Deep eerie indigo-midnight zenith during totality + haunting fiery copper-rose 360° horizon ring!
    effZenith = mix(effZenith, vec3(0.004, 0.009, 0.026), eclipseTotality * 0.88);
    vec3 copperHoriz = mix(vec3(0.96, 0.36, 0.14), vec3(0.58, 0.22, 0.16), eclipseTotality * 0.55);
    effHorizon = mix(effHorizon * mix(1.0, 0.26, eclipseTotality), copperHoriz * 0.52, eclipseTwilight * 0.74);
    effAbyss *= mix(1.0, 0.22, eclipseTotality);
  }

  effZenith *= mix(1.0, 0.14, abyssDepth);
  effHorizon *= mix(1.0, 0.18, abyssDepth);

  float twilightSharp = max(
    smoothstep(0.85, 1.38, uStarFieldStrength) * (1.0 - smoothstep(0.25, 0.75, uAuroraStrength)),
    max(stratFactor * 0.98, eclipseTotality * 0.78)
  );
  float zenithCurveHi = mix(mix(0.48, 0.13, twilightSharp), 0.062, stratFactor);
  vec3 upperGrad = mix(effHorizon, effZenith, smoothstep(-0.025, zenithCurveHi, up));
  vec3 lowerGrad = mix(effHorizon * 0.72, effAbyss, 1.0 - smoothstep(-0.55, 0.04, up));
  vec3 sky = mix(lowerGrad, upperGrad, smoothstep(-0.10, 0.10, up));

  // Subtle 360° fiery burnt-copper / rose-gold penumbra sky band around the horizon during eclipse!
  if (eAmt > 0.01 && abyssDepth < 0.85) {
    float penBand = exp(-((up - 0.02) / 0.14) * ((up - 0.02) / 0.14));
    vec3 penRingCol = mix(vec3(1.18, 0.44, 0.16), vec3(0.92, 0.32, 0.22), eclipseTotality * 0.5);
    sky += penRingCol * penBand * eclipseTwilight * (0.28 + 0.18 * (1.0 - eclipseTotality)) * (1.0 - stratFactor * 0.75) * (1.0 - abyssDepth);
  }

  // NASA Juno Razor-Sharp Curved Rayleigh Atmospheric Limb Glow when climbing into Stratosphere!
  if (stratFactor > 0.02) {
    float limbD = (up - 0.004) / 0.016;
    float limbTight = exp(-(limbD * limbD));
    float limbWide = exp(-abs(up - 0.014) * 20.0) * smoothstep(-0.03, 0.015, up);
    float sunAlign = 0.5 + 0.5 * dot(normalize(vec3(rd.x, 0.0, rd.z)), normalize(vec3(uSunDir.x, 0.0, uSunDir.z)));
    vec3 limbCol = mix(vec3(0.16, 0.52, 1.32), mix(vec3(0.95, 0.80, 0.56), uSunColor * 0.36, 0.42), pow(max(1e-5, sunAlign), 2.5));
    if (eAmt > 0.01) {
      limbCol = mix(limbCol, vec3(1.18, 0.46, 0.18), eclipseTwilight * 0.62);
    }
    sky += limbCol * (limbTight * 1.55 + limbWide * 0.38) * stratFactor * (1.0 - abyssDepth);
  }

  // Approaching atmospheric biome front glows softly along the distant horizon first
  if (uFrontStrength > 0.005) {
    float horizBand = 1.0 - smoothstep(0.04, 0.50, abs(up));
    float frontMix = clamp(uFrontStrength * (0.42 + 0.58 * frontAlign) * horizBand * 0.72 * (1.0 - stratFactor * 0.65), 0.0, 0.74);
    sky = mix(sky, uFrontSkyHorizon * mix(1.0, 0.25, abyssDepth), frontMix);
  }

  // Crisp multi-size starfield & Jovian gossamer ring arc (organically sharpens during eclipse totality!)
  float entering = smoothstep(0.02, 0.18, eAmt);
  float glare = entering * smoothstep(0.80, 0.983, dot(rd, uSunDir));
  sky += sampleStarField(rd, stratFactor, horizonDip, eclipseTotality)
       * (1.0 - abyssDepth * 0.95) * (1.0 - 0.998 * glare);

  // Sweeping high-altitude diagonal sheared cirrus arcs (suppressed in space & deep abyss)
  float clearSpaceMask = (1.0 - max(smoothstep(0.45, 1.15, uAuroraStrength) * 0.72, twilightSharp * 0.96)) * (1.0 - abyssDepth * 0.85);
  if (clearSpaceMask > 0.03 && up > -0.05) {
    vec3 cirrusCoord = vec3(
      (rd.x * 0.84 + rd.z * 0.54) * 1.75 + sin(rd.y * 5.2 + cloudTime() * 0.012) * 0.34 + cloudTime() * 0.0020,
      rd.y * 3.8,
      (-rd.x * 0.54 + rd.z * 0.84) * 2.15 - cloudTime() * 0.0012
    );
    vec4 farSample = texture(uShapeTex, cirrusCoord);
    float fineCirrus = texture(uDetailTex, cirrusCoord * 2.8).b;
    // Break up the high veil into separated wisps above the banks.
    float cirrusWeight = (0.14 + 0.34 * clamp(uCirrusStreaks + uRibbonShearStrength * 0.30, 0.0, 1.5)) * clearSpaceMask;
    float cirrusStreak = smoothstep(0.39, 0.88, farSample.b * 0.42 + fineCirrus * 0.26 + farSample.a * 0.32)
                       * smoothstep(0.02, 0.42, up);
    vec3 cirrusCol = mix(effHorizon * 0.94, uCloudLit * 1.14, 0.68);
    sky = mix(sky, cirrusCol, clamp(cirrusStreak * cirrusWeight * (1.0 - uStormIntensity * 0.36), 0.0, 0.68));
  }

  // Distant painted NASA Juno cloud belts stretching to the horizon
  float beltUpperFade = (1.0 - smoothstep(mix(0.14, -0.01, twilightSharp), mix(0.54, 0.06, twilightSharp), up)) * (1.0 - abyssDepth * 0.72);
  if (beltUpperFade > 0.01) {
    vec4 beltSample = texture(uShapeTex, vec3(rd.x * 2.1 + cloudTime() * 0.002, rd.y * 3.2, rd.z * 2.1));
    float farBeltWave = 0.5 + 0.5 * sin(rd.y * 16.0 + beltSample.a * 4.0 + sin(rd.x * 3.5) * 0.85);
    float farBelt = smoothstep(0.24, 0.78, beltSample.g * 0.62 + farBeltWave * 0.38);
    vec3 beltCol = mix(uCloudShadow * 1.35, mix(uCloudMid * 0.88, uCloudLit * 0.92, farBeltWave), beltSample.g);
    if (uFrontStrength > 0.005) {
      beltCol = mix(beltCol, uFrontCloudTint * 0.88, clamp(uFrontStrength * (0.35 + 0.65 * frontAlign) * 0.70, 0.0, 0.72));
    }
    sky = mix(sky, beltCol, farBelt * 0.38 * beltUpperFade);
  }

  // Deep swirling NASA Juno banded planetary cloud ocean & anticyclonic rust/ivory eddies below!
  if (up < 0.01) {
    float abyssMask = 1.0 - smoothstep(mix(-0.62, -0.14, stratFactor), -0.004, up);
    vec2 floorProj = rd.xz / max(0.16, -up + 0.14);
    // Beyond the end of the march, carry the same weather and billow
    // shapes into the haze. Project the drift and camera motion together.
    vec2 offset = uCameraPos.xz + uWorldOffset.xz - cloudTime() * vec2(1.8, 0.44);
    vec2 deck = floorProj * (2700.0 + 0.55 * uAltitudeY) + offset;
    vec4 floorWeather = texture(uWeatherTex, deck * WEATHER_INV_SCALE);
    vec3 fp = vec3(deck.x, -1550.0, deck.y) * SHAPE_FREQUENCY;
    fp.y += (floorWeather.a - 0.5) * 0.28;
    vec4 billow = texture(uShapeTex, fp);
    float sunSide = texture(uShapeTex, fp + uSunDir * 0.024).r;
    float floorDetail = texture(uDetailTex, fp * 3.6).a;
    float rise = smoothstep(0.26, 0.77, dot(billow.rg, vec2(0.52, 0.20)) + 0.28 * floorWeather.b);
    float slope = clamp(0.47 + (billow.r - sunSide) * 2.2 + (floorDetail - 0.5) * 0.28, 0.0, 1.0);
    vec3 trough = mix(effAbyss, uCloudShadow, 0.68);
    vec3 sunlitFloor = mix(uCloudMid, uCloudLit, 0.32 * floorWeather.g + 0.64 * slope);
    vec3 floorCol = mix(trough, sunlitFloor, (0.08 + 0.40 * rise + 0.52 * rise * slope)
                       * mix(0.32, 1.0, stratFactor));
    floorCol = mix(floorCol, effHorizon * 0.38, 0.18 * (1.0 - abyssDepth));
    if (eAmt > 0.005) {
      // Sweeping dark Galilean moon umbra shadow blotch + burnt-copper penumbra rim across planetary cloud ocean below!
      float eDirLen2 = dot(uEclipseDir, uEclipseDir);
      vec3 eDirFloor = eDirLen2 > 0.0001 ? normalize(uEclipseDir) : uSunDir;
      vec2 floorUmbraCenter = eDirFloor.xz * ((1.0 - eAmt) * 2.2);
      float floorUmbraDist = length(floorProj - floorUmbraCenter);
      float floorUmbraMask = (1.0 - smoothstep(0.45, 1.25, floorUmbraDist)) * eclipseTwilight;
      float floorPenD = (floorUmbraDist - 1.05) / 0.48;
      float floorPenMask = exp(-(floorPenD * floorPenD)) * eclipseTwilight;
      floorCol = floorCol * mix(1.0, 0.14, floorUmbraMask) + vec3(0.46, 0.16, 0.06) * floorPenMask * 0.48;
    }

    // Subtle deep geothermal planetary interior glow when diving into the Water-Cloud Abyss!
    if (abyssDepth > 0.05) {
      float deepHeat = smoothstep(0.20, 0.95, -rd.y) * abyssDepth * (0.45 + 0.55 * floorWeather.r);
      vec3 thermalCol = vec3(0.68, 0.20, 0.06) * (0.38 + 0.62 * floorDetail);
      floorCol = mix(floorCol * 0.22, floorCol * 0.16 + thermalCol * 0.52, deepHeat);
    }

    sky = mix(sky, floorCol, abyssMask * mix(0.88, 0.97, stratFactor));
  }

  // Volumetric 3D Shimmering Jovian Aurora Curtains in upper sky / stratosphere vault (sharpen during totality!)
  if ((uAuroraStrength + uAuroraPulse + stratFactor * 0.38 + eclipseTotality * 0.58) > 0.01 && abyssDepth < 0.85) {
    sky += sampleVolumetricAurora(rd, jitter, stratFactor, eclipseTotality) * (1.0 - abyssDepth);
  }

  // Blazing crisp distant Jovian Sun & layered Mie corona + Live Galilean Moon Eclipse Transit!
  float sunAtten = mix(1.0, 0.05, abyssDepth);
  float sunCos = max(dot(rd, uSunDir), 1e-5);
  float vacClear = 1.0 - stratFactor * 0.92;
  float glow = pow(sunCos, 8.0) * 0.12 * vacClear
             + pow(sunCos, 36.0) * 0.40 * mix(1.0, 0.18, stratFactor)
             + pow(sunCos, 240.0) * 1.85;
  float direct = pow(sunCos, 1800.0) * 8.6;
  float transmission = sunAtten * (1.0 - uStormIntensity * 0.46) * mix(1.0, 0.48, smoothstep(0.55, 1.2, uAuroraStrength));
  float scatter = (1.0 - eclipseTotality) * (1.0 - 0.48 * entering);
  vec3 sunlight = uSunColor * (glow * scatter + direct * (1.0 - entering));
  if (entering > 0.0 && sunCos > 0.96) {
    const float radius = 0.032;
    vec3 sunRight = normalize(cross(vec3(0.0, 1.0, 0.0), uSunDir));
    vec3 sunUp = cross(uSunDir, sunRight);
    vec2 p = vec2(dot(rd, sunRight), dot(rd, sunUp)) / radius;
    float pixel = 1.4 * uInvProjection[1][1] / (radius * float(textureSize(uSceneDepth, 0).y));
    float blocked;
    vec3 disc = eclipsedSun(p, eclipseOffset(sunRight) * 2.58, pixel, blocked);
    sky = mix(sky, vec3(0.0007, 0.0010, 0.0023), entering * blocked);
    sunlight = sunlight * (1.0 - entering * blocked) + entering * disc;
  }
  sky += sunlight * transmission;

  // Physically dispersed 22° Ice-Crystal Solar Halo & Parhelia (dims during solar eclipse totality)
  sky += sampleIceHalo(rd, sunAtten * (1.0 - stratFactor * 0.72) * mix(1.0, 0.10, eclipseTotality));

  // Crisp crescent Galilean Moon (Europa) + volcanic companion (Io) — bigger & crystal clear in Stratosphere!
  float effMoonVis = clamp(max(uMoonVisibility, stratFactor * 1.25), 0.0, 1.25) * (1.0 - abyssDepth * 0.95);
  if (effMoonVis > 0.01 && up > -0.02) {
    vec3 moonDir = normalize(uSunDir + vec3(-0.46, 0.09, -0.06));
    float mCos = dot(rd, moonDir);
    float mRadius = mix(0.99983, 0.99968, stratFactor);
    if (mCos > mRadius) {
      vec3 mRight = normalize(cross(vec3(0.0, 1.0, 0.0), moonDir));
      vec3 mUp = cross(moonDir, mRight);
      vec2 mLocal = vec2(dot(rd - moonDir, mRight), dot(rd - moonDir, mUp)) / sqrt(max(1e-6, 1.0 - mRadius * mRadius));
      float r2 = dot(mLocal, mLocal);
      if (r2 < 1.0) {
        float mz = sqrt(max(0.0, 1.0 - r2));
        vec3 mNorm = normalize(mRight * mLocal.x + mUp * mLocal.y - moonDir * mz);
        float lit = smoothstep(-0.08, 0.42, dot(mNorm, uSunDir));
        // Subtle Europa icy lineae texture across the illuminated crescent
        float moonTex = 0.86 + 0.14 * sin(mLocal.x * 16.0 + mLocal.y * 9.0) * cos(mLocal.y * 14.0 - mLocal.x * 7.0);
        float edgeAA = 1.0 - smoothstep(0.82, 1.0, r2);
        vec3 crescent = vec3(2.95, 2.75, 2.38) * moonTex * (0.03 + 0.97 * lit);
        sky += crescent * edgeAA * effMoonVis;
      }
    }
    sky += vec3(0.84, 0.92, 1.0) * pow(max(1e-5, mCos), 950.0) * 0.14 * effMoonVis;

    vec3 ioDir = normalize(moonDir + vec3(0.048, -0.034, 0.008));
    float ioCos = dot(rd, ioDir);
    float ioDisc = smoothstep(0.999991, 0.999997, ioCos);
    sky += vec3(3.0, 2.48, 1.72) * (ioDisc + pow(max(1e-5, ioCos), 70000.0) * 0.48) * effMoonVis;
  }

  return sky;
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec4 viewRay = uInvProjection * vec4(ndc, 1.0, 1.0);
  viewRay.xyz /= viewRay.w;
  vec3 rd = normalize((uInvView * vec4(viewRay.xyz, 0.0)).xyz);

  float rawDepth = texture(uSceneDepth, vUv).r;
  bool isSkyPixel = rawDepth >= 0.99995;
  float sceneDist = !isSkyPixel ? linearizeDepth(rawDepth) : 4800.0;
  vec3 viewFwd = normalize(viewRay.xyz);
  float raySceneDist = !isSkyPixel ? sceneDist / max(0.05, -viewFwd.z) : 4800.0;

  // Distant bodies thin out into the air. Past one, the ray goes on with the
  // share of light that it lets through, as far as it would in open sky.
  float melt = isSkyPixel ? 1.0 : smoothstep(${AIR_START.toFixed(1)}, ${AIR_END.toFixed(1)}, raySceneDist);
  float maxMarchDist = melt > 0.0 ? 4600.0 : min(4600.0, raySceneDist);
  bool pastBody = isSkyPixel || melt <= 0.0;
  float bodyLight = 0.0;

  // True Vertical Altitude Stratum Factors (smooth continuous curves, zero hard transitions!)
  float stratFactor = smoothstep(340.0, 920.0, uAltitudeY);
  float abyssDepth = 1.0 - smoothstep(-1220.0, -340.0, uAltitudeY);
  float sunAltitudeAtten = mix(1.0, 0.05, abyssDepth);
  float lightningAbyssBoost = 1.0 + abyssDepth * 0.95;

  // A 2x2 footprint visits all four quarters of every interval. Keep
  // these positions fixed across frames. CLOUD_TAA_FRAG reconstructs
  // the four phases together before any temporal filtering.
  ivec2 pixel = ivec2(gl_FragCoord.xy);
  int quarter = ((pixel.x ^ pixel.y) & 1) * 2 + (pixel.y & 1);
  float rayPhase = (float(quarter) + 0.5) * 0.25;

  float cosTheta = dot(rd, uSunDir);
  float exposedDroplets = 0.0;
  float hgSharp = min(hgPhase(cosTheta, 0.85), 1.75);
  float hgMed = min(hgPhase(cosTheta, 0.46), 0.82);
  float hgBack = hgPhase(cosTheta, -0.30);
  float directPhase = mix(hgBack, mix(hgMed, hgSharp, 0.58), 0.82);
  float secondPhase = mix(0.24, hgMed, 0.56);
  float hazePhase = 0.24 + 0.76 * min(hgPhase(cosTheta, 0.62), 1.05);

  float eclipseTotalityMain = smoothstep(0.35, 0.96, clamp(uEclipseAmount, 0.0, 1.0));
  vec3 coneOrigin = vec3(0.0);
  if (uEclipseAmount > 0.005) {
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), uSunDir));
    vec2 offset = eclipseOffset(right);
    coneOrigin = 2100.0 * (right * offset.x + cross(uSunDir, right) * offset.y);
  }
  float effAurora = (uAuroraStrength + uAuroraPulse * 0.85 + stratFactor * 0.34 + eclipseTotalityMain * 0.48) * uFxMult * (1.0 - abyssDepth * 0.88);
  vec3 auroraBounceCol = mix(uAuroraColorA, uAuroraColorB, 0.34) * (0.30 * effAurora);
  float iridZone = smoothstep(0.72, 0.91, cosTheta) * (1.0 - smoothstep(0.986, 0.9995, cosTheta));
  float effIrid = uIridescence * uFxMult * iridZone * sunAltitudeAtten;
  float frontAlign = uFrontStrength > 0.005 ? smoothstep(-0.35, 0.88, dot(rd, uFrontDir)) : 0.0;

  // Physical Wavelength-Tinted Aerial Perspective extinction coefficients (crisp IMAX depth, zero milky veil!)
  float twilightSkyClear = max(
    smoothstep(0.85, 1.38, uStarFieldStrength) * (1.0 - smoothstep(0.25, 0.75, uAuroraStrength)),
    stratFactor * 0.98
  );
  float aerialStrength = (0.00022 + uHazeAmount * 0.00024) * (1.0 - twilightSkyClear * 0.78) * (1.0 + abyssDepth * 0.45);
  vec3 aerialBeta = vec3(0.82, 0.96, 1.26) * aerialStrength;
  vec3 horizonAerialCol = mix(uFogColor * 0.72, uSkyHorizon * 0.66, 0.42) * mix(1.0, 0.16, abyssDepth);
  if (uEclipseAmount > 0.005) {
    vec3 eclipseAir = mix(vec3(0.38, 0.14, 0.08), vec3(0.04, 0.05, 0.11), eclipseTotalityMain * 0.72);
    horizonAerialCol = mix(horizonAerialCol, eclipseAir, smoothstep(0.05, 0.90, uEclipseAmount) * 0.78);
  }

  vec3 accumLight = vec3(0.0);
  float transmittance = 1.0;

  float weightedDistSum = 0.0;
  float weightSum = 0.0;
  float crestCoverage = 0.0;
  float nearCloudDensity = 0.0;
  const float opacityCutoff = 0.018;

  // Fast stratospheric ray skip: if camera is high in space looking upward above cloud tops, skip empty march!
  bool skipSpaceRay = (uAltitudeY > 917.0 && rd.y >= 0.0);

  // All rays share the same interval boundaries, independent of density.
  // A wisp crossing a threshold must not move the rest of the samples.
  // At 79 reference steps the coarsest preset still spans the full 4.6 km.
  float airPhase = 0.036 + 0.28 * min(hgPhase(cosTheta, 0.78), 1.65);

  vec3 globalStormTint = vec3(0.0);
  for (int l = 0; l < uLightningCount; l++) {
    if (uLightningPos[l].w > 0.01) {
      globalStormTint += uLightningCol[l] * min(uLightningPos[l].w, 20.0) * (0.0012 * lightningAbyssBoost);
    }
  }

  for (int i = 0; i < 84; i++) {
    float start = uMarchIntervals[i].x;
    if (!pastBody && start >= raySceneDist) {
      bodyLight = transmittance;
      transmittance *= melt;
      pastBody = true;
    }
    if (skipSpaceRay || i >= uMaxSteps || start >= maxMarchDist
        || transmittance < opacityCutoff * (bodyLight > 0.0 ? melt : 1.0)) break;
    // The painting has taken over completely out here.
    if (start > 3300.0 && uHorizon > 0.999 && rd.y > -0.01) break;
    float stepSize = min(uMarchIntervals[i].y, (pastBody ? maxMarchDist : raySceneDist) - start);
    float t = start + rayPhase * stepSize;
    vec3 localPos = rd * t;
    vec3 worldPos = uCameraPos + uWorldOffset + localPos;

    if (worldPos.y > 917.0) {
      if (rd.y >= 0.0) break;
      continue;
    }

    float strataFactor = 0.5;
    float bandTintCue = 0.5;
    float upperBank;
    float detailAO = 1.0;
    float sunSlope = 0.0;
    float wispCue = 0.5;
    vec4 morphCue = vec4(0.0);
    vec4 weatherSample = vec4(0.5);
    float trail;
    float density = sampleCloudDensity(
      worldPos, t, t < 880.0,
      strataFactor, bandTintCue, upperBank, detailAO, sunSlope, wispCue, morphCue, weatherSample, trail
    );

    if (uBodyCount > 0 && t < 900.0) density += bodyVeil(localPos, worldPos) * (0.16 + 0.22 * uHazeAmount + 0.10 * uFogBankDensity);

    if (t < 32.0 && density > 0.01) {
      nearCloudDensity = max(nearCloudDensity, clamp(density * 1.25 * (1.0 - t / 32.0), 0.0, 1.0));
    }

    float nearFade = smoothstep(0.6, 5.5, t);
    density *= nearFade;
    // Hand over to the painting before the march runs out.
    density *= 1.0 - uHorizon * smoothstep(1500.0, 3300.0, t) * smoothstep(-0.16, -0.01, rd.y);
    if (trail > 0.0) {
      accumLight += uWakeLight * (trail * transmittance * uWakeFlow.w * nearFade
                    * min(stepSize / uWakeBody.w, 0.52) * 0.66);
    }

    float localStratThin = 1.0 - smoothstep(280.0, 520.0, worldPos.y);
    float spaceClear = (1.0 - twilightSkyClear * smoothstep(-0.02, 0.14, rd.y) * 0.99) * localStratThin;
    float ambientHaze = (0.00009 + uHazeAmount * 0.00056) * nearFade * spaceClear * (1.0 + abyssDepth * 0.55);

    float fogBank = 0.0;
    float fogWispCue = 0.5;
    if (density <= 0.003 && spaceClear > 0.10) {
      // Mist and rain shafts belong to the fronts, not to the open air.
      float front = cloudFront(worldPos.xz);
      fogBank = sampleVolumetricFogBank(worldPos, t, front, fogWispCue) * spaceClear;
      // Distant precipitation shafts are part of the volume. Use the same
      // convective weather sample, light transport and solid-surface cutoff.
      if (uRainVeil > 0.08 && t > 84.0 && t < 1480.0) {
        float cell = smoothstep(0.40, 0.74, weatherSample.r * 0.68 + weatherSample.a * 0.32);
        float fall = worldPos.x + worldPos.y * (0.35 + 0.28 * uFlow.x) - uFlowTime * 7.5;
        float curtain = sin(fall * 0.017 + worldPos.z * 0.009 + weatherSample.g * 7.0);
        float veil = smoothstep(-0.36, 0.88, curtain) * cell * uRainVeil * spaceClear;
        veil *= smoothstep(84.0, 220.0, t) * (1.0 - smoothstep(920.0, 1480.0, t));
        fogBank += veil * 0.19 * mix(0.25, 1.0, front);
        fogWispCue = clamp(fogWispCue + veil * 0.26, 0.0, 1.0);
      }
      if (t < 64.0 && fogBank > 0.05) {
        nearCloudDensity = max(nearCloudDensity, fogBank * 0.38 * (1.0 - t / 64.0));
      }
    }

    float inCloudExtBoost = 1.0 + smoothstep(0.18, 0.78, nearCloudDensity) * 0.34 * (1.0 - smoothstep(18.0, 95.0, t));
    float sigmaT = cloudExtinction(density, t) * inCloudExtBoost + fogBank * 0.0062 + ambientHaze * 0.014;

    if (sigmaT > 0.000004) {
      float stepTrans = exp(-sigmaT * stepSize);

      // V8 Live Galilean Moon Eclipse Shadow Cone evaluation (ZERO texture reads, skipped if uEclipseAmount <= 0.005!)
      float eUmbra = 0.0;
      float ePenumbra = 0.0;
      if (uEclipseAmount > 0.005) {
        evalEclipseShadowCone(localPos, coneOrigin, eUmbra, ePenumbra);
      }

      // Localized Glowing Storm-Lantern Illumination from Active HDR Lightning Superbolts
      vec3 lightningLight = vec3(0.0);
      float mamBoltBoost = 1.0 + morphCue.w * 1.48;
      for (int l = 0; l < uLightningCount; l++) {
        float lInt = uLightningPos[l].w;
        if (lInt > 0.01) {
          vec3 toBolt = uLightningPos[l].xyz - localPos;
          float d2 = dot(toBolt, toBolt);
          float normInt = min(lInt, 22.0) * 0.056 * lightningAbyssBoost * mamBoltBoost;
          int channel = uBoltChannels[l];
          if (channel >= 0) {
            // Scatter at the cloud sample, not at the projected bolt. The
            // view march naturally attenuates this through intervening banks.
            if (density > 0.0022) {
              vec3 uvw = 0.5 - toBolt / ${BOLT_VOLUME_SPAN.toFixed(1)};
              float nearby = textureLod(uBoltLightTex, uvw, 0.0)[channel];
              float scatter = 0.38 + 0.98 * smoothstep(0.004, 0.23, density);
              // Soft colour bleeding follows the actual forks in occupied
              // cloud. It falls to zero at the volume border and in clear air.
              float diffuse = nearby * (1.0 - nearby) * smoothstep(0.018, 0.32, density);
              lightningLight += uLightningCol[l] * normInt * (nearby * scatter * 6.0 + diffuse * 2.1);
            }
          } else {
            // Sprites and bolides are still compact light sources.
            float coreFlash = normInt * 2.35 / (1.0 + d2 * 0.000052);
            float lantern = normInt * 0.68 / (1.0 + d2 * 0.0000088);
            lightningLight += uLightningCol[l] * (coreFlash + lantern) * (0.09 + 1.50 * smoothstep(0.015, 0.34, density));
          }
        }
      }

      vec2 bodies = vec2(1.0);
      vec3 glowNear = vec3(0.0);
      if (uBodyCount > 0 && t < 1500.0 && (density > 0.0022 || fogBank > 0.02)) {
        bodies = bodyShade(localPos);
        glowNear = bodyGlow(localPos);
      }

      bool needsShaft = cosTheta > 0.12 && t < 2100.0 && transmittance > 0.14 && sunAltitudeAtten > 0.08;
      vec4 shadow = vec4(0.0);
      if (density > 0.0022 || needsShaft) shadow = cloudShadow(worldPos, t);
      float farMacroShadow = shadow.b;
      vec3 localColor;
      if (density > 0.0022) {
        float dSunMid = shadow.g;
        float dSunMicro = density * (1.0 - sunSlope * 0.72);
        float sunTau = (shadow.r + farMacroShadow * 20.0 + dSunMicro * 10.5) * 0.043;

        // Per-sample altitude sun attenuation + Galilean Moon Eclipse umbra dimming (down to ~10%!)
        float sampleAbyss = 1.0 - smoothstep(-1180.0, -300.0, worldPos.y);
        float eclipseSunScale = mix(1.0, 0.10, eUmbra);
        float sampleSunVis = mix(1.0, 0.04, sampleAbyss) * (1.0 - uStormIntensity * 0.30) * eclipseSunScale;

        float microSlope = sunSlope * smoothstep(0.01, 0.22, density);
        float macroSlope = clamp((density - dSunMid) * 1.55, -0.22, 1.0);
        float reliefBoost = clamp(0.62 + 0.86 * microSlope + 0.46 * macroSlope, 0.12, 1.85);

        // 4-Octave Chromatic Multiple Scattering (high-contrast NASA Juno / IMAX chiaroscuro!)
        // Surface relief affects the first part of the light path. Distant
        // blockers must still darken the face of a locally sunward lobe.
        float effSunTau = (sunTau - min(1.75, sunTau) * 0.58 * microSlope) * (1.0 - morphCue.z * 0.16);
        float oct0 = exp(-effSunTau * 1.24);
        float oct1 = exp(-effSunTau * 0.42) * 0.44;
        float oct2 = exp(-effSunTau * 0.13) * 0.18;
        float oct3 = exp(-effSunTau * 0.038) * 0.08;

        float powder = 1.0 - 0.76 * exp(-density * 3.1);
        float powderTerm = mix(powder, 1.0, smoothstep(0.16, 0.84, cosTheta));

        // Blazing HDR silver-lining along thin sunlit cloud crests, anvil caps & gleaming lenticular disc rims!
        float rimThin = exp(-effSunTau * 0.68) * smoothstep(0.004, 0.24, density) * (0.60 + 0.74 * wispCue + 0.85 * morphCue.z);
        float silverLining = rimThin * pow(max(1e-5, cosTheta), 10.0) * (2.35 + morphCue.z * 0.48);

        // Multi-band NASA Juno albedo: crisp ivory/ochre/terracotta strata on curved canyon walls!
        float albedoCue = clamp(
          strataFactor * 0.42 + bandTintCue * (0.30 + 0.24 * morphCue.x) + max(0.0, microSlope) * 0.24 + wispCue * 0.08 + morphCue.z * 0.28,
          0.0,
          1.0
        );
        vec3 bandAlbedo = mix(uCloudMid, uCloudLit, smoothstep(0.24, 0.94, albedoCue));
        // Lift the pale windswept lanes on the tops, keep shaded undersides cool.
        float belt = (weatherSample.g - 0.5) * smoothstep(-180.0, 550.0, worldPos.y);
        bandAlbedo *= 1.0 + vec3(0.46, 0.63, 0.78) * belt;
        float pearlescence = morphCue.z * uIridescence * wispCue;
        bandAlbedo *= 1.0 + pearlescence * 0.34 * cos(vec3(0.0, 2.1, 4.2) + bandTintCue * 7.0 + cosTheta * 9.0);
        if (morphCue.x > 0.12) {
          float tierBright = smoothstep(0.22, 0.78, bandTintCue);
          vec3 tierDark = mix(uCloudShadow * 0.86, uCloudMid * 0.36, 0.24);
          vec3 tierLight = mix(uCloudMid * 1.06, uCloudLit * 1.18, tierBright);
          vec3 cliffBanded = mix(tierDark, tierLight, tierBright);
          bandAlbedo = mix(bandAlbedo, cliffBanded, clamp(morphCue.x * 0.88, 0.0, 0.88));
        }
        // Gleaming pearlescent ivory/silk lift on sleek aerodynamic Lenticular wave-discs
        if (morphCue.z > 0.06) {
          vec3 lentSilk = mix(uCloudMid * 1.14, uCloudLit * 1.24, 0.68);
          bandAlbedo = mix(bandAlbedo, lentSilk, clamp(morphCue.z * 0.72, 0.0, 0.72));
        }
        // Brooding velvety dark-storm grounding on hanging Mammatus undersides (contrasts wildly with lightning!)
        if (morphCue.w > 0.08) {
          vec3 mamUnder = mix(uCloudShadow * 0.74, uCloudMid * 0.62, smoothstep(0.22, 0.84, detailAO));
          bandAlbedo = mix(bandAlbedo, mamUnder, clamp(morphCue.w * 0.62, 0.0, 0.62));
        }

        // Shadowed crevices pick up deep velvety slate/chocolate shadow grounding + cool sky-bounce!
        float litMix = smoothstep(0.06, 0.78, oct0 * reliefBoost + oct1 * 0.68 + morphCue.z * 0.24);
        vec3 shadowAlbedo = mix(uCloudShadow * 0.82, uCloudMid * 0.28, 0.18);
        if (morphCue.z > 0.06) {
          shadowAlbedo = mix(shadowAlbedo, uCloudMid * 0.68, morphCue.z * 0.48);
        }
        vec3 cloudAlbedo = mix(shadowAlbedo, bandAlbedo, litMix);

        // Warm-shifting chromatic internal scattering tints (cream -> rich peach/ochre/terracotta glow!)
        vec3 warmScatterCol = mix(bandAlbedo, max(uCloudMid * 1.44, uCloudLit * vec3(1.06, 0.86, 0.68)), 0.54);
        vec3 deepScatterCol = mix(uCloudMid * 1.12, uAccentColor * 1.02, 0.32);

        vec3 sunRadiance = uSunColor * sampleSunVis;
        float sunMask = 1.0;
        if (uProbe.w > 0.01) sunMask -= 0.94 * probeShadow(localPos);
        sunMask *= bodies.x;
        sunRadiance *= sunMask;
        if (ePenumbra > 0.01) {
          // Fiery burnt-copper / rose-gold eclipse penumbra tint along cloud rims straddling the umbra boundary!
          vec3 copperEclipse = vec3(1.52, 0.56, 0.22);
          sunRadiance = mix(sunRadiance, sunRadiance * copperEclipse, clamp(ePenumbra * 0.88, 0.0, 0.88));
        }
        vec3 scatteredSun = sunRadiance * (
            cloudAlbedo * (oct0 * powderTerm * reliefBoost * directPhase * 1.54)
          + warmScatterCol * (oct1 * secondPhase * 0.94)
          + deepScatterCol * (oct2 * 0.36 + oct3 * 0.16)
          + uCloudLit * silverLining * (0.88 + 0.62 * microSlope)
        );
        if (ePenumbra > 0.01) {
          // Extra copper-rose eclipse rim glow along cloud silhouettes bordering the moving shadow cone
          vec3 penRimCol = mix(vec3(1.38, 0.48, 0.18), vec3(1.22, 0.42, 0.34), 0.35);
          scatteredSun += penRimCol * rimThin * ePenumbra * (0.48 + 0.72 * max(0.0, cosTheta)) * (1.0 - sampleAbyss);
        }

        // Deep chiaroscuro core occlusion + cool upper-sky crevice bounce + warm lower cloud-deck bounce
        float vertCue = clamp(strataFactor * 0.66 + max(0.0, macroSlope) * 0.34, 0.0, 1.0);
        float macroShadowMask = 1.0 - clamp(farMacroShadow * 0.42, 0.0, 0.54);
        float coreOcclusion = mix(0.12, 1.0, exp(-effSunTau * 0.40)) * macroShadowMask;
        coreOcclusion = mix(coreOcclusion, max(coreOcclusion, 0.58), clamp(morphCue.z * 0.80, 0.0, 0.80));
        vec3 coolSkyCrevice = mix(uAmbientTop, vec3(0.22, 0.44, 0.82) * 0.72, 0.30 * (1.0 - sampleAbyss));
        vec3 bottomBounce = uAmbientBottom * mix(0.84, 0.16, sampleAbyss);
        if (sampleAbyss > 0.05) {
          bottomBounce += vec3(0.56, 0.16, 0.05) * sampleAbyss * (1.0 - vertCue) * 0.48;
        }
        vec3 ambientLight = mix(bottomBounce, coolSkyCrevice * mix(0.88, 0.20, sampleAbyss), vertCue) * coreOcclusion * detailAO;
        // Keep the upward-facing shoulders legible on the night side of a
        // bank, with diminishing sky bounce under overhangs and in the core.
        float skyAccess = shadow.a * exp(-density * 1.25) * (0.82 + 0.48 * detailAO);
        // Warm fill peaks just inside a shadow and dies in the dense core.
        float pocket = (1.0 - oct0) * oct1 * skyAccess;
        scatteredSun += sunRadiance * warmScatterCol * (0.33 * pocket);
        // Only an exposed, sunlit droplet surface can return the glory.
        if (cosTheta < -0.989 && t > 75.0) {
          float liquid = smoothstep(0.28, 0.66, dot(weatherSample.rb, vec2(0.54, 0.46)));
          exposedDroplets += transmittance * (1.0 - stepTrans) * liquid * sunMask * sampleSunVis
                           * oct0 * smoothstep(75.0, 240.0, t) * smoothstep(0.008, 0.12, density);
        }
        vec3 skyBounce = coolSkyCrevice * (1.0 - litMix) * detailAO * (1.0 - sampleAbyss);
        ambientLight += skyBounce * (0.20 + 0.64 * skyAccess);
        ambientLight *= bodies.y;
        cloudAlbedo += vec3(0.028 + 0.15 * skyAccess) * (1.0 - litMix);
        if (uEclipseAmount > 0.005) {
          ambientLight *= mix(1.0, 0.30, eUmbra);
          ambientLight += vec3(0.32, 0.12, 0.06) * ePenumbra * (0.45 + 0.55 * vertCue) * (1.0 - sampleAbyss);
        }

        if (effAurora > 0.02) {
          ambientLight += auroraBounceCol * (0.28 + 0.72 * vertCue) * (0.5 + 0.5 * detailAO);
        }

        vec3 iridLight = vec3(0.0);
        float localIrid = effIrid + morphCue.z * 0.42 * iridZone * sunAltitudeAtten * uFxMult;
        if (localIrid > 0.01) {
          float thinWisp = exp(-sunTau * 1.15) * (0.35 + 0.65 * wispCue)
                         * smoothstep(0.002, 0.12, density) * (1.0 - smoothstep(0.16, 0.52, density));
          float phase = (1.0 - cosTheta) * 56.0 + density * 10.0 + detailAO * 3.8;
          vec3 rainbow = 0.5 + 0.5 * cos(phase + vec3(0.0, 2.094, 4.188));
          iridLight = mix(vec3(1.0), rainbow * 1.38, 0.76) * thinWisp * localIrid * 1.90 * eclipseSunScale;
        }

        localColor = scatteredSun
                   + cloudAlbedo * ambientLight
                   + iridLight * uSunColor * 0.28
                   + lightningLight * (0.48 + 0.52 * bandAlbedo)
                   + glowNear * (0.35 + 0.65 * bandAlbedo) * detailAO;

        // Physical Wavelength-Tinted Optical-Depth Aerial Perspective (starts at 420m -> razor-crisp foreground!)
        float aerialDist = max(0.0, t - 420.0);
        vec3 aerialTrans = exp(-aerialBeta * aerialDist);
        vec3 aerialInScatter = horizonAerialCol * (0.72 + 0.30 * hazePhase) * (vec3(1.0) - aerialTrans);
        localColor = localColor * aerialTrans + aerialInScatter;

        float edgeAA = smoothstep(0.0022, 0.010, density);
        vec3 fringeAir = horizonAerialCol * (0.42 + 0.34 * hazePhase) + auroraBounceCol * 0.16;
        localColor = mix(fringeAir + lightningLight * 0.28, localColor, edgeAA);
      } else {
        // Open canyon air: TRUE Volumetric Crepuscular God-Rays on ALL quality levels via ultra-cheap 2D weather shadow!
        float shaftShadow = needsShaft ? 0.5 + 0.5 * exp(-farMacroShadow * 2.45) : 1.0;
        float airEclipseScale = mix(1.0, 0.10, eUmbra);
        float rayIntensity = airPhase
                           * (0.72 + 0.90 * uHazeAmount) * clamp(uFxMult, 0.0, 2.0) * sunAltitudeAtten * airEclipseScale;
        vec3 airSunCol = ePenumbra > 0.01 ? mix(uSunColor, uSunColor * vec3(1.48, 0.54, 0.22), clamp(ePenumbra * 0.85, 0.0, 0.85)) : uSunColor;
        vec3 godRay = airSunCol * rayIntensity * shaftShadow * (1.0 - uStormIntensity * 0.38);
        vec3 airCol = horizonAerialCol * (0.40 + 0.28 * hazePhase)
                    + godRay
                    + auroraBounceCol * 0.14
                    + lightningLight * 0.28;

        if (fogBank > 0.002) {
          vec3 mistAlbedo = mix(horizonAerialCol * 0.96, mix(uCloudMid * 0.78, uCloudLit * 0.94, fogWispCue), 0.44);
          vec3 mistSun = airSunCol * sunAltitudeAtten * airEclipseScale * (0.06 + 0.38 * hgMed) * shaftShadow * (1.0 - uStormIntensity * 0.38);
          vec3 mistAmbient = mix(uAmbientBottom, uAmbientTop, 0.45 + 0.35 * fogWispCue) * (0.46 * mix(1.0, 0.22, abyssDepth) * mix(1.0, 0.32, eUmbra)) + auroraBounceCol * 0.22;
          vec3 fogBankCol = mistAlbedo * (mistSun * bodies.x + mistAmbient * bodies.y)
                          + glowNear * 0.8
                          + godRay * 0.64
                          + lightningLight * 0.72;
          float bankMix = clamp((fogBank * 0.0062) / max(1e-6, fogBank * 0.0062 + ambientHaze * 0.014), 0.0, 1.0);
          localColor = mix(airCol, fogBankCol, bankMix);
        } else {
          localColor = airCol;
        }
      }

      // Approaching atmospheric biome front gently tints distant 4.6km clouds & horizon first
      if (uFrontStrength > 0.005 && t > 520.0) {
        float distFront = smoothstep(520.0, 2600.0, t) * uFrontStrength * (0.36 + 0.64 * frontAlign);
        localColor = mix(localColor, localColor * 0.52 + uFrontCloudTint * 0.48 * mix(1.0, 0.22, abyssDepth), clamp(distFront * 0.68, 0.0, 0.70));
      }

      float stepOpacity = 1.0 - stepTrans;
      float stepWeight = transmittance * stepOpacity;
      weightedDistSum += t * stepWeight;
      weightSum += stepWeight;
      // Only visible cloud contributes to the temporal filter, excluding haze.
      crestCoverage += upperBank * stepWeight * smoothstep(0.0, 0.03, density);

      vec3 integScatter = localColor * stepOpacity;
      accumLight += transmittance * integScatter;
      transmittance *= stepTrans;
    }
  }

  // A ray terminated inside an opaque bank still has a small integration
  // residual. Letting it hit the HDR sun leaves a bright pinhole in the core.
  if (!pastBody) {
    bodyLight = transmittance;
    transmittance *= melt;
  }
  float clearing = isSkyPixel || melt <= 0.0 ? transmittance : transmittance / melt;
  transmittance *= smoothstep(opacityCutoff, 0.065, clearing);
  bodyLight *= (1.0 - melt) * smoothstep(opacityCutoff, 0.065, bodyLight);
  // What reaches a body, and what reaches the sky behind it, are kept apart.
  if (melt <= 0.0) {
    bodyLight = transmittance;
    transmittance = 0.0;
  }

  // Give the finished vapour the painting's colours, and let the far banks
  // sink into its haze, so live and painted cloud share one air.
  float opacity = 1.0 - transmittance - bodyLight;
  if (uHorizon > 0.0 && opacity > 0.002) {
    vec3 vapour = gradeCloud(accumLight / opacity, uHorizon);
    float away = weightedDistSum / max(weightSum, 0.0001);
    float sink = uHorizon * uSkyHaze * 0.78 * (1.0 - exp(-max(away - 480.0, 0.0) / 1900.0));
    float height = asin(clamp(rd.y, -1.0, 1.0));
    height = min(height, 0.10 + 0.35 * (height - 0.10)); // haze keeps the colours near the horizon
    vec3 air = textureLod(uSkyAir, vec2(atan(rd.x, -rd.z) / 6.2831853, 0.5 + height / 3.14159265), 0.0).rgb * uSkyAirDim;
    // Mostly the hue: the bank keeps much of its own light and shade.
    const vec3 luma = vec3(0.2126, 0.7152, 0.0722);
    air *= pow(clamp(dot(vapour, luma) / max(dot(air, luma), 1e-4), 0.12, 6.0), 0.62);
    accumLight = mix(vapour, air, sink) * opacity;
  }

  // Composite infinite 3D Jovian atmospheric backdrop behind clouds for sky pixels
  float skyWeight = 0.0;
  if (transmittance > 0.0) {
    if (uHorizon < 0.999) {
      vec3 backdrop = sampleAtmosphericBackdrop(rd, rayPhase, frontAlign, stratFactor, abyssDepth);
      backdrop += globalStormTint;
      // Let the sky darken before the live stars come out, or they would
      // shine through the painted clouds.
      accumLight += transmittance * backdrop * pow(1.0 - uHorizon, 2.6);
    }
    // A signal from the colony still sets off live curtains over the painting.
    if (uHorizon > 0.0 && uAuroraPulse > 0.01) {
      float pulse = uAuroraPulse * 0.85;
      accumLight += transmittance * uHorizon * sampleVolumetricAurora(rd, rayPhase, stratFactor, 0.0) * (pulse / (uAuroraStrength + pulse));
    }
    if (isSkyPixel) skyWeight = transmittance;
    // Pass the open fraction on. The painting goes in at full resolution.
    transmittance *= uHorizon;
  }

  if (exposedDroplets > 0.0) accumLight += 0.13 * uSunColor * cloudGlory(rd) * exposedDroplets;
  float fallbackDist = isSkyPixel ? 4600.0 : raySceneDist;
  float weightedDist = (weightedDistSum + fallbackDist * skyWeight) / max(0.0001, weightSum + skyWeight);

  if (any(isnan(accumLight)) || any(isinf(accumLight))) {
    accumLight = horizonAerialCol * 0.5;
  }
  accumLight = clamp(accumLight, vec3(0.0), vec3(48.0));
  transmittance = clamp(transmittance, 0.0, 1.0);

  // Alpha: the open sky, or in front of a body, the light that reaches it.
  fragColor = vec4(accumLight, isSkyPixel ? transmittance : clamp(bodyLight, 0.0, 1.0));
  // Half floats cannot distinguish distant geometry from depth 1. Store
  // exact sky coverage so filtering this channel identifies silhouette edges.
  // Green holds near mist in the open, and the sky seen through a distant body.
  fragMeta = vec4(clamp(weightedDist, 1.2, 4600.0), isSkyPixel ? clamp(nearCloudDensity, 0.0, 1.0) : transmittance, isSkyPixel ? 1.0 : 0.0, crestCoverage);
}
`;
