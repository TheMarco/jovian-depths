/**
 * Infinite 3D Jovian Volumetric Cloudscape & True Vertical Strata Shader (GLSL3 / WebGL2 MRT — V8)
 *
 * V8 Planetary Cloud Morphologies & Live Galilean Moon Eclipse (ZERO extra 3D texture reads!):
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
 * - Seamless 256^2 RGBA Macro Weather Atlas (`uWeatherTex`, 7.2km x 7.2km tile):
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

export const FULLSCREEN_VERT = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const CLOUD_FIELD = /* glsl */ `
precision highp float;
precision highp sampler3D;

in vec2 vUv;
layout(location = 0) out vec4 fragColor;

uniform sampler3D uShapeTex;
uniform sampler3D uDetailTex;
uniform sampler3D uCurlTex;
uniform sampler2D uWeatherTex;
uniform sampler2D uSceneDepth;

uniform float uSamplePhase;
uniform float uTime;
uniform int uMaxSteps;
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

// Active HDR Lightning Bolts illuminating clouds locally from within
uniform vec4 uLightningPos[4];
uniform vec3 uLightningCol[4];

// Active Bioluminescent Sonar Pulse illuminating volumetric clouds in 3D
uniform vec3 uSonarOrigin;
uniform float uSonarRadius;
uniform float uSonarStrength;

const float PI = 3.14159265359;
const float WEATHER_INV_SCALE = 0.0001388889; // 1 / 7200m seamless planetary weather tile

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
vec4 sampleWeather(vec3 p) {
  float swirlExcess = max(0.0, uVortexStrength - 0.85);
  vec2 uv = p.xz * WEATHER_INV_SCALE;
  // Subtle planetary zonal bend + cyclonic amphitheater curvature without grid repeats
  uv.x += sin(uv.y * 6.2831853 + p.y * 0.0006) * (0.018 + swirlExcess * 0.024);
  if (swirlExcess > 0.01) {
    uv.y += cos(uv.x * 6.2831853) * (0.022 * swirlExcess);
  }
  return texture(uWeatherTex, uv);
}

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
  out float waveCue
) {
  float cirrusMode = smoothstep(0.65, 1.38, uCirrusStreaks);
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
  } else if (auroraOpenMode > 0.01) {
    float polarCut = 1.0 - smoothstep(185.0, 340.0, wp.y);
    upperSpaceCut *= mix(1.0, polarCut, auroraOpenMode * 0.82);
  }

  if (upperSpaceCut <= 0.005) {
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

  // When flying in the upper stratosphere looking down, ensure a continuous rich sunlit Juno cloud-top sea!
  float upperSeaFloor = smoothstep(-240.0, 220.0, wp.y + topoY * 0.5)
                      * (1.0 - smoothstep(320.0, 520.0, wp.y + topoY * 0.35))
                      * smoothstep(320.0, 700.0, uAltitudeY);
  if (twilightMode > 0.01) {
    float twilightFloor = 1.0 - smoothstep(-145.0, -45.0, wp.y + (weather.a - 0.5) * 55.0);
    deckEnvelope = max(deckEnvelope, twilightFloor * twilightMode);
  }
  deckEnvelope = max(deckEnvelope, upperSeaFloor * 0.92);

  // Wide sunlit basins & plunging planetary chasms carved non-periodically by weather.b!
  float basinWindow = smoothstep(mix(0.18, 0.44, openFactor), mix(0.56, 0.80, openFactor), weather.b);
  float cumulusSeaMask = deckEnvelope * mix(0.20, 0.96, max(basinWindow, max(twilightMode * 0.65, upperSeaFloor * 0.72)))
                       * (1.0 - cirrusMode * 0.76);

  // TYPE B: Asymmetric Convective Cumulonimbus Thunderheads & Flared Anvil Crowns!
  // Real Nubis vertical convective profile: flat dark condensation base -> steep rocky cauliflower tower -> flared anvil cap!
  float baseAlt = -215.0 + (weather.a - 0.5) * 140.0 - abyssZone * 280.0;
  float towerH = 365.0 + weather.r * 340.0 + weather.a * 110.0 + 2.4 * lift + 29.0 * uFlow.y;
  float hFrac = clamp((wp.y - baseAlt) / max(180.0, towerH), -0.1, 1.15);
  // Sharp flat condensation base, solid waist, tapered crown, plus flared wind-sheared anvil at hFrac 0.76..0.98!
  float flatBase = smoothstep(-0.02, 0.14, hFrac);
  float crownTaper = 1.0 - smoothstep(0.68, 1.04, hFrac);
  float anvilBand = smoothstep(0.66, 0.84, hFrac) * (1.0 - smoothstep(0.90, 1.06, hFrac));
  float towerCell = smoothstep(mix(0.46, 0.62, openFactor), 0.88, weather.r);
  float anvilCell = smoothstep(mix(0.34, 0.50, openFactor), 0.80,
      weather.r + weather.a * 0.18 + anvilBand * uFlow.x * (weather.g - 0.28) * 0.26);
  float castleTowerMask = max(towerCell * flatBase * crownTaper, anvilCell * anvilBand * 0.82)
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
      canyonCliffMask = wallRaw * (0.68 + 0.32 * cliffStriation)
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

  // TYPE F: Lenticular Stacked Wave-Disc Clouds (+110m..+460m hovering over turbulent canyon ridges!)
  // Soft thick aerodynamic dual-tier lenses (half-height >= 52m) + distance fade 1100m..1850m -> ZERO comb-striping!
  float lenticularMask = 0.0;
  float lenticularCue = 0.0;
  if (includeFineMorph && uLenticularStrength > 0.04 && distToCam < 1850.0 && wp.y > 70.0 && wp.y < 560.0) {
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
          // Lower aerodynamic saucer disc (soft vertical half-height 56m..70m)
          float disc1Y = 172.0 + cellRnd2 * 126.0 + (weather.a - 0.5) * 62.0 + dr.x * 48.0 * uFlow.x;
          float halfH1 = 56.0 + cellRnd * 14.0;
          float lens1 = max(0.0, 1.0 - r * r);
          float saucer1 = 0.0;
          if (lens1 > 0.0) {
            float dome1 = lens1 * 22.0;
            float vHalf1 = max(36.0, halfH1 * sqrt(max(1e-5, lens1)));
            float d1 = abs(wp.y - (disc1Y + dome1)) / vHalf1;
            saucer1 = (1.0 - smoothstep(0.16, 1.0, d1)) * (1.0 - smoothstep(0.55, 1.0, r));
          }
          // Upper smaller stacked wave-cap saucer perched smoothly above (soft half-height 52m..62m)
          float rad2 = r / 0.68;
          float lens2 = max(0.0, 1.0 - rad2 * rad2);
          float saucer2 = 0.0;
          if (lens2 > 0.0) {
            float disc2Y = disc1Y + 112.0 + cellRnd * 20.0;
            float halfH2 = 52.0 + cellRnd2 * 10.0;
            float dome2 = lens2 * 18.0;
            float vHalf2 = max(34.0, halfH2 * sqrt(max(1e-5, lens2)));
            float d2 = abs(wp.y - (disc2Y + dome2)) / vHalf2;
            saucer2 = (1.0 - smoothstep(0.16, 1.0, d2)) * (1.0 - smoothstep(0.55, 1.0, rad2));
          }
          // A thin pressure lamina splits the windward side of each lens.
          float seam = smoothstep(0.25, 0.84, r) * sin((wp.y - disc1Y) * 0.092 + r2 * 5.5);
          float discMask = max(saucer1, saucer2 * 0.92) * (1.0 + 0.24 * seam);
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
      float dy = (wp.y - shearY) / 64.0;
      if (abs(dy) < 1.65) {
        float along = p.x * 0.0125 + p.z * 0.0038 + weather.g * 4.5 - uFlowTime * 0.115;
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

    // 2) Parallel Undulating Stratospheric Gravity-Wave Cloud Streets (+45m..+410m, soft 54m half-height!)
    float gwAlt = smoothstep(35.0, 125.0, wp.y) * (1.0 - smoothstep(300.0, 430.0, wp.y));
    float gwZone = smoothstep(0.30, 0.78, weather.b * 0.55 + weather.g * 0.45) * gwAlt;
    if (gwZone > 0.01) {
      float gwCoord = (p.x * 0.62 - p.z * 0.78) * 0.0185
                    + weather.g * 5.8 - uFlowTime * 0.075
                    + sin((p.x * 0.78 + p.z * 0.62) * 0.0016) * 2.4;
      float gwRib = smoothstep(0.18, 0.88, 0.5 + 0.5 * sin(gwCoord));
      float gwSheetY = 185.0 + (weather.a - 0.5) * 110.0 + sin(gwCoord) * 24.0;
      float gwD = (wp.y - gwSheetY) / 54.0;
      float gwThick = exp(-(gwD * gwD));
      float gwMask = gwRib * gwThick * gwZone * 0.82;
      waveBillowMask = max(waveBillowMask, gwMask);
      waveCue = max(waveCue, gwMask * 0.85);
    }

    float wScale = clamp(uWaveBillowStrength, 0.0, 1.45) * waveDistFade;
    waveBillowMask *= wScale;
    waveCue = clamp(waveCue * wScale * 1.25, 0.0, 1.0);
  }

  float macroMask = clamp(
    cumulusSeaMask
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
    clamp((castleTowerMask + cumulusSeaMask * 0.72) * (1.0 - shearRibbonMask * 0.70 - anvilCue * 0.45 - lenticularCue * 0.75), 0.0, 1.0),
    lenticularCue,
    mammatusCue
  );
  return macroMask;
}

// ============================================================================
// V8 Lean High-Fidelity 3D Volumetric Density (ZERO extra 3D reads vs V7!)
// ============================================================================
// Advect density and its shadow through the same counterflowing belts.
// The oscillating displacement is bounded even after a long flight.
vec3 advectCloud(vec3 wp) {
  float phase = uFlowTime;
  float shear = sin(wp.y * 0.0053 + wp.z * 0.00082 + 0.14 * sin(phase * 0.16));
  float roll = sin(wp.x * 0.0034 + wp.z * 0.0021 - phase * 0.43
                 + 0.82 * sin(wp.y * 0.009 - wp.z * 0.0031 + phase * 0.58));
  float shearAmp = uFlow.x * uTurbulenceMult;
  return wp + vec3(-phase * 1.8 + shear * (22.0 + roll * 12.0) * shearAmp,
                   -roll * uFlow.y * uTurbulenceMult * 12.0,
                   -phase * 0.44 - roll * 11.0 * shearAmp);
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
// ============================================================================
// Ultra-Lean 2-Tap Macro Density (1 2D Weather + 1 3D Shape) for Sun Shadows
// ============================================================================
float sampleCloudMacroFast(vec3 wp) {
  vec3 p = advectCloud(wp);

  vec4 weather = sampleWeather(p);
  float ds, db, da, dw;
  vec4 dm;
  // Skip fine lenticular/mammatus/waveBillow ALU in coarse sun-march shadows (faster + prevents self-shadow comb artifacts!)
  float macroMask = evalMacroCloudMask(wp, p, weather, 2000.0, false, ds, db, da, dm, dw);
  if (macroMask <= 0.02) return 0.0;

  float cirrusMode = smoothstep(0.65, 1.38, uCirrusStreaks);
  float openFactor = clamp(uCavernOpenness, 0.22, 0.96);
  vec4 shapeSample = texture(uShapeTex, vec3(p.x * 0.00068, p.y * (0.00112 + cirrusMode * 0.0012), p.z * 0.00068));
  float billowMix = clamp(uBillowSharpness * 0.66, 0.16, 0.88);
  float smokeBase = mix(shapeSample.g * 0.58 + shapeSample.r * 0.42, shapeSample.r * 0.60 + shapeSample.g * 0.40, billowMix);
  float baseShape = mix(smokeBase, shapeSample.b * 0.72 + shapeSample.g * 0.28, clamp(cirrusMode * 0.54 + da * 0.55, 0.0, 0.88));

  float baseCov = mix(0.86, 0.66, openFactor);
  float coverage = clamp(macroMask * (baseCov + uStormIntensity * 0.10 - cirrusMode * 0.10), 0.0, 0.95);
  float d = (baseShape - (1.0 - coverage)) / max(0.24, coverage);
  return max(0.0, d) * 1.24 * uDensityScale;
}

// ============================================================================
// Blazing-Fast 2D Macro Weather Shadow Projection (Mile-Wide Cloud Shadows & God-Rays!)
// Checks at +520m & +1,280m along uSunDir using ONLY coarse storm massifs/cliffs/cloud sea!
// ============================================================================
float sampleMacroWeatherShadow(vec3 wp, vec3 sunDir) {
  float t = uFlowTime * 0.018;
  vec3 windBase = vec3(-t * 100.0, 0.0, -t * 24.44);

  vec3 p1 = wp + sunDir * 520.0;
  vec4 w1 = sampleWeather(p1 + windBase);
  float ds, db, da, dw;
  vec4 dm;
  float m1 = evalMacroCloudMask(p1, p1 + windBase, w1, 2000.0, false, ds, db, da, dm, dw);

  vec3 p2 = wp + sunDir * 1280.0;
  vec4 w2 = sampleWeather(p2 + windBase);
  float m2 = evalMacroCloudMask(p2, p2 + windBase, w2, 2000.0, false, ds, db, da, dm, dw);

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
      dot(view, view) > 576.0 * pitch * pitch || wp.y > 860.0 + pad) {
    fragColor = vec4(0.0);
    return;
  }

  float midDensity;
  float tau = marchSunOpticalDepth(wp, uSunDir, midDensity);
  fragColor = vec4(tau, midDensity, sampleMacroWeatherShadow(wp, uSunDir), 1.0);
}
`;

export const VOLUMETRIC_CLOUDS_FRAG = /* glsl */ `
${CLOUD_FIELD}
layout(location = 1) out vec4 fragMeta;
uniform sampler2D uShadowAtlas;

vec3 sampleShadowLevel(vec3 wp, int level) {
  float pitch = CELL_METRES[level];
  vec3 p = clamp(wp / pitch - gridOrigin(pitch), 0.0, 47.0);
  // Sample inside the texel centers so bilinear filtering never crosses tiles.
  vec2 uv = (p.xy + 0.5) / 48.0 + vec2(0.0, float(level * 6));
  float z = min(floor(p.z), 46.0);
  vec2 a = vec2(mod(z, 8.0), floor(z / 8.0));
  vec2 b = vec2(mod(z + 1.0, 8.0), floor((z + 1.0) / 8.0));
  return mix(texture(uShadowAtlas, (uv + a) / vec2(8.0, 18.0)).rgb,
             texture(uShadowAtlas, (uv + b) / vec2(8.0, 18.0)).rgb, p.z - z);
}

vec3 cloudShadow(vec3 wp, float distanceAlongRay) {
  // Blend before reaching the edge, even for an axial ray just before
  // the camera crosses a grid cell. Snapped origins keep the light stable.
  if (distanceAlongRay >= 22.0 * CELL_METRES.y) return sampleShadowLevel(wp, 2);
  int level = distanceAlongRay < 22.0 * CELL_METRES.x ? 0 : 1;
  vec3 shadow = sampleShadowLevel(wp, level);
  float fade = smoothstep(17.0, 22.0, distanceAlongRay / CELL_METRES[level]);
  if (fade > 0.0) shadow = mix(shadow, sampleShadowLevel(wp, level + 1), fade);
  return shadow;
}

float sampleCloudDensity(
  vec3 wp,
  float distToCam,
  bool highDetail,
  out float strataFactor,
  out float bandTintCue,
  out float detailAO,
  out float wispCue,
  out vec4 morphCue,
  out vec4 outWeather
) {
  float t = uFlowTime * 0.018;
  float turbBoost = clamp(uTurbulenceMult, 0.3, 2.2);
  float turbFreq = uTurbulenceFreq * (0.76 + 0.24 * turbBoost);
  float curlStrength = uWispCurl * (0.55 + 0.45 * turbBoost);

  vec3 p = advectCloud(wp);

  // 1. Single fast 2D Macro Weather Atlas read -> early-out BEFORE any 3D texture fetch!
  vec4 weather = sampleWeather(p);
  outWeather = weather;

  float anvilCue = 0.0;
  float waveCue = 0.0;
  float macroMask = evalMacroCloudMask(wp, p, weather, distToCam, true, strataFactor, bandTintCue, anvilCue, morphCue, waveCue);

  detailAO = 1.0;
  wispCue = 0.5;
  if (macroMask <= 0.015) return 0.0;

  float lenticularCue = morphCue.z;
  float mammatusCue = morphCue.w;

  float cirrusMode = smoothstep(0.65, 1.38, uCirrusStreaks);
  float openFactor = clamp(uCavernOpenness, 0.22, 0.96);

  // Subtle macro flow displacement driven by weather channels (zero extra 3D texture read!)
  // Damp turbulent macro warp on sleek laminar lenticular discs so their aerodynamic lens curve stays razor-clean!
  float warpAmp = (62.0 + 44.0 * uVortexStrength) * (1.0 - lenticularCue * 0.72);
  vec3 q = p + vec3(
    (weather.g - 0.5) * warpAmp,
    (weather.a - 0.5) * warpAmp * 0.30,
    (weather.b - 0.5) * warpAmp
  );

  // 2. Single Distance-Anti-Aliased Primary 3D Shape Lookup (reused across all 8 cloud morphologies!)
  float pillowLod = 1.0 - smoothstep(550.0, 1850.0, distToCam);
  // Stretch the upper wisps into the wind, keeping lower towers compact.
  q.x -= smoothstep(40.0, 345.0, wp.y) * (anvilCue * 90.0 + cirrusMode * 72.0) * uFlow.x;
  float shapeScaleXZ = mix(0.00050, 0.00105, clamp(morphCue.y * 0.68 + mammatusCue * 0.46, 0.0, 0.76) * pillowLod);
  float shapeScaleY = mix(0.00118, 0.00235, clamp(cirrusMode + anvilCue * 0.72 + lenticularCue * 0.65 + waveCue * 0.55, 0.0, 1.0));
  vec4 shapeSample = texture(uShapeTex, vec3(q.x * shapeScaleXZ, q.y * shapeScaleY, q.z * shapeScaleXZ));

  float billowMix = clamp(uBillowSharpness * 0.68, 0.16, 0.90);
  float smokeBase = mix(shapeSample.g * 0.58 + shapeSample.r * 0.42, shapeSample.r * 0.62 + shapeSample.g * 0.38, billowMix);
  float cliffShaped = mix(smokeBase, smokeBase * 0.68 + bandTintCue * 0.32, clamp(morphCue.x * 0.80, 0.0, 0.74));
  float baseShape = mix(cliffShaped, shapeSample.b * 0.74 + shapeSample.g * 0.26, clamp(cirrusMode * 0.55 + anvilCue * 0.62 + waveCue * 0.48, 0.0, 0.90));

  // V8 Cloud Morphology Sculpting (ZERO extra 3D texture reads!):
  // - Lenticular wave-discs: smooth laminar wind-carved core (less jagged cauliflower chop!)
  if (lenticularCue > 0.04) {
    float laminarCore = 0.74 + 0.26 * (shapeSample.b * 0.64 + shapeSample.a * 0.36);
    baseShape = mix(baseShape, laminarCore, clamp(lenticularCue * 0.78, 0.0, 0.78));
  }
  // - Mammatus storm pouches: plump rounded Worley hanging lobes sagging beneath dark storm ceilings
  if (mammatusCue > 0.04) {
    float pouchMacro = smoothstep(0.24, 0.78, shapeSample.r);
    float pocket = smoothstep(0.29, 0.76, shapeSample.a * 0.58 + shapeSample.g * 0.42);
    pouchMacro = clamp(pouchMacro + (pocket - 0.5) * 0.39, 0.0, 1.0);
    float pouchSculpt = pow(max(1e-5, pouchMacro), 0.76);
    baseShape = mix(baseShape, pouchSculpt * 0.88 + shapeSample.g * 0.12, clamp(mammatusCue * 0.74, 0.0, 0.74));
  }

  float baseCov = mix(0.86, 0.66, openFactor);
  float coverage = clamp(macroMask * (baseCov + uStormIntensity * 0.10 - cirrusMode * 0.10 + lenticularCue * 0.14), 0.0, 0.96);
  float threshold = 1.0 - coverage;
  float d = (baseShape - threshold) / max(0.24, coverage);

  detailAO = mix(0.48, 1.18, shapeSample.g * 0.56 + shapeSample.r * 0.44);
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

  if (d <= 0.001) return 0.0;
  d = clamp(d, 0.0, 1.28);

  // 3. Lean Multi-Scale 3D Curl-Advected Smoke & Cauliflower Floret Erosion (2–3 reads max!)
  if (highDetail) {
    vec3 tFlow = vec3(t * 0.46, t * 0.09, -t * 0.24);

    // Single divergence-free 3D curl fetch reused cleanly across both detail octaves!
    // Damp curl turbulence on sleek lenticular cores & heavy velvety mammatus pouches; amplify on KH wave crests!
    float localCurlGain = (1.0 - lenticularCue * 0.72) * (1.0 - mammatusCue * 0.44) * (1.0 + waveCue * 0.32);
    vec4 curlSample1 = texture(uCurlTex, p * (0.00175 * turbFreq) + tFlow * 0.32);
    vec3 curl1 = (curlSample1.rgb - 0.5) * 2.0;
    float vorticity1 = curlSample1.a;
    float gustGain = mix(1.0, 1.0 + uFlow.w * 0.31, 1.0 - smoothstep(80.0, 640.0, distToCam));
    vec3 pCurl1 = p + curl1 * (26.0 * curlStrength * localCurlGain * gustGain);

    float shearAniso = clamp(
      cirrusMode * 0.85 + anvilCue * 0.76 + morphCue.x * 0.38 + lenticularCue * 0.88 + waveCue * 0.72,
      0.0,
      0.95
    );
    vec3 detailAniso = mix(vec3(1.0), vec3(0.56, 1.88, 0.70), shearAniso);

    // Medium cauliflower florets + turbulent smoke wisps (+ Mammatus bulbous Worley lobes via det1.r!)
    vec4 det1 = texture(uDetailTex, (pCurl1 * detailAniso) * (0.0054 * turbFreq) + tFlow * 0.66);
    float midWisp = det1.g * 0.44 + det1.b * 0.32 + det1.a * 0.24;
    float fineSmoke = midWisp;
    float fineCrease = det1.a;
    float microFloret = det1.r;

    // Fine close-range torn smoky wisps & crisp cauliflower edges (< 560m, reuses curl1 -> zero extra curl fetch!)
    if (distToCam < 560.0) {
      float nearFade = 1.0 - smoothstep(220.0, 560.0, distToCam);
      vec3 pCurl2 = pCurl1 + curl1 * (8.5 * curlStrength * localCurlGain);
      vec4 det2 = texture(uDetailTex, (pCurl2 * detailAniso) * (0.0195 * turbFreq) + tFlow * 1.24);
      float w2 = det2.g * 0.34 + det2.b * 0.40 + det2.a * 0.26;
      fineSmoke = mix(midWisp, w2, 0.64 * nearFade);
      fineCrease = mix(det1.a, det1.a * 0.42 + det2.a * 0.58, nearFade);
      microFloret = mix(det1.r, det1.r * 0.48 + det2.r * 0.52, nearFade);
    }

    float castleSharp = clamp((uBillowSharpness * 0.70 + morphCue.y * 0.26) * (1.0 - cirrusMode * 0.82 - anvilCue * 0.45 - lenticularCue * 0.75), 0.08, 0.95);
    float billowCore = mix(det1.g * 0.40 + fineCrease * 0.60, microFloret * 0.62 + fineCrease * 0.38, castleSharp);
    float coreMask = smoothstep(0.08, 0.60, d);
    float smokeComposite = mix(fineSmoke, billowCore * 0.66 + fineSmoke * 0.34, coreMask);

    // Sculpt sleek aerodynamic laminar grain on Lenticular saucers & plump cellular pouches on Mammatus undersides!
    if (lenticularCue > 0.04) {
      float silkyGrain = 0.66 + 0.34 * (det1.b * 0.65 + det1.g * 0.35);
      smokeComposite = mix(smokeComposite, silkyGrain, clamp(lenticularCue * 0.74, 0.0, 0.74));
    }
    if (mammatusCue > 0.04) {
      float lobeBump = smoothstep(0.22, 0.78, microFloret);
      smokeComposite = mix(smokeComposite, lobeBump * 0.82 + fineCrease * 0.18, clamp(mammatusCue * 0.72, 0.0, 0.72));
    }

    float edgeWeight = 1.0 - smoothstep(0.0, 0.78, d);
    float lentSmoothErode = 1.0 - lenticularCue * 0.64;
    float erodeStrength = (0.70 + 0.24 * curlStrength + 0.14 * vorticity1) * (0.28 + 0.72 * edgeWeight) * lentSmoothErode;
    d = d - (1.0 - smokeComposite) * erodeStrength;

    float internalMod = mix(0.52, 1.48, smokeComposite * 0.50 + fineCrease * 0.50);
    d *= mix(1.0, internalMod, 0.66 * (1.0 - lenticularCue * 0.48));

    detailAO = mix(0.28, 1.38, smokeComposite * 0.46 + fineCrease * 0.54);
    if (mammatusCue > 0.04) {
      // Deep dark clefts between plump hanging velvety storm pouches!
      float lobeCrevice = smoothstep(0.08, 0.44, microFloret);
      detailAO = mix(detailAO, mix(0.16, 1.24, lobeCrevice), clamp(mammatusCue * 0.74, 0.0, 0.74));
    } else if (lenticularCue > 0.04) {
      detailAO = mix(detailAO, mix(0.76, 1.26, det1.b), clamp(lenticularCue * 0.65, 0.0, 0.65));
    }
    wispCue = clamp(
      (1.0 - smoothstep(0.01, 0.28, d)) * 0.78
      + vorticity1 * 0.34
      + cirrusMode * 0.45
      + anvilCue * 0.48
      + lenticularCue * 0.42
      + waveCue * 0.38,
      0.0,
      1.0
    );
  } else if (distToCam < 1700.0) {
    float farFade = 1.0 - smoothstep(950.0, 1700.0, distToCam);
    vec4 midDet = texture(uDetailTex, q * 0.0034);
    float farGran = mix(midDet.g * 0.5 + midDet.a * 0.5, midDet.r * 0.55 + midDet.a * 0.45, clamp(morphCue.y * 0.75 + mammatusCue * 0.55, 0.0, 1.0));
    d = d - (1.0 - farGran) * 0.28 * farFade * (1.0 - smoothstep(0.0, 0.75, d)) * (1.0 - lenticularCue * 0.60);
    detailAO = mix(0.52, 1.18, mix(0.65, farGran, farFade));
  }

  return max(0.0, d) * 1.42 * uDensityScale;
}

// ============================================================================
// Layered 3D Curl-Textured Valley Mist Banks (1–2 reads, skipped in high stratosphere!)
// ============================================================================
float sampleVolumetricFogBank(vec3 wp, float distToCam, out float fogWispCue) {
  fogWispCue = 0.5;
  float effFog = uFogBankDensity * (0.40 + 0.60 * clamp(uFxMult, 0.0, 1.8));
  float stratCut = 1.0 - smoothstep(260.0, 560.0, wp.y);
  if (effFog <= 0.14 || stratCut <= 0.02 || distToCam < 14.0 || distToCam > 1100.0) return 0.0;

  float t = uFlowTime * 0.022;
  vec3 fp = wp + vec3(-t * 153.0, t * 4.2, -t * 36.0);
  fp.y -= sin(fp.x * 0.010 + fp.z * 0.006 - t * 15.0) * (9.0 + 19.0 * uFlow.w);

  float valleyWave = 0.5 + 0.5 * sin((wp.y + sin(wp.x * 0.0019 + wp.z * 0.0016) * 95.0 + 90.0) * 0.0102 * uStrataScale);
  float layerMask = smoothstep(0.28, 0.88, valleyWave);
  if (layerMask <= 0.01) return 0.0;

  vec4 fMacro = texture(uShapeTex, vec3(fp.x * 0.00054, fp.y * 0.00168, fp.z * 0.00054));
  float bankShape = fMacro.g * 0.54 + fMacro.b * 0.46;
  float bankDensity = smoothstep(0.40, 0.84, bankShape) * layerMask;
  if (bankDensity <= 0.002) return 0.0;

  fogWispCue = bankShape;
  float distEnv = smoothstep(14.0, 62.0, distToCam) * (1.0 - smoothstep(780.0, 1100.0, distToCam));
  return bankDensity * effFog * distEnv * stratCut;
}

// ============================================================================
// Lean Multi-Scale Light March toward Sun (ZERO Full-Detail Re-Evaluation!)
// - Step 0: Fast directional detail derivative for crisp cauliflower sun-facing relief
// - Steps 1..N: Lean 2-tap macro self-shadowing
// - Far Shadow: Mile-wide 2D macro weather shadow cast from distant 1.3km thunderheads!
// ============================================================================
// The local gradient needs a fresh sample at every cloud step. The longer
// light ray can be shared by nearby steps without flattening fine relief.
float microRelief(vec3 wp, float distToCam, float density) {
  if (distToCam >= 720.0) return density;
  vec3 flow = vec3(0.46, 0.09, -0.24) * (uFlowTime * 0.018);
  float freq = uTurbulenceFreq * (0.76 + 0.24 * clamp(uTurbulenceMult, 0.3, 2.2));
  vec4 tap = texture(uDetailTex, (wp + uSunDir * 10.5) * (0.0068 * freq) + flow * 0.66);
  return density * mix(0.42, 1.48, tap.r * 0.52 + tap.a * 0.48);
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

  float mistMod = 0.78 + 0.22 * texture(uShapeTex, vec3(rd.x * 2.2, rd.y * 3.8, rd.z * 2.2)).b;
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
      (rd.x * 0.84 + rd.z * 0.54) * 1.75 + sin(rd.y * 5.2 + uTime * 0.012) * 0.34 + uTime * 0.0020,
      rd.y * 3.8,
      (-rd.x * 0.54 + rd.z * 0.84) * 2.15 - uTime * 0.0012
    );
    vec4 farSample = texture(uShapeTex, cirrusCoord);
    float fineCirrus = texture(uDetailTex, cirrusCoord * 2.8).b;
    float cirrusWeight = (0.22 + 0.42 * clamp(uCirrusStreaks + uRibbonShearStrength * 0.30, 0.0, 1.5)) * clearSpaceMask;
    float cirrusStreak = smoothstep(0.44, 0.86, farSample.b * 0.60 + fineCirrus * 0.40) * smoothstep(-0.02, 0.36, up);
    vec3 cirrusCol = mix(effHorizon * 0.94, uCloudLit * 1.14, 0.68);
    sky = mix(sky, cirrusCol, clamp(cirrusStreak * cirrusWeight * (1.0 - uStormIntensity * 0.36), 0.0, 0.68));
  }

  // Distant painted NASA Juno cloud belts stretching to the horizon
  float beltUpperFade = (1.0 - smoothstep(mix(0.14, -0.01, twilightSharp), mix(0.54, 0.06, twilightSharp), up)) * (1.0 - abyssDepth * 0.72);
  if (beltUpperFade > 0.01) {
    vec4 beltSample = texture(uShapeTex, vec3(rd.x * 2.1 + uTime * 0.002, rd.y * 3.2, rd.z * 2.1));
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
    vec2 camShift = (uCameraPos.xz + uWorldOffset.xz) * 0.000045;
    vec4 floorWeather = texture(uWeatherTex, (floorProj * 0.24 + camShift) + vec2(uTime * 0.0008, 0.0));
    vec3 eddyCurl = (texture(uCurlTex, vec3(floorProj.x * 0.24 + uTime * 0.003, 0.35, floorProj.y * 0.24)).rgb - 0.5) * 1.45;
    vec2 fp = floorProj + eddyCurl.xz * 0.55;

    float curvedBands = 0.5 + 0.5 * sin(fp.y * 4.6 + floorWeather.g * 6.5 + eddyCurl.y * 2.6 - uTime * 0.03);
    float ovalEddy = smoothstep(0.56, 0.90, floorWeather.r);
    float swirlSpiral = 0.5 + 0.5 * sin(length(fp * 2.8) * 5.0 + floorWeather.g * 8.0 + eddyCurl.x * 3.8);
    float floorDetail = texture(uDetailTex, vec3(fp.x * 0.82, 0.5, fp.y * 0.82)).a;

    // In High Stratosphere, the planetary floor below is bright sunlit NASA Juno cloud tops!
    // In Deep Abyss, it turns into dark storm-indigo with faint deep geothermal amber-crimson underglow!
    vec3 litJunoFloor = mix(uCloudMid * 0.95, uCloudLit * 1.06, smoothstep(0.18, 0.85, curvedBands * 0.62 + floorWeather.b * 0.38));
    vec3 eddyTint = mix(uCloudMid * 0.86, mix(uAccentColor * 0.92, uCloudLit * 0.96, swirlSpiral), 0.35 + 0.45 * ovalEddy);
    vec3 sunlitFloor = mix(litJunoFloor, eddyTint, clamp(ovalEddy * 0.72 + floorDetail * 0.22, 0.0, 0.82));

    vec3 deepShadowFloor = mix(effAbyss * 0.90, mix(uCloudShadow * 1.15, uCloudMid * 0.46, curvedBands * floorDetail), 0.72);
    vec3 floorCol = mix(deepShadowFloor, sunlitFloor, clamp(0.32 + stratFactor * 0.68, 0.0, 1.0));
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

  float maxMarchDist = min(4600.0, raySceneDist);

  // True Vertical Altitude Stratum Factors (smooth continuous curves, zero hard transitions!)
  float stratFactor = smoothstep(340.0, 920.0, uAltitudeY);
  float abyssDepth = 1.0 - smoothstep(-1220.0, -340.0, uAltitudeY);
  float sunAltitudeAtten = mix(1.0, 0.05, abyssDepth);
  float lightningAbyssBoost = 1.0 + abyssDepth * 0.95;

  // Vary the integration locations inside the ray, never the output color.
  // An integer hash avoids a repeating texture or regular diagonal lattice.
  uvec2 pixel = uvec2(gl_FragCoord.xy);
  uint seed = pixel.x + pixel.y * 65536u;
  seed = seed * 747796405u + 2891336453u;
  uint word = ((seed >> ((seed >> 28u) + 4u)) ^ seed) * 277803737u;
  word = (word >> 22u) ^ word;
  float rayPhase = fract(float(word & 65535u) / 65536.0 + uSamplePhase);
  float auroraJitter = fract(float(word >> 16u) / 65536.0 + uSamplePhase);

  float cosTheta = dot(rd, uSunDir);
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
  float aerialStrength = (0.00013 + uHazeAmount * 0.00024) * (1.0 - twilightSkyClear * 0.78) * (1.0 + abyssDepth * 0.45);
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
  float nearCloudDensity = 0.0;

  // Fast stratospheric ray skip: if camera is high in space looking upward above cloud tops, skip empty march!
  bool skipSpaceRay = (uAltitudeY > 820.0 && rd.y > 0.02);

  float t = 0.8 + rayPhase * 2.4;
  float fineBaseStep = 7.8;
  int emptyStreak = 0;
  int farCloudSteps = 0;
  float airPhase = 0.036 + 0.28 * min(hgPhase(cosTheta, 0.78), 1.65);

  vec3 globalStormTint = vec3(0.0);
  for (int l = 0; l < 4; l++) {
    if (uLightningPos[l].w > 0.01) {
      globalStormTint += uLightningCol[l] * min(uLightningPos[l].w, 20.0) * (0.0012 * lightningAbyssBoost);
    }
  }

  for (int i = 0; i < 84; i++) {
    if (skipSpaceRay || i >= uMaxSteps || t >= maxMarchDist || transmittance < 0.018) break;

    float nearStep = mix(2.8, fineBaseStep, smoothstep(10.0, 38.0, t));
    bool isEmptyAir = (emptyStreak >= 2);
    // Tighten in-cloud step growth when grazing downward over stratospheric cloud tops -> ZERO horizontal terracing!
    float grazingTight = (stratFactor > 0.15 && rd.y < -0.02 && !isEmptyAir) ? 0.56 : 1.0;
    float farGrow = isEmptyAir
      ? (1.0 + t * 0.0024 + max(0.0, t - 620.0) * 0.0060)
      : (1.0 + t * 0.0014 * grazingTight + max(0.0, t - 1200.0) * 0.0034 * grazingTight);
    float fineStep = nearStep * farGrow;
    float stepMult = isEmptyAir ? mix(2.85, 3.65, smoothstep(3.0, 4.0, float(emptyStreak))) : 1.0;
    float stepSize = min(fineStep * stepMult, maxMarchDist - t);
    if (stepSize <= 0.2) break;

    vec3 localPos = rd * t;
    vec3 worldPos = uCameraPos + uWorldOffset + localPos;

    // Immediate high-altitude vacuum skip when ray climbs above all cloud tops (> +860m)
    if (worldPos.y > 860.0 && rd.y >= 0.0) break;

    float strataFactor = 0.5;
    float bandTintCue = 0.5;
    float detailAO = 1.0;
    float wispCue = 0.5;
    vec4 morphCue = vec4(0.0);
    vec4 weatherSample = vec4(0.5);
    bool useDetail = (t < 880.0 && !isEmptyAir);
    float density = sampleCloudDensity(
      worldPos, t, useDetail,
      strataFactor, bandTintCue, detailAO, wispCue, morphCue, weatherSample
    );

    if (t < 32.0 && density > 0.01) {
      nearCloudDensity = max(nearCloudDensity, clamp(density * 1.25 * (1.0 - t / 32.0), 0.0, 1.0));
    }

    if (t > 1800.0 && density > 0.003) {
      farCloudSteps++;
      if (farCloudSteps > 6) break;
    }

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

    float localStratThin = 1.0 - smoothstep(280.0, 520.0, worldPos.y);
    float spaceClear = (1.0 - twilightSkyClear * smoothstep(-0.02, 0.14, rd.y) * 0.99) * localStratThin;
    float ambientHaze = (0.00009 + uHazeAmount * 0.00056) * nearFade * spaceClear * (1.0 + abyssDepth * 0.55);

    float fogBank = 0.0;
    float fogWispCue = 0.5;
    if (density <= 0.003 && spaceClear > 0.10) {
      fogBank = sampleVolumetricFogBank(worldPos, t, fogWispCue) * spaceClear;
      // Distant precipitation shafts are part of the volume. Use the same
      // convective weather sample, light transport and solid-surface cutoff.
      if (uRainVeil > 0.08 && t > 84.0 && t < 1480.0) {
        float cell = smoothstep(0.40, 0.74, weatherSample.r * 0.68 + weatherSample.a * 0.32);
        float fall = worldPos.x + worldPos.y * (0.35 + 0.28 * uFlow.x) - uFlowTime * 7.5;
        float curtain = sin(fall * 0.017 + worldPos.z * 0.009 + weatherSample.g * 7.0);
        float veil = smoothstep(-0.36, 0.88, curtain) * cell * uRainVeil * spaceClear;
        veil *= smoothstep(84.0, 220.0, t) * (1.0 - smoothstep(920.0, 1480.0, t));
        fogBank += veil * 0.19;
        fogWispCue = clamp(fogWispCue + veil * 0.26, 0.0, 1.0);
      }
      if (t < 64.0 && fogBank > 0.05) {
        nearCloudDensity = max(nearCloudDensity, fogBank * 0.38 * (1.0 - t / 64.0));
      }
    }

    float inCloudExtBoost = 1.0 + smoothstep(0.18, 0.78, nearCloudDensity) * 0.34 * (1.0 - smoothstep(18.0, 95.0, t));
    float farExtAA = mix(1.0, 0.76, smoothstep(800.0, 2400.0, t));
    float sigmaT = density * (0.058 * inCloudExtBoost * farExtAA) + fogBank * 0.0062 + ambientHaze * 0.014;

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
      for (int l = 0; l < 4; l++) {
        float lInt = uLightningPos[l].w;
        if (lInt > 0.01) {
          vec3 toBolt = uLightningPos[l].xyz - localPos;
          float d2 = dot(toBolt, toBolt);
          float normInt = min(lInt, 22.0) * 0.056 * lightningAbyssBoost * mamBoltBoost;
          float coreFlash = normInt * 2.35 / (1.0 + d2 * 0.000052);
          float lantern = normInt * 0.68 / (1.0 + d2 * 0.0000088);
          lightningLight += uLightningCol[l] * (coreFlash + lantern) * (0.09 + 1.50 * smoothstep(0.015, 0.34, density));
        }
      }

      // Expanding 3D Bioluminescent Sonar Pulse illuminating volumetric smoke tendrils
      vec3 sonarLight = vec3(0.0);
      if (uSonarStrength > 0.005) {
        float distFromSonar = length(localPos - uSonarOrigin);
        float sD = (distFromSonar - uSonarRadius) / 30.0;
        float eD = (distFromSonar - (uSonarRadius - 62.0)) / 42.0;
        float shell = exp(-(sD * sD));
        float echo = exp(-(eD * eD)) * 0.28;
        vec3 sonarCol = mix(vec3(0.18, 1.24, 1.72), vec3(0.52, 0.36, 1.52), echo / max(0.001, shell + echo));
        sonarLight = sonarCol * (shell + echo) * uSonarStrength * (0.14 + 1.22 * smoothstep(0.015, 0.30, density));
      }

      bool needsShaft = cosTheta > 0.12 && t < 2100.0 && transmittance > 0.14 && sunAltitudeAtten > 0.08;
      vec3 shadow = vec3(0.0);
      if (density > 0.0022 || needsShaft) shadow = cloudShadow(worldPos, t);
      float farMacroShadow = shadow.b;
      vec3 localColor;
      if (density > 0.0022) {
        float dSunMicro = microRelief(worldPos, t, density);
        float dSunMid = shadow.g;
        float sunTau = (shadow.r + farMacroShadow * 28.0 + (t < 720.0 ? dSunMicro * 10.5 : 0.0)) * 0.050;

        // Per-sample altitude sun attenuation + Galilean Moon Eclipse umbra dimming (down to ~10%!)
        float sampleAbyss = 1.0 - smoothstep(-1180.0, -300.0, worldPos.y);
        float eclipseSunScale = mix(1.0, 0.10, eUmbra);
        float sampleSunVis = mix(1.0, 0.04, sampleAbyss) * (1.0 - uStormIntensity * 0.30) * eclipseSunScale;

        // Smoothly damp high-frequency micro-slope beyond 500m..1350m to eliminate distant stippling
        float microLod = 1.0 - smoothstep(480.0, 1380.0, t);
        float granBoost = 1.0 + morphCue.y * 0.28 + morphCue.w * 0.34;
        float microSlope = clamp((density - dSunMicro) * (2.65 * granBoost), -0.35, 1.0) * microLod;
        float macroSlope = clamp((density - dSunMid) * 1.55, -0.22, 1.0);
        float reliefBoost = clamp(0.56 + 0.60 * microSlope + 0.38 * macroSlope, 0.22, 1.82);

        // 4-Octave Chromatic Multiple Scattering (high-contrast NASA Juno / IMAX chiaroscuro!)
        // Soften optical depth gently on translucent silky lenticular wave-lenses so they gleam rather than darken!
        float effSunTau = mix(sunTau, sunTau * 0.54, clamp(morphCue.z * 0.80, 0.0, 0.80));
        float oct0 = exp(-effSunTau * 1.24);
        float oct1 = exp(-effSunTau * 0.42) * 0.44;
        float oct2 = exp(-effSunTau * 0.13) * 0.18;
        float oct3 = exp(-effSunTau * 0.038) * 0.08;

        float powder = 1.0 - 0.76 * exp(-density * 3.1);
        float powderTerm = mix(powder, 1.0, smoothstep(0.16, 0.84, cosTheta));

        // Blazing HDR silver-lining along thin sunlit cloud crests, anvil caps & gleaming lenticular disc rims!
        float rimThin = exp(-effSunTau * 0.68) * smoothstep(0.004, 0.24, density) * (0.60 + 0.74 * wispCue + 0.85 * morphCue.z);
        float silverLining = rimThin * (pow(max(1e-5, cosTheta), 10.0) * (2.65 + morphCue.z * 2.55) + morphCue.z * 0.45);

        // Multi-band NASA Juno albedo: crisp ivory/ochre/terracotta strata on curved canyon walls!
        float albedoCue = clamp(
          strataFactor * 0.42 + bandTintCue * (0.30 + 0.24 * morphCue.x) + max(0.0, microSlope) * 0.24 + wispCue * 0.08 + morphCue.z * 0.28,
          0.0,
          1.0
        );
        vec3 bandAlbedo = mix(uCloudMid, uCloudLit, smoothstep(0.24, 0.94, albedoCue));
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
          shadowAlbedo = mix(shadowAlbedo, mix(uCloudMid * 0.74, uCloudLit * 0.66, 0.44), clamp(morphCue.z * 0.68, 0.0, 0.68));
        }
        vec3 cloudAlbedo = mix(shadowAlbedo, bandAlbedo, litMix);

        // Warm-shifting chromatic internal scattering tints (cream -> rich peach/ochre/terracotta glow!)
        vec3 warmScatterCol = mix(bandAlbedo, max(uCloudMid * 1.44, uCloudLit * vec3(1.06, 0.86, 0.68)), 0.54);
        vec3 deepScatterCol = mix(uCloudMid * 1.12, uAccentColor * 1.02, 0.32);

        vec3 sunRadiance = uSunColor * sampleSunVis;
        if (ePenumbra > 0.01) {
          // Fiery burnt-copper / rose-gold eclipse penumbra tint along cloud rims straddling the umbra boundary!
          vec3 copperEclipse = vec3(1.52, 0.56, 0.22);
          sunRadiance = mix(sunRadiance, sunRadiance * copperEclipse, clamp(ePenumbra * 0.88, 0.0, 0.88));
        }
        vec3 scatteredSun = sunRadiance * (
            cloudAlbedo * (oct0 * powderTerm * reliefBoost * directPhase * 1.54)
          + warmScatterCol * (oct1 * secondPhase * 0.94)
          + deepScatterCol * (oct2 * 0.36 + oct3 * 0.16)
          + uCloudLit * silverLining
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
        // Sky light reaches the shaded folds from above, opposite the warm forward scatter.
        ambientLight += coolSkyCrevice * (1.0 - litMix) * detailAO * (1.0 - sampleAbyss) * 0.54;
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
                   + (lightningLight + sonarLight) * (0.48 + 0.52 * bandAlbedo);

        // Physical Wavelength-Tinted Optical-Depth Aerial Perspective (starts at 420m -> razor-crisp foreground!)
        float aerialDist = max(0.0, t - 420.0);
        vec3 aerialTrans = exp(-aerialBeta * aerialDist);
        vec3 aerialInScatter = horizonAerialCol * (0.72 + 0.30 * hazePhase) * (vec3(1.0) - aerialTrans);
        localColor = localColor * aerialTrans + aerialInScatter;

        float edgeAA = smoothstep(0.0022, 0.010, density);
        vec3 fringeAir = horizonAerialCol * (0.42 + 0.34 * hazePhase) + auroraBounceCol * 0.16;
        localColor = mix(fringeAir + lightningLight * 0.28 + sonarLight * 0.34, localColor, edgeAA);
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
                    + lightningLight * 0.28
                    + sonarLight * 0.34;

        if (fogBank > 0.002) {
          vec3 mistAlbedo = mix(horizonAerialCol * 0.96, mix(uCloudMid * 0.78, uCloudLit * 0.94, fogWispCue), 0.44);
          vec3 mistSun = airSunCol * sunAltitudeAtten * airEclipseScale * (0.06 + 0.38 * hgMed) * shaftShadow * (1.0 - uStormIntensity * 0.38);
          vec3 mistAmbient = mix(uAmbientBottom, uAmbientTop, 0.45 + 0.35 * fogWispCue) * (0.46 * mix(1.0, 0.22, abyssDepth) * mix(1.0, 0.32, eUmbra)) + auroraBounceCol * 0.22;
          vec3 fogBankCol = mistAlbedo * (mistSun + mistAmbient)
                          + godRay * 0.64
                          + lightningLight * 0.72
                          + sonarLight * 0.74;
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

      vec3 integScatter = localColor * stepOpacity;
      accumLight += transmittance * integScatter;
      transmittance *= stepTrans;
    }

    t += stepSize;
  }

  // Composite infinite 3D Jovian atmospheric backdrop behind clouds for sky pixels
  float skyWeight = 0.0;
  if (isSkyPixel) {
    vec3 backdrop = sampleAtmosphericBackdrop(rd, auroraJitter, frontAlign, stratFactor, abyssDepth);
    backdrop += globalStormTint;
    accumLight += transmittance * backdrop;
    skyWeight = transmittance;
    transmittance = 0.0;
  }

  float fallbackDist = isSkyPixel ? 4600.0 : raySceneDist;
  float weightedDist = (weightedDistSum + fallbackDist * skyWeight) / max(0.0001, weightSum + skyWeight);

  if (any(isnan(accumLight)) || any(isinf(accumLight))) {
    accumLight = horizonAerialCol * 0.5;
  }
  accumLight = clamp(accumLight, vec3(0.0), vec3(48.0));
  transmittance = clamp(transmittance, 0.0, 1.0);

  fragColor = vec4(accumLight, transmittance);
  // Half floats cannot distinguish distant geometry from depth 1. Store
  // exact sky coverage so filtering this channel identifies silhouette edges.
  fragMeta = vec4(clamp(weightedDist, 1.2, 4600.0), clamp(nearCloudDensity, 0.0, 1.0), isSkyPixel ? 1.0 : 0.0, 1.0);
}
`;
