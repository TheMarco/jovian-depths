// ============================================================================
// JOVIAN DEPTHS — Inside the Endless Clouds of Jupiter
// Self-Contained Single-Pass Shadertoy (Image Tab · Zero Channels Required)
//
// Features:
//   - NASA Juno domain-warped swirling planetary cloud ocean & anticyclonic
//     oval vortices (Great Red Spot spiral eddies, curled festoons & belts)
//   - Seamless infinite curved planetary cloud horizon stretching to the limb
//   - Coarse-to-fine step-back volumetric raymarching with directional-
//     derivative micro-sculpting, 3-octave chromatic multiple scattering,
//     Beer-Powder silver-lining & volumetric crepuscular god-rays
//   - Seamless 64-second 4-biome atmospheric odyssey:
//       1. Ammonia Citadels (sapphire sky, crescent Galilean moon Io, sunlit
//          ivory-ochre-rust-slate NASA Juno cloud ocean)
//       2. Rose-Gold Alpenglow (plum twilight, sandstone billows, delicate
//          22° prismatic ice halo with parhelia sundogs & sun pillar)
//       3. Great Red Cyclone (fiery terracotta vortices & localized internal
//          megavolt storm lightning glowing inside brooding thunderheads)
//       4. Cosmos Twilight & Galilean Moon Eclipse (pitch-indigo starry space,
//          shimmering emerald-violet vertical Polar Aurora curtains & blazing
//          asymmetric Diamond Ring eclipse over a dark moon with Jupitershine)
//   - Two distinct procedural 3D alien Jovian sky species (depth-sorted with
//     clouds in front AND behind them!):
//       * Colossal Aerostat Balloon Floaters (fluted translucent gas bladders,
//         glowing siphon cores & 6 wind-swept trailing ribbon tentacles)
//       * Fast Agile Sky-Glider Squadrons (smaller swept-wing bioluminescent
//         manta-darts banking rapidly across the flight corridor at ~80 m/s)
//   - Physically continuous Galilean Moon orbital eclipse transit (Approach ->
//     Partial Bite -> Diamond Ring #1 -> Totality Corona -> Diamond Ring #2 ->
//     Partial Egress -> Quiet Departure, zero abrupt pop-in/pop-out!)
//   - True Rec2020 AgX filmic HDR tone mapping + interactive 360° mouse look
//
// Controls:
//   - Hands-free: Soaring IMAX flight banking smoothly above Jupiter's decks
//   - Mouse Drag: Free 360° look-around anywhere inside Jupiter's sky
// ============================================================================

#define PI  3.14159265359
#define TAU 6.28318530718

#define CLOUD_STEPS 88

// ============================================================================
// SAFE MATH & FAST MULTI-OCTAVE 2D/3D NOISE
// ============================================================================
float safePow(float b, float e) {
    return pow(max(1e-5, b), e);
}

mat2 rot2(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

float ign(vec2 p) {
    return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

float hash13(vec3 p3) {
    p3 = fract(p3 * 0.1031);
    p3 += dot(p3, p3.zyx + 31.32);
    return fract((p3.x + p3.y) * p3.z);
}

vec3 hash33(vec3 p3) {
    p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yxz + 33.33);
    return fract((p3.xxy + p3.yxx) * p3.zyx);
}

float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash12(i);
    float b = hash12(i + vec2(1.0, 0.0));
    float c = hash12(i + vec2(0.0, 1.0));
    float d = hash12(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);

    float n000 = hash13(i);
    float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash13(i + vec3(1.0, 1.0, 1.0));

    float nx00 = mix(n000, n100, u.x);
    float nx10 = mix(n010, n110, u.x);
    float nx01 = mix(n001, n101, u.x);
    float nx11 = mix(n011, n111, u.x);
    return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
}

const mat2 OCT_ROT2 = mat2(0.80, -0.60, 0.60, 0.80);

const mat3 OCT_ROT3 = mat3(
     0.00,  0.80,  0.60,
    -0.80,  0.36, -0.48,
    -0.60, -0.48,  0.64
);

float fbm2_3(vec2 p) {
    float v = 0.54 * noise2(p);
    p = OCT_ROT2 * p * 2.05 + vec2(17.3, 9.7);
    v += 0.30 * noise2(p);
    p = OCT_ROT2 * p * 2.08 + vec2(7.1, 13.9);
    v += 0.16 * noise2(p);
    return v;
}

float fbm2_2(vec2 p) {
    float v = 0.65 * noise2(p);
    p = OCT_ROT2 * p * 2.06 + vec2(11.7, 5.3);
    v += 0.35 * noise2(p);
    return v;
}

// Fast 2-octave 3D FBM for macro shadow rays
float fbm3Fast(vec3 p) {
    float n0 = noise3(p);
    p = OCT_ROT3 * p * 2.08 + vec3(13.1, 7.7, 5.3);
    float n1 = noise3(p);
    return n0 * 0.64 + n1 * 0.36;
}

// Crisp 4-octave cauliflower cumulus detail (billow domes + turbulent seams)
float fbmCloudDetail(vec3 p) {
    float n0 = noise3(p);
    p = OCT_ROT3 * p * 2.07 + vec3(11.3, 5.7, 17.9);
    float n1 = noise3(p);
    p = OCT_ROT3 * p * 2.13 + vec3(7.1, 19.3, 3.7);
    float n2 = noise3(p);
    p = OCT_ROT3 * p * 2.18 + vec3(15.7, 2.9, 13.1);
    float n3 = noise3(p);

    float b1 = 1.0 - abs(n1 * 2.0 - 1.0);
    float b2 = 1.0 - abs(n2 * 2.0 - 1.0);
    float b3 = 1.0 - abs(n3 * 2.0 - 1.0);
    return n0 * 0.44 + b1 * 0.28 + b2 * 0.18 + b3 * 0.10;
}

// ============================================================================
// 64-SECOND 4-BIOME PLANETARY ATMOSPHERE DIRECTOR
//   0: Sunlit Ammonia Citadels   -> 1: Rose-Gold Alpenglow (22° Ice Sundogs)
//   2: Great Red Cyclone (Storm) -> 3: Cosmos Twilight + Galilean Eclipse
// ============================================================================
struct Atmosphere {
    vec3  skyZenith;
    vec3  skyMid;
    vec3  skyHorizon;
    vec3  skyAbyss;
    vec3  sunDir;
    vec3  sunColor;
    vec3  bandIvory;
    vec3  bandOchre;
    vec3  bandRust;
    vec3  bandSlate;
    vec3  cloudShadow;
    vec3  ambientTop;
    vec3  ambientBottom;
    vec3  fogColor;
    vec3  auroraA;
    vec3  auroraB;
    float sunDogAmt;
    float auroraAmt;
    float starAmt;
    float stormAmt;
    float vortexAmt;
    float eclipseAmt;     // Smooth sky/cloud darkening driven by transit coverage
    float eclipseCov;     // Analytic 0..1 solar disc coverage
    float eclipseTransit; // Smooth moon presence well before/after contact
    float eclipseSep;     // Angular separation (radians) between moon & sun centers
    vec3  eclipseDir;
    vec3  moonDir;
    float moonAmt;
    float lightningFlash;
    vec3  lightningPos;
    vec3  lightningCol;
};

float cycleWeight(float phase, float center, float halfWidth) {
    float d = abs(phase - center);
    d = min(d, 1.0 - d);
    return 1.0 - smoothstep(halfWidth * 0.52, halfWidth, d);
}

Atmosphere evalAtmosphere(float t, vec3 camPos) {
    float phase = fract(t / 64.0);

    float w0 = cycleWeight(phase, 0.125, 0.185); // Ammonia Citadels
    float w1 = cycleWeight(phase, 0.375, 0.185); // Rose-Gold Alpenglow
    float w2 = cycleWeight(phase, 0.625, 0.185); // Great Red Cyclone
    float w3 = cycleWeight(phase, 0.875, 0.185); // Cosmos Twilight + Eclipse
    float wSum = max(1e-4, w0 + w1 + w2 + w3);
    w0 /= wSum; w1 /= wSum; w2 /= wSum; w3 /= wSum;

    Atmosphere A;

    A.skyZenith =
        vec3(0.006, 0.036, 0.165) * w0 +
        vec3(0.022, 0.011, 0.056) * w1 +
        vec3(0.018, 0.022, 0.052) * w2 +
        vec3(0.001, 0.002, 0.009) * w3;

    A.skyMid =
        vec3(0.032, 0.112, 0.295) * w0 +
        vec3(0.125, 0.052, 0.112) * w1 +
        vec3(0.115, 0.042, 0.034) * w2 +
        vec3(0.003, 0.007, 0.024) * w3;

    A.skyHorizon =
        vec3(0.50, 0.34, 0.20) * w0 +
        vec3(0.58, 0.25, 0.19) * w1 +
        vec3(0.46, 0.14, 0.05) * w2 +
        vec3(0.11, 0.038, 0.028) * w3;

    A.skyAbyss =
        vec3(0.035, 0.018, 0.010) * w0 +
        vec3(0.042, 0.015, 0.022) * w1 +
        vec3(0.045, 0.010, 0.005) * w2 +
        vec3(0.006, 0.004, 0.008) * w3;

    // Rule-of-thirds upper sky elevation so sun, sundogs & eclipse sit cleanly in frame
    vec3 sun0 = normalize(vec3( 0.28, 0.21, -0.94));
    vec3 sun1 = normalize(vec3( 0.14, 0.18, -0.97));
    vec3 sun2 = normalize(vec3( 0.34, 0.20, -0.92));
    vec3 sun3 = normalize(vec3( 0.14, 0.20, -0.97));
    A.sunDir = normalize(sun0 * w0 + sun1 * w1 + sun2 * w2 + sun3 * w3);

    A.sunColor =
        vec3(1.00, 0.87, 0.68) * 2.45 * w0 +
        vec3(1.00, 0.76, 0.60) * 2.75 * w1 +
        vec3(1.00, 0.62, 0.34) * 2.55 * w2 +
        vec3(1.00, 0.74, 0.48) * 2.15 * w3;

    // Authentic NASA Juno Chemical Cloud Belts (ivory ammonia, golden ochre, terracotta rust, cool slate)
    A.bandIvory =
        vec3(0.98, 0.90, 0.76) * w0 +
        vec3(0.98, 0.80, 0.71) * w1 +
        vec3(0.92, 0.68, 0.46) * w2 +
        vec3(0.88, 0.72, 0.56) * w3;

    A.bandOchre =
        vec3(0.75, 0.43, 0.19) * w0 +
        vec3(0.73, 0.33, 0.24) * w1 +
        vec3(0.78, 0.22, 0.07) * w2 +
        vec3(0.50, 0.22, 0.12) * w3;

    A.bandRust =
        vec3(0.43, 0.17, 0.08) * w0 +
        vec3(0.42, 0.13, 0.16) * w1 +
        vec3(0.46, 0.065, 0.025) * w2 +
        vec3(0.22, 0.075, 0.065) * w3;

    A.bandSlate =
        vec3(0.18, 0.25, 0.38) * w0 +
        vec3(0.22, 0.15, 0.28) * w1 +
        vec3(0.14, 0.08, 0.11) * w2 +
        vec3(0.08, 0.12, 0.22) * w3;

    A.cloudShadow =
        vec3(0.024, 0.018, 0.024) * w0 +
        vec3(0.036, 0.014, 0.032) * w1 +
        vec3(0.032, 0.008, 0.006) * w2 +
        vec3(0.006, 0.008, 0.020) * w3;

    A.ambientTop =
        vec3(0.09, 0.21, 0.44) * w0 +
        vec3(0.20, 0.11, 0.22) * w1 +
        vec3(0.11, 0.10, 0.18) * w2 +
        vec3(0.025, 0.07, 0.18) * w3;

    A.ambientBottom =
        vec3(0.20, 0.08, 0.030) * w0 +
        vec3(0.22, 0.07, 0.075) * w1 +
        vec3(0.30, 0.055, 0.016) * w2 +
        vec3(0.11, 0.040, 0.018) * w3;

    A.fogColor =
        vec3(0.28, 0.20, 0.14) * w0 +
        vec3(0.32, 0.15, 0.14) * w1 +
        vec3(0.22, 0.075, 0.030) * w2 +
        vec3(0.024, 0.020, 0.042) * w3;

    A.auroraA = vec3(0.08, 1.00, 0.62);
    A.auroraB = vec3(0.62, 0.18, 1.00);

    A.sunDogAmt = w0 * 0.15 + w1 * 1.00 + w2 * 0.06 + w3 * 0.0;
    A.auroraAmt = smoothstep(0.05, 0.72, w3) * 1.75;
    A.starAmt   = w0 * 0.30 + w1 * 0.45 + w2 * 0.10 + w3 * 1.80;
    A.stormAmt  = w0 * 0.06 + w1 * 0.10 + w2 * 1.00 + w3 * 0.08;
    A.vortexAmt = w0 * 0.95 + w1 * 1.05 + w2 * 1.85 + w3 * 1.00;

    // Distant sunlit Crescent Galilean Moon (Io) framed cleanly in the upper-left sky!
    A.moonDir = normalize(vec3(-0.30, 0.25, -0.92));
    A.moonAmt = clamp(w0 * 1.00 + w1 * 0.85 + w2 * 0.55, 0.0, 1.0);

    // Physically Smooth Galilean Moon Orbital Eclipse Transit (Approach -> Partial Bite ->
    // Diamond Ring #1 -> Totality -> Diamond Ring #2 -> Partial Egress -> Quiet Departure!)
    float dPhase = phase - 0.875;
    dPhase -= floor(dPhase + 0.5); // Cyclic [-0.5, +0.5] -> zero discontinuity across 64s loop!
    vec3 eSide = normalize(cross(vec3(0.0, 1.0, 0.0), A.sunDir));
    vec3 eUp   = normalize(cross(A.sunDir, eSide));
    // Gentle diagonal orbital path across the solar disc (tiny vertical offset keeps limb smooth!)
    vec2 orb = vec2(dPhase * 0.90, dPhase * 0.16 - 0.0024);
    A.eclipseDir = normalize(A.sunDir + eSide * orb.x + eUp * orb.y);
    float sep = length(orb);
    A.eclipseSep = sep;

    const float SUN_RAD  = 0.0365;
    const float MOON_RAD = 0.0415;
    // Analytic smooth solar disc overlap (0.0 at 1st/4th contact -> 1.0 at full totality)
    float linCov = clamp((SUN_RAD + MOON_RAD - sep) / (2.0 * SUN_RAD), 0.0, 1.0);
    float cov = linCov * linCov * (3.0 - 2.0 * linCov);
    A.eclipseCov = cov;
    // Moon is 100% solid long before first contact & long after fourth contact, fading gently far from sun
    A.eclipseTransit = smoothstep(0.22, 0.12, sep);
    // Atmospheric darkening tracks actual solar occlusion smoothly (zero abrupt pop!)
    float approachDim = smoothstep(0.16, 0.03, sep) * 0.18;
    A.eclipseAmt = clamp(approachDim + cov * 0.82, 0.0, 1.0);

    if (A.eclipseAmt > 0.002) {
        float e = A.eclipseAmt;
        A.skyZenith  *= (1.0 - e * 0.88);
        A.skyMid     *= (1.0 - e * 0.85);
        A.skyHorizon  = mix(A.skyHorizon, vec3(0.12, 0.038, 0.024), e * 0.88);
        A.ambientTop *= (1.0 - e * 0.68);
        A.fogColor   *= (1.0 - e * 0.76);
        A.auroraAmt   = max(A.auroraAmt, e * 1.85);
        A.starAmt     = max(A.starAmt, e * 1.85);
        A.moonAmt    *= (1.0 - smoothstep(0.0, 0.35, e));
    }

    // Localized Internal Megavolt Storm Lightning (illuminates a single distant thunderhead from within!)
    float cell = floor(t * 0.85);
    float fLoc = fract(t * 0.85);
    float h = hash12(vec2(cell, 23.1));
    float trig = step(1.0 - (0.08 + A.stormAmt * 0.86), h);
    float f1 = exp(-fLoc * 10.5);
    float f2 = exp(-max(0.0, fLoc - 0.14) * 15.0) * step(0.14, fLoc) * 0.92;
    A.lightningFlash = trig * (f1 + f2) * (0.20 + A.stormAmt * 2.10);
    // Anchor inside a dramatic mid-distance storm anvil so it glows from within a brooding thunderhead!
    vec3 boltOff = vec3(
        (hash12(vec2(cell, 4.3)) - 0.5) * 320.0 + 30.0,
        -128.0 + (hash12(vec2(cell, 9.1)) - 0.5) * 50.0,
        -520.0 - hash12(vec2(cell, 15.7)) * 280.0
    );
    A.lightningPos = camPos + boltOff;
    A.lightningCol = mix(vec3(0.35, 0.82, 1.0), vec3(0.86, 0.36, 1.0), w2 * 0.58) * 14.0;

    return A;
}

// ============================================================================
// FAST COHERENT NASA JUNO SWIRLING VORTEX & PLANETARY BAND WEATHER FIELD
// (6 noise octaves total — 3.3x faster & tightly coupled eddies/ridges!)
// ============================================================================
struct WeatherSample {
    float seaHeight;   // Rolling planetary cloud ocean elevation
    float domeHeight;  // Organic convective cumulus dome rise above the sea
    float bandColor;   // Swirling multi-band chemical latitude coordinate
    float vortexEye;   // Great-Red-Spot-like oval anticyclone intensity
    float festoon;     // Turbulent cool slate-blue shear festoon troughs
};

WeatherSample sampleJunoWeather(vec2 xz, float t, float vortexAmt) {
    WeatherSample W;

    vec2 p = xz * 0.00125;

    // Anticyclonic oval storm vortices — strictly C1-continuous inside each cell (zero tile seams!)
    vec2 vGrid = p * 0.54;
    vec2 vId = floor(vGrid);
    vec2 vF = fract(vGrid) - 0.5;
    vec2 vRnd = vec2(hash12(vId + 3.1), hash12(vId + 19.7));
    vec2 vCenter = (vRnd - 0.5) * 0.24;
    vec2 dV = (vF - vCenter) * vec2(0.86, 1.38);
    float vDist = length(dV);
    float vMask = smoothstep(0.30, 0.04, vDist) * step(0.28, vRnd.x);
    float swirlAng = vMask * (2.6 + vortexAmt * 1.7) * (vRnd.y > 0.5 ? 1.0 : -1.0);
    vec2 warped = p;
    if (vMask > 0.001) {
        vec2 localRot = rot2(swirlAng) * dV;
        warped += (localRot - dV) * 0.92;
    }

    // Two-pass fluid domain warp (3 + 3 octaves = rich NASA Juno swirling curls!)
    float n1 = fbm2_3(warped * 1.28 + vec2(t * 0.011, 3.4));
    float n2 = fbm2_3(warped * 1.85 + vec2(n1 * 2.05 * vortexAmt, -n1 * 1.45 * vortexAmt) + vec2(8.7, 1.9));
    vec2 flowP = warped + vec2(n2 - 0.5, n1 - 0.5) * (1.05 + vortexAmt * 0.45);

    float zonal = 0.5 + 0.5 * sin(flowP.x * 3.8 + n2 * 4.8 + sin(flowP.y * 1.7) * 1.5);
    float fineBand = noise2(flowP * vec2(1.8, 5.2) + vec2(2.3, 11.7));

    W.bandColor = clamp(zonal * 0.68 + fineBand * 0.32, 0.0, 1.0);
    W.vortexEye = clamp(vMask * (0.62 + 0.38 * sin(vDist * 24.0 - t * 0.35)), 0.0, 1.0);
    W.festoon   = smoothstep(0.55, 0.87, 1.0 - abs(n2 * 2.0 - 1.0)) * (1.0 - vMask * 0.7);

    // Smooth billowing mountain ridges & convective dome clusters (keep concentric ripples in color only!)
    float swell = n2 * 0.62 + n1 * 0.38;
    float clusterWave = n1 * 0.54 + n2 * 0.46 + 0.14 * sin(flowP.x * 2.6 + flowP.y * 2.1);
    float cluster = smoothstep(0.45, 0.86, clusterWave);

    W.seaHeight  = -64.0 + (swell - 0.5) * 96.0 + vMask * 34.0 - W.festoon * 36.0;
    W.domeHeight = cluster * 130.0 + vMask * 26.0;
    return W;
}

// Ultra-fast 2-octave macro cloud height estimator for distant shadow taps
float sampleJunoTopFast(vec2 xz, float t, float vortexAmt) {
    vec2 p = xz * 0.00125;
    float n1 = fbm2_2(p * 1.28 + vec2(t * 0.011, 3.4));
    float n2 = fbm2_2(p * 1.85 + vec2(n1 * 1.9 * vortexAmt, -n1 * 1.3 * vortexAmt) + vec2(8.7, 1.9));
    float swell = n2 * 0.62 + n1 * 0.38;
    float cluster = smoothstep(0.45, 0.86, n1 * 0.54 + n2 * 0.46 + 0.12 * sin(p.x * 2.6 + p.y * 2.1));
    return -64.0 + (swell - 0.5) * 98.0 + cluster * 136.0;
}

// ============================================================================
// 3D VOLUMETRIC JOVIAN CLOUD FIELD (Zero Pillars, Zero UFO Discs, Pure Billows)
// ============================================================================
float evalCloudDensityFromTop(vec3 p, float wpY, float totalTop, float dist, float stormAmt, bool highDetail) {
    float depthBelowTop = totalTop - wpY;
    // Distance-softened crest feather kills ALL silhouette stippling & stepping artifacts!
    float feather = 26.0 + dist * 0.010;
    float baseShape = smoothstep(-feather, 54.0 + dist * 0.014, depthBelowTop)
                    * smoothstep(-275.0, -155.0, wpY);
    baseShape *= (1.0 - smoothstep(182.0, 224.0, wpY));

    if (baseShape < 0.025) return 0.0;

    // 3D turbulent cauliflower cumulus carving
    vec3 q = p * vec3(0.0148, 0.0190, 0.0148);
    q.xz += vec2(wpY * 0.0024, -wpY * 0.0012);
    float det = highDetail ? fbmCloudDetail(q) : fbm3Fast(q);

    float erodeAmt = 0.56;
    float carved = (baseShape - (1.0 - det) * erodeAmt) / (1.0 - erodeAmt);
    float density = smoothstep(0.0, 0.54 + dist * 0.00018, carved);

    return density * (0.044 + stormAmt * 0.012);
}

float sampleCloud(
    vec3 wp,
    vec3 camPos,
    float dist,
    float t,
    Atmosphere A,
    out float totalTopOut,
    out float heightCue,
    out float bandCue,
    out float vortexCue,
    out float festoonCue
) {
    if (wp.y > 224.0 || wp.y < -280.0) {
        totalTopOut = 0.0; heightCue = 0.5; bandCue = 0.5; vortexCue = 0.0; festoonCue = 0.0;
        return 0.0;
    }

    float camClear = smoothstep(26.0, 74.0, dist);
    if (camClear <= 0.005) {
        totalTopOut = 0.0; heightCue = 0.5; bandCue = 0.5; vortexCue = 0.0; festoonCue = 0.0;
        return 0.0;
    }

    vec3 p = wp + vec3(t * 10.5, 0.0, t * 2.0);
    vec2 shearOff = vec2(wp.y * 0.26, -wp.y * 0.12);
    WeatherSample W = sampleJunoWeather(p.xz + shearOff, t, A.vortexAmt);

    float totalTop = W.seaHeight + W.domeHeight;
    totalTopOut = totalTop;

    float relH = clamp((wp.y - (W.seaHeight - 48.0)) / max(90.0, W.domeHeight + 65.0), 0.0, 1.0);
    heightCue  = relH;
    bandCue    = clamp(W.bandColor * 0.74 + (0.5 + 0.5 * sin(wp.y * 0.042 + W.bandColor * 5.2)) * 0.26, 0.0, 1.0);
    vortexCue  = W.vortexEye;
    festoonCue = W.festoon;

    return evalCloudDensityFromTop(p, wp.y, totalTop, dist, A.stormAmt, true) * camClear;
}

// Fast macro shadow density tap along sun vector
float sampleCloudShadow(vec3 wp, float dist, float t, Atmosphere A) {
    if (wp.y > 224.0) return 0.0;
    vec3 p = wp + vec3(t * 10.5, 0.0, t * 2.0);
    vec2 shearOff = vec2(wp.y * 0.26, -wp.y * 0.12);
    float top = sampleJunoTopFast(p.xz + shearOff, t, A.vortexAmt);
    return evalCloudDensityFromTop(p, wp.y, top, dist, A.stormAmt, false);
}

// ============================================================================
// SKY DOME: STARFIELD, CRESCENT GALILEAN MOON, SHIMMERING POLAR AURORAS,
//           REFINED 22° ICE SUNDOGS & BLAZING GALILEAN MOON ECLIPSE
// ============================================================================
vec3 evalStars(vec3 rd, float starAmt) {
    if (starAmt < 0.02 || rd.y < 0.0) return vec3(0.0);
    float skyFade = smoothstep(0.02, 0.20, rd.y);
    vec3 stars = vec3(0.0);

    vec3 p1 = rd * 240.0;
    vec3 id1 = floor(p1);
    vec3 f1 = fract(p1) - 0.5;
    vec3 r1 = hash33(id1);
    float d1 = length(f1 - (r1 - 0.5) * 0.64);
    float s1 = smoothstep(0.145, 0.012, d1) * step(0.940, r1.x);
    vec3 t1 = mix(vec3(0.68, 0.85, 1.0), vec3(1.0, 0.85, 0.64), r1.y);
    stars += t1 * s1 * (1.5 + 4.0 * r1.z * r1.z);

    vec3 p2 = rd * 480.0;
    vec3 id2 = floor(p2);
    vec3 f2 = fract(p2) - 0.5;
    vec3 r2 = hash33(id2 + 31.7);
    float d2 = length(f2 - (r2 - 0.5) * 0.58);
    float s2 = smoothstep(0.135, 0.012, d2) * step(0.956, r2.x);
    stars += vec3(0.84, 0.90, 1.0) * s2 * 1.3;

    return stars * skyFade * starAmt;
}

// Crisp shimmering vertical magnetospheric Polar Aurora cathedral curtains!
vec3 evalPolarAuroras(vec3 rd, float t, Atmosphere A, float jitter) {
    if (A.auroraAmt < 0.02 || rd.y < 0.02) return vec3(0.0);
    vec3 accum = vec3(0.0);
    for (int i = 0; i < 12; i++) {
        // Sub-slice blue-noise dither eliminates all 12-layer banding -> continuous silk curtains!
        float fi = (float(i) + jitter * 0.90) / 12.0;
        // Stack altitude slices upward so vertical curtains tower visibly across the twilight sky
        float sliceY = max(0.14, rd.y + 0.11 - fi * 0.055);
        vec2 uv = rd.xz / sliceY * (0.58 + fi * 0.18);

        // Sinuous magnetic fold ribbons
        float wave1 = sin(uv.x * 2.5 + t * 0.22 + sin(uv.y * 1.4 - t * 0.15) * 1.5);
        float wave2 = cos(uv.x * 4.6 - t * 0.18 + uv.y * 1.3) * 0.32;
        float fold1 = abs(uv.y * 1.15 + (wave1 + wave2) * 0.44 + 0.42);
        float fold2 = abs(uv.y * 1.02 - wave1 * 0.46 + 1.18);

        // Tighter curtain ribbon core + gossamer atmospheric glow veil
        float rib1 = exp(-fold1 * 8.2) * 1.35 + exp(-fold1 * 2.8) * 0.24;
        float rib2 = (exp(-fold2 * 8.6) * 1.15 + exp(-fold2 * 3.0) * 0.20);

        // Shimmering vertical magnetic field-line rays dancing along the curtain folds!
        float raySeed = uv.x * 24.0 + wave1 * 4.2 + t * 0.38;
        float rays = 0.20 + 0.80 * safePow(noise2(vec2(raySeed, fi * 1.1 + t * 0.08)), 1.9);

        // Luminous emerald-green lower curtain edge rising into shimmering violet-magenta tops
        vec3 col = mix(A.auroraA, A.auroraB, smoothstep(0.14, 0.82, fi));
        float vertEnv = safePow(sin(fi * PI), 0.70) * (1.30 - fi * 0.48);
        accum += col * (rib1 + rib2) * rays * vertEnv;
    }
    float skyEnv = smoothstep(0.02, 0.13, rd.y) * (1.0 - smoothstep(0.44, 0.84, rd.y));
    return accum * (0.21 * A.auroraAmt * skyEnv);
}

// Physically-lit distant Crescent Galilean Moon (Io / Europa) hanging in Jupiter's sky
void applyCrescentMoon(inout vec3 sky, vec3 rd, Atmosphere A) {
    if (A.moonAmt < 0.02) return;
    float mDot = dot(rd, A.moonDir);
    float mAng = acos(clamp(mDot, -1.0, 1.0));
    float mRad = 0.029;
    if (mAng > mRad * 1.25) return;

    float disc = 1.0 - smoothstep(mRad - 0.0012, mRad + 0.0010, mAng);
    if (disc <= 0.001) return;

    vec3 mRight = normalize(cross(vec3(0.0, 1.0, 0.0), A.moonDir));
    vec3 mUp    = normalize(cross(A.moonDir, mRight));
    vec2 mUv    = vec2(dot(rd, mRight), dot(rd, mUp)) / mRad;
    float r2    = dot(mUv, mUv);
    float nz    = sqrt(max(0.0, 1.0 - r2));
    vec3 mNorm  = normalize(mRight * mUv.x + mUp * mUv.y - A.moonDir * nz);

    // Subtle volcanic sulfur/ice mottled albedo (Io-like warm gold & pale sulfur)
    float tex = fbm2_3(mUv * 4.2 + vec2(3.1, 7.4));
    vec3 moonAlb = mix(vec3(0.68, 0.54, 0.34), vec3(0.96, 0.88, 0.70), tex);

    // Exact directional sun crescent illumination + subtle orange Jupitershine on nightside!
    float ndl = max(0.0, dot(mNorm, A.sunDir));
    float terminator = smoothstep(0.0, 0.14, ndl) * safePow(ndl, 0.62);
    vec3 jupiterShine = vec3(0.032, 0.018, 0.010) * max(0.0, -mNorm.y * 0.6 + 0.4);
    vec3 moonLit = moonAlb * (A.sunColor * terminator * 0.68 + jupiterShine);

    // Real planetary foreground atmosphere lies in front of the moon (so unlit side blends cleanly into sky!)
    vec3 finalMoon = sky + moonLit;
    sky = mix(sky, finalMoon, disc * A.moonAmt);
}

vec3 evalSkyDome(vec3 rd, float t, Atmosphere A, float jitter) {
    float up = clamp(rd.y, 0.0, 1.0);
    float dn = clamp(-rd.y, 0.0, 1.0);

    vec3 sky = mix(A.skyHorizon, A.skyMid, smoothstep(0.0, 0.16, up));
    sky = mix(sky, A.skyZenith, smoothstep(0.10, 0.44, up));
    sky = mix(sky, A.skyAbyss, safePow(dn, 0.42));

    // Separate foreground Jovian atmosphere from deep space so the approaching moon
    // naturally sits behind daytime atmospheric scatter and darkens smoothly during transit!
    vec3 spaceBg = vec3(0.0);

    // Faint tilted Jovian gossamer ring arc gleaming delicately across the cosmic vault
    if (rd.y > 0.04) {
        float ringPlane = dot(rd, normalize(vec3(0.18, 0.90, 0.39)));
        float ringBand = exp(-ringPlane * ringPlane * 2600.0) * 0.65 + exp(-ringPlane * ringPlane * 420.0) * 0.35;
        float ringFade = smoothstep(0.06, 0.24, rd.y) * (0.25 + 0.75 * A.eclipseAmt);
        spaceBg += vec3(0.12, 0.10, 0.09) * ringBand * ringFade * 0.45;
    }

    // Crisp Starfield & Shimmering Polar Aurora Curtains (in deep space / upper magnetosphere)
    spaceBg += evalStars(rd, A.starAmt);
    spaceBg += evalPolarAuroras(rd, t, A, jitter);

    // Sweeping wind-sheared stratospheric ammonia ice cirrus filaments (in foreground atmosphere)
    if (rd.y > 0.015) {
        vec2 cUv = rd.xz / (rd.y + 0.14) * 1.35 + vec2(t * 0.016, -t * 0.004);
        float cWarp = fbm2_3(cUv * 0.72);
        float cirrus1 = smoothstep(0.50, 0.90, fbm2_3(cUv * vec2(0.75, 2.8) + vec2(cWarp * 2.1, cWarp * 0.45)));
        float cirrus2 = smoothstep(0.58, 0.92, fbm2_2(cUv * vec2(1.45, 4.6) - vec2(cWarp * 1.2, 4.2)));
        float cirrus = clamp(cirrus1 * 0.68 + cirrus2 * 0.36, 0.0, 1.0);
        float cSun = safePow(max(0.0, dot(rd, A.sunDir)), 8.0);
        vec3 cCol = mix(A.skyHorizon * 0.70, A.bandIvory * 0.74, 0.45 + 0.35 * cSun) * (1.0 - A.eclipseAmt * 0.82);
        cCol += A.sunColor * cSun * 0.16 * (1.0 - A.eclipseCov * 0.92);
        float cEnv = smoothstep(0.015, 0.16, rd.y) * (1.0 - smoothstep(0.36, 0.72, rd.y));
        sky = mix(sky, cCol, cirrus * cEnv * 0.30);
    }

    // Jovian Sun Disc, Compact Corona & 22° Prismatic Ice Sundogs
    float sunDot = dot(rd, A.sunDir);
    float sunAng = acos(clamp(sunDot, -1.0, 1.0));
    float sunCos = max(sunDot, 0.0);

    const float SUN_RAD  = 0.0365;
    const float MOON_RAD = 0.0415;

    float tightGlow = safePow(sunCos, 34.0) * 0.14 + safePow(sunCos, 220.0) * 0.82;
    float sunDisc   = 1.0 - smoothstep(SUN_RAD - 0.0018, SUN_RAD + 0.0022, sunAng);
    // Atmospheric sun glare sits IN FRONT of the distant moon (so approaching moon never punches a dark hole in bright haze!)
    sky += A.sunColor * tightGlow * (1.0 - A.eclipseCov * 0.94);
    vec3 sunVal = A.sunColor * (sunDisc * 5.8);

    // Delicate Photorealistic 22° Ice-Crystal Halo + Glowing Parhelia (Sundogs) + Sun Pillar
    if (A.sunDogAmt > 0.02 && A.eclipseAmt < 0.60) {
        float hd = sunDot - 0.927;
        float rR = exp(-((hd - 0.0036) * (hd - 0.0036)) / 0.000018);
        float gR = exp(-(hd * hd) / 0.000024);
        float bR = exp(-((hd + 0.0036) * (hd + 0.0036)) / 0.000032);
        vec3 prism = mix(vec3(gR), vec3(rR * 1.15, gR * 1.00, bR * 1.08), 0.58);
        float parhelia = 0.28 + 1.35 * exp(-abs(rd.y - A.sunDir.y) * 26.0);
        sky += prism * A.sunColor * 0.095 * A.sunDogAmt * parhelia * (1.0 - A.eclipseAmt);

        vec3 sSide = normalize(cross(vec3(0.0, 1.0, 0.0), A.sunDir));
        float hOff = abs(dot(rd - A.sunDir, sSide));
        float vOff = abs(rd.y - A.sunDir.y);
        float pillar = exp(-hOff * 78.0) * exp(-vOff * 7.5) * step(0.70, sunDot);
        sky += A.sunColor * pillar * 0.14 * A.sunDogAmt * (1.0 - A.eclipseAmt);
    }

    // Physically Continuous Galilean Moon Eclipse Transit!
    // The solid moon glides smoothly across the sun, naturally eating a sharp crescent bite,
    // blooming a blazing Diamond Ring at 2nd & 3rd contact, revealing the full solar corona
    // at totality, then gliding smoothly off the opposite limb.
    if (A.eclipseTransit > 0.002) {
        float moonDot = dot(rd, A.eclipseDir);
        float moonAng = acos(clamp(moonDot, -1.0, 1.0));
        float moonMask = 1.0 - smoothstep(MOON_RAD - 0.0014, MOON_RAD + 0.0010, moonAng);
        float occ = moonMask * A.eclipseTransit;

        // Solid rock moon blocks stars, auroras & direct solar photosphere cleanly!
        spaceBg *= (1.0 - occ);
        sunVal  *= (1.0 - occ);

        // Foreground atmospheric haze in front of moon darkens smoothly into velvet obsidian only as solar coverage climbs!
        sky *= (1.0 - occ * smoothstep(0.18, 0.92, A.eclipseCov) * 0.95);

        vec3 sideAxis = normalize(cross(vec3(0.0, 1.0, 0.0), A.eclipseDir));
        vec3 upAxis   = normalize(cross(A.eclipseDir, sideAxis));

        // Subtle warm copper Jupitershine on the dark moon's underside + razor sunlit rim during approach/egress
        if (moonMask > 0.001) {
            vec2 mUv = vec2(dot(rd - A.eclipseDir, sideAxis), dot(rd - A.eclipseDir, upAxis)) / MOON_RAD;
            float nz = sqrt(max(0.0, 1.0 - dot(mUv, mUv)));
            vec3 mNorm = normalize(sideAxis * mUv.x + upAxis * mUv.y - A.eclipseDir * nz);
            float jupShine = smoothstep(0.35, -0.95, mUv.y) * occ * smoothstep(0.15, 0.85, A.eclipseCov);
            spaceBg += vec3(0.014, 0.006, 0.003) * jupShine;
            // Delicate backlit lunar crescent edge while approaching/departing near the sun!
            float ndl = max(0.0, dot(mNorm, A.sunDir));
            float rimCres = smoothstep(0.0, 0.22, ndl) * safePow(ndl, 0.72) * occ * (1.0 - A.eclipseCov * 0.92);
            spaceBg += A.sunColor * rimCres * 0.34;
        }

        // Smooth solar corona emergence (blooms gracefully from 55% coverage -> peak at totality!)
        float coronaAmt = smoothstep(0.55, 0.98, A.eclipseCov) * A.eclipseTransit;
        if (coronaAmt > 0.002) {
            float limbD = max(0.0, moonAng - MOON_RAD);
            float rayAng = atan(dot(rd, upAxis), dot(rd, sideAxis));
            float streamers = 0.42 + 0.58 * sin(rayAng * 6.0 + 0.5) * cos(rayAng * 3.0 - 0.9);
            float eCorona = (exp(-limbD * 44.0) * 1.40 + exp(-limbD * 14.5) * 0.24) * streamers * (1.0 - moonMask);
            vec3 corCol = mix(vec3(1.0, 0.66, 0.32), vec3(0.60, 0.82, 1.0), clamp(limbD * 14.0, 0.0, 1.0));
            sunVal += corCol * eCorona * coronaAmt;
        }

        // Dual Blazing Diamond Ring (smoothly surges at 2nd contact, softens into golden chromosphere pearl
        // gliding over the narrowest limb at totality, then surges again on the opposite limb at 3rd contact!)
        float ringPeak = exp(-((A.eclipseSep - 0.013) * (A.eclipseSep - 0.013)) / 0.000115);
        float diamondAmt = ringPeak * smoothstep(0.058, 0.020, A.eclipseSep) * A.eclipseTransit;
        float chromoAmt  = smoothstep(0.68, 0.98, A.eclipseCov) * A.eclipseTransit;

        if (diamondAmt > 0.002 || chromoAmt > 0.002) {
            vec3 limbVec = A.sunDir - A.eclipseDir * dot(A.sunDir, A.eclipseDir);
            vec3 toSunLimb = normalize(limbVec + upAxis * 0.0005);
            vec3 diamondPt = normalize(A.eclipseDir + toSunLimb * MOON_RAD);
            float dAng = acos(clamp(dot(rd, diamondPt), -1.0, 1.0));

            // Keep the dark moon disc velvet obsidian-black while letting the pinpoint Diamond Ring blaze on the limb!
            float rimBloomShield = 1.0 - moonMask * 0.99;
            float pinBloomShield = 1.0 - moonMask * smoothstep(0.005, 0.018, dAng) * 0.99;
            float diamondCore = (exp(-dAng * 105.0) * 20.0 * pinBloomShield + exp(-dAng * 26.0) * 1.75 * rimBloomShield) * diamondAmt;

            float dSide = abs(dot(rd - diamondPt, sideAxis));
            float dUp   = abs(dot(rd - diamondPt, upAxis));
            float starSpikes = (exp(-dSide * 310.0) * exp(-dUp * 19.0) + exp(-dUp * 310.0) * exp(-dSide * 19.0)) * 3.4 * pinBloomShield * diamondAmt;

            float limbAlign = 0.24 + 0.76 * max(0.0, dot(normalize(rd - A.eclipseDir + upAxis * 0.0001), toSunLimb));
            float chromoRim = exp(-abs(moonAng - MOON_RAD) * 290.0) * limbAlign * max(chromoAmt * 0.75, diamondAmt);

            sunVal += vec3(1.0, 0.86, 0.56) * (diamondCore + starSpikes + chromoRim);
        }
    }

    sky += spaceBg;
    applyCrescentMoon(sky, rd, A);

    return sky + sunVal;
}

// ============================================================================
// INFINITE CURVED PLANETARY HORIZON CLOUD OCEAN (Seamless Beyond Raymarch!)
// ============================================================================
vec3 evalDistantJunoHorizon(vec3 ro, vec3 rd, float t, Atmosphere A, float cosTheta) {
    // Intersect a gentle curved planetary cloud deck stretching out to 14,000 meters
    float rayDrop = max(0.004, -rd.y);
    float dHoriz = clamp((ro.y + 42.0) / rayDrop, 2100.0, 14000.0);
    vec2 hXZ = ro.xz + rd.xz * dHoriz + vec2(t * 10.5, t * 2.0);
    WeatherSample W = sampleJunoWeather(hXZ, t, A.vortexAmt);

    vec3 bandAlb = mix(A.bandRust, A.bandOchre, smoothstep(0.16, 0.72, W.bandColor));
    bandAlb = mix(bandAlb, A.bandIvory, smoothstep(0.56, 0.94, W.bandColor) * 0.76);
    bandAlb = mix(bandAlb, A.bandSlate, W.festoon * 0.62);
    bandAlb = mix(bandAlb, mix(A.bandRust, A.bandOchre, 0.42) * 1.18, W.vortexEye * 0.72);

    float sunDim = 1.0 - A.eclipseAmt * 0.72;
    vec3 sunTint = mix(A.sunColor, vec3(1.55, 0.46, 0.12) * 2.4, A.eclipseAmt * 0.80);
    float lit = 0.24 + 0.34 * smoothstep(-60.0, 95.0, W.seaHeight + W.domeHeight) + 0.45 * safePow(max(0.0, cosTheta), 4.0);
    vec3 surfCol = bandAlb * (sunTint * lit * 0.55 * sunDim + mix(A.ambientBottom, A.ambientTop, 0.65) * 0.85);

    vec3 aerTrans = exp(-vec3(0.68, 0.90, 1.22) * (0.00044 + A.stormAmt * 0.00016) * dHoriz);
    vec3 hazeCol = mix(A.fogColor * 0.72, A.skyHorizon * 0.68, 0.46) * (1.0 - A.eclipseAmt * 0.56);
    return surfCol * aerTrans + hazeCol * (vec3(1.0) - aerTrans);
}

// ============================================================================
// JOVIAN XENOBIOLOGY: COLOSSAL AEROSTAT BALLOON FLOATERS & FAST SKY-GLIDERS
// (Bounding-sphere accelerated SDF raymarching, depth-sorted with clouds!)
// ============================================================================
float smin(float a, float b, float k) {
    float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
    return mix(b, a, h) - k * h * (1.0 - h);
}

vec2 raySphere(vec3 ro, vec3 rd, vec3 center, float r) {
    vec3 oc = ro - center;
    float b = dot(oc, rd);
    float c = dot(oc, oc) - r * r;
    float h = b * b - c;
    if (h < 0.0) return vec2(1e6, -1.0);
    h = sqrt(h);
    return vec2(max(0.0, -b - h), -b + h);
}

// Camera flight corridor center X at any world Z (anchors world-space wildlife along vista)
float corridorX(float z) {
    float tPass = -z / 34.0;
    return sin(tPass * 0.10) * 190.0 + cos(tPass * 0.052) * 105.0;
}

// --- SPECIES 1: COLOSSAL JOVIAN AEROSTAT BALLOON FLOATER ---
// Returns vec2(signedDistance, materialId: 0.0=fluted balloon dome, 1.0=biolum core & tentacles)
vec2 sdFloater(vec3 p, float t, float seed) {
    // Organic breathing pulse of the buoyant hydrogen-ammonia gas bladder
    float breath = 1.0 + 0.042 * sin(t * 1.45 + seed + p.y * 0.16);

    // 1. Sculpted fluted teardrop balloon crown (y in -2..+12)
    vec3 q = p - vec3(0.0, 4.4, 0.0);
    float taper = mix(0.58, 1.08, smoothstep(-7.5, 4.5, q.y));
    vec3 qb = vec3(q.x / (taper * breath), q.y * 0.80, q.z / (taper * breath));
    float ang = atan(q.z, q.x);
    float flutes = cos(ang * 8.0) * 0.40 * smoothstep(7.8, 1.5, abs(q.y));
    float dBell = length(qb) - 6.8 - flutes;

    // Graceful scalloped biological bell-margin skirt (smoothly tucked into the fluted balloon dome!)
    float rimR = 3.55 + 0.38 * cos(ang * 8.0) + 0.16 * sin(t * 2.1 + ang * 4.0 + seed);
    float dRim = length(vec2(length(p.xz) - rimR, p.y + 1.55)) - 0.55;
    dBell = smin(dBell, dRim, 1.95);

    // 2. Bioluminescent suspended siphon pod beneath the bell
    vec3 qc = p - vec3(0.0, -3.9, 0.0);
    float dCore = length(qc * vec3(1.15, 0.62, 1.15)) - 2.35;
    float dBody = smin(dBell, dCore, 1.25);

    // 3. Six graceful wind-swept ribbon tentacles (polar-folded for O(1) cost!)
    float below = max(0.0, -1.5 - p.y);
    vec3 pt = p;
    pt.x -= below * below * 0.015 + sin(p.y * 0.34 + t * 2.1 + seed) * (0.30 + below * 0.085);
    pt.z -= cos(p.y * 0.28 + t * 1.8 + seed * 1.7) * (0.24 + below * 0.065);

    float sector = TAU / 6.0;
    float a = atan(pt.z, pt.x);
    float idx = floor(a / sector + 0.5);
    float aFold = a - idx * sector;
    vec2 rz = vec2(cos(aFold), sin(aFold)) * length(pt.xz);

    float tFrac = clamp(below / 16.5, 0.0, 1.0);
    float tRad = mix(3.45, 1.75, tFrac) + sin(below * 0.44 + idx * 1.8 - t * 2.3) * 0.38;
    float tThick = mix(0.32, 0.085, tFrac);
    float dTent = length(vec2(length(vec2(rz.x - tRad, rz.y)), max(0.0, max(p.y + 1.4, -18.5 - p.y)))) - tThick;

    float dFinal = min(dBody, dTent);
    float matId = (dTent < dBody || p.y < -2.4) ? 1.0 : 0.0;
    return vec2(dFinal * 0.68, matId);
}

vec3 calcFloaterNormal(vec3 p, float t, float seed) {
    vec2 e = vec2(0.08, -0.08);
    return normalize(
        e.xyy * sdFloater(p + e.xyy, t, seed).x +
        e.yyx * sdFloater(p + e.yyx, t, seed).x +
        e.yxy * sdFloater(p + e.yxy, t, seed).x +
        e.xxx * sdFloater(p + e.xxx, t, seed).x
    );
}

// --- SPECIES 2: FAST SMALLER ALIEN SKY-GLIDER (Swept-Wing Manta-Dart) ---
// Local frame: -Z = nose, +Z = tail streamers, X = wingspan, Y = dorsal up
vec2 sdGlider(vec3 p, float t, float seed) {
    vec3 pb = p;
    pb.y -= sin(t * 7.8 + seed - pb.z * 0.65) * 0.08;

    // 1. Sleek fusiform alien fuselage + dorsal ridge fin
    float hullR = 0.52 * smoothstep(-3.4, -0.6, pb.z) * smoothstep(2.9, -0.3, pb.z) + 0.09;
    float dBody = length(vec3(pb.x * 1.15, pb.y * 1.45, max(0.0, abs(pb.z + 0.25) - 2.35))) - hullR;

    float dFin = length(vec3(pb.x * 4.0, max(0.0, abs(pb.y - 0.45) - 0.32), max(0.0, abs(pb.z - 0.25) - 1.05))) - 0.12;
    dBody = smin(dBody, dFin, 0.20);

    // 2. Smooth aerodynamic swept crescent manta wings (travelling flap wave from shoulder to tip!)
    float ax = abs(p.x);
    float span = clamp(ax / 4.45, 0.0, 1.0);
    float flap = sin(t * 8.2 + seed - ax * 0.72) * ax * 0.25;
    float wingZ = p.z - ax * 0.56 + 0.62;
    float chord = 1.48 * sqrt(max(0.0, 1.0 - span * span));
    vec3 pw = vec3(max(0.0, ax - 4.45), p.y - flap, max(0.0, abs(wingZ) - chord));
    float dWing = length(pw) - mix(0.15, 0.04, span);
    float dAll = smin(dBody, dWing, 0.32);

    // 3. Twin rapid-fluttering tail streamer ribbons
    float tailT = clamp((p.z - 1.7) / 3.8, 0.0, 1.0);
    float tx = 0.24 + tailT * 0.62 + sin(p.z * 1.5 - t * 11.0 + seed) * 0.14 * tailT;
    float ty = sin(p.z * 1.7 - t * 9.5 + seed) * 0.24 * tailT;
    float dTail = length(vec3(ax - tx, p.y - ty, max(0.0, max(1.7 - p.z, p.z - 5.5)))) - mix(0.10, 0.03, tailT);

    float dFinal = min(dAll, dTail);
    float matId = (dTail < dAll || span > 0.52) ? 1.0 : 0.0;
    return vec2(dFinal * 0.68, matId);
}

vec3 calcGliderNormal(vec3 p, float t, float seed) {
    vec2 e = vec2(0.045, -0.045);
    return normalize(
        e.xyy * sdGlider(p + e.xyy, t, seed).x +
        e.yyx * sdGlider(p + e.yyx, t, seed).x +
        e.yxy * sdGlider(p + e.yxy, t, seed).x +
        e.xxx * sdGlider(p + e.xxx, t, seed).x
    );
}

// Fast sweeping 3D flight spline for the 3-member Sky-Glider squadron (~80 m/s airspeed!)
vec3 evalGliderSpline(float tau, float baseCamY, int member) {
    const float PERIOD = 8.2;
    float mDelay = float(member) * 0.16;
    float ts = tau + 3.6 - mDelay;
    float cyc = floor(ts / PERIOD);
    float u = fract(ts / PERIOD);
    float dirS = (mod(cyc, 2.0) < 0.5) ? 1.0 : -1.0;

    // World Z sweeps rapidly forward ahead of the camera (~78 m/s world speed!)
    float zBase = -tau * 34.0 + mix(24.0, -370.0, u);
    float xCor = corridorX(zBase);
    float xSwoop = dirS * (mix(-115.0, 130.0, u) + sin(u * PI * 2.0) * 34.0);
    float ySwoop = -10.0 + sin(u * PI * 2.0 - 0.55) * 24.0 + (hash12(vec2(cyc, 7.3)) - 0.5) * 14.0;

    // Sleek asymmetric V-echelon offsets for the 3 nimble flyers
    vec3 formOff = vec3(0.0);
    if (member == 1) formOff = vec3(-10.5 * dirS,  4.2, 6.0);
    if (member == 2) formOff = vec3( 11.5 * dirS, -3.6, 8.5);

    return vec3(xCor + xSwoop, max(116.0, baseCamY + ySwoop), zBase) + formOff;
}

struct CreatureHit {
    bool  hit;
    float dist;
    vec3  color;
};

CreatureHit traceJovianCreatures(vec3 ro, vec3 rd, float t, float camY, Atmosphere A) {
    CreatureHit res;
    res.hit = false;
    res.dist = 1e6;
    res.color = vec3(0.0);

    float sunDim = 1.0 - A.eclipseAmt * 0.70;
    vec3 sunTint = mix(A.sunColor, vec3(1.55, 0.46, 0.12) * 2.5, A.eclipseAmt * 0.80);

    // ------------------------------------------------------------------------
    // 1. TRACE 3 COLOSSAL WORLD-SPACE AEROSTAT BALLOON FLOATERS
    // ------------------------------------------------------------------------
    const float FLOATER_SPACING = 225.0;
    float baseIdx = floor((-ro.z + 55.0) / FLOATER_SPACING);

    for (int i = 0; i < 3; i++) {
        float idx = baseIdx + float(i);
        float r1 = hash12(vec2(idx, 13.7));
        float r2 = hash12(vec2(idx, 41.3));
        float r3 = hash12(vec2(idx, 79.1));

        float baseZ = -(idx * FLOATER_SPACING + 98.0 + (r1 - 0.5) * 60.0);
        float sideSign = (mod(idx, 2.0) < 0.5) ? -1.0 : 1.0;
        float cx = corridorX(baseZ) + sideSign * (44.0 + r2 * 44.0) + sin(t * 0.16 + idx * 2.1) * 12.0;
        float localTop = sampleJunoTopFast(vec2(cx + t * 10.5, baseZ + t * 2.0), t, 1.0);
        float cy = max(118.0, localTop + 56.0) + r3 * 34.0 + sin(t * 0.52 + idx * 3.1) * 5.0;
        float cz = baseZ + sin(t * 0.11 + idx) * 10.0;

        vec3 center = vec3(cx, cy, cz);
        float sc = 0.88 + r1 * 0.42;
        vec2 sph = raySphere(ro, rd, center, 24.0 * sc);
        if (sph.y <= 0.0 || sph.x >= res.dist) continue;

        float seed = idx * 4.71;
        float marchT = max(2.0, sph.x);
        float tEnd = min(sph.y, res.dist);
        for (int s = 0; s < 36; s++) {
            vec3 lp = (ro + rd * marchT - center) / sc;
            vec2 h = sdFloater(lp, t, seed);
            if (h.x < 0.045) {
                vec3 N = calcFloaterNormal(lp, t, seed);
                float ndl = max(0.0, dot(N, A.sunDir));
                float backLit = safePow(max(0.0, dot(rd, A.sunDir)), 2.5) * (0.35 + 0.65 * (1.0 - abs(dot(N, rd))));
                float fres = safePow(1.0 - max(0.0, dot(N, -rd)), 2.8);

                // Translucent pearlescent warm-ivory balloon dome with fluted meridian stripes
                float ang = atan(lp.z, lp.x);
                float ribStripe = 0.5 + 0.5 * cos(ang * 8.0);
                vec3 domeCol = mix(A.bandOchre * 0.95, A.bandIvory * 1.08, 0.52 + 0.36 * ribStripe);
                vec3 coreCol = mix(vec3(0.95, 0.56, 0.24), vec3(0.28, 0.92, 0.82), 0.45);
                vec3 alb = mix(domeCol, coreCol, h.y);

                // Thin-membrane backlit subsurface translucency + soft specular pearl sheen
                vec3 sss = mix(vec3(1.0, 0.64, 0.32), vec3(0.45, 0.95, 0.85), h.y) * backLit * 0.85;
                vec3 amb = mix(A.ambientBottom, A.ambientTop, N.y * 0.5 + 0.5) * 0.85;
                vec3 lit = alb * (sunTint * (ndl * 0.72 + 0.14) * sunDim + amb) + sunTint * sss * sunDim;
                lit += mix(A.skyMid, A.bandIvory, 0.45) * fres * 0.42;

                // Internal bioluminescent siphon & tentacle glow (intensifies dramatically during twilight & eclipse!)
                float pulse = 0.65 + 0.35 * sin(t * 2.4 - lp.y * 0.45 + seed);
                float bioBoost = 0.48 + A.eclipseAmt * 1.35 + A.stormAmt * 0.55;
                vec3 bioCol = mix(vec3(1.0, 0.58, 0.18), vec3(0.18, 0.96, 0.84), smoothstep(-3.0, -14.0, lp.y));
                float bioMask = mix(smoothstep(2.0, -3.5, lp.y) * 0.45, 0.95, h.y);
                lit += bioCol * bioMask * pulse * bioBoost;

                // Match exact Jovian volumetric aerial perspective haze!
                vec3 aerTrans = exp(-vec3(0.68, 0.90, 1.22) * (0.00044 + A.stormAmt * 0.00016) * marchT);
                vec3 hazeCol = mix(A.fogColor * 0.72, A.skyHorizon * 0.66, 0.44) * (1.0 - A.eclipseAmt * 0.56);
                res.hit = true;
                res.dist = marchT;
                res.color = lit * aerTrans + hazeCol * (vec3(1.0) - aerTrans);
                break;
            }
            marchT += h.x * sc;
            if (marchT > tEnd) break;
        }
    }

    // ------------------------------------------------------------------------
    // 2. TRACE NIMBLE 3-FLYER SQUADRON OF FAST SMALLER SKY-GLIDERS (~80 m/s!)
    // ------------------------------------------------------------------------
    for (int m = 0; m < 3; m++) {
        vec3 p0 = evalGliderSpline(t, camY, m);
        vec2 sph = raySphere(ro, rd, p0, 7.2);
        if (sph.y <= 0.0 || sph.x >= res.dist) continue;

        // Exact physical 3D tangent + centripetal banking frame!
        vec3 pNext = evalGliderSpline(t + 0.06, camY, m);
        vec3 pPrev = evalGliderSpline(t - 0.06, camY, m);
        vec3 gFwd = normalize(pNext - p0);
        vec3 gRight = normalize(cross(gFwd, vec3(0.0, 1.0, 0.0)));
        vec3 gUp = normalize(cross(gRight, gFwd));
        vec3 accel = (pNext - 2.0 * p0 + pPrev) / 0.0036;
        float bankAng = clamp(-dot(accel, gRight) * 0.022, -0.78, 0.78);
        vec3 br = gRight * cos(bankAng) + gUp * sin(bankAng);
        gUp = normalize(cross(br, gFwd));
        gRight = br;

        float seed = float(m) * 2.37;
        float marchT = max(2.0, sph.x);
        float tEnd = min(sph.y, res.dist);
        for (int s = 0; s < 32; s++) {
            vec3 dW = ro + rd * marchT - p0;
            vec3 lp = vec3(dot(dW, gRight), dot(dW, gUp), -dot(dW, gFwd));
            vec2 h = sdGlider(lp, t, seed);
            if (h.x < 0.028) {
                vec3 Nloc = calcGliderNormal(lp, t, seed);
                vec3 N = normalize(gRight * Nloc.x + gUp * Nloc.y - gFwd * Nloc.z);

                float ndl = max(0.0, dot(N, A.sunDir));
                float spec = safePow(max(0.0, dot(reflect(-A.sunDir, N), -rd)), 18.0);
                float fres = safePow(1.0 - max(0.0, dot(N, -rd)), 2.6);
                float wingSSS = safePow(max(0.0, dot(rd, A.sunDir)), 2.5) * h.y;

                // Iridescent alien slate-teal carapace + translucent glowing aquamarine wingtips & streamers!
                vec3 carapace = mix(vec3(0.10, 0.22, 0.30), vec3(0.76, 0.88, 0.92), smoothstep(-0.2, 0.6, Nloc.y));
                vec3 membrane = mix(vec3(0.22, 0.68, 0.78), vec3(0.95, 0.74, 0.45), 0.35);
                vec3 alb = mix(carapace, membrane, h.y);

                vec3 amb = mix(A.ambientBottom, A.ambientTop, N.y * 0.5 + 0.5) * 0.90;
                vec3 lit = alb * (sunTint * (ndl * 0.80 + 0.16) * sunDim + amb);
                lit += sunTint * (spec * 0.55 + wingSSS * vec3(0.45, 0.95, 1.0) * 0.90) * sunDim;
                lit += vec3(0.32, 0.88, 1.0) * fres * 0.52;

                // Bioluminescent electric cyan flank chevrons & trailing tail-ribbon glow!
                float chevron = smoothstep(0.45, 0.85, sin(lp.z * 3.8 - t * 6.0 + seed)) * smoothstep(0.15, 0.65, abs(lp.x));
                float bioBoost = 0.65 + A.eclipseAmt * 1.65 + A.stormAmt * 0.65;
                float bioMask = clamp(h.y * 0.75 + chevron * 0.65, 0.0, 1.0);
                lit += vec3(0.16, 0.94, 1.0) * bioMask * bioBoost;

                // Exact Jovian atmospheric haze
                vec3 aerTrans = exp(-vec3(0.68, 0.90, 1.22) * (0.00044 + A.stormAmt * 0.00016) * marchT);
                vec3 hazeCol = mix(A.fogColor * 0.72, A.skyHorizon * 0.66, 0.44) * (1.0 - A.eclipseAmt * 0.56);
                res.hit = true;
                res.dist = marchT;
                res.color = lit * aerTrans + hazeCol * (vec3(1.0) - aerTrans);
                break;
            }
            marchT += h.x;
            if (marchT > tEnd) break;
        }
    }

    return res;
}

// ============================================================================
// VOLUMETRIC PHASE & TRUE REC2020 AgX FILMIC HDR TONE MAPPING
// ============================================================================
float hgPhase(float cosTheta, float g) {
    float g2 = g * g;
    float denom = max(1e-4, 1.0 + g2 - 2.0 * g * cosTheta);
    return (1.0 - g2) / (4.0 * PI * denom * sqrt(denom));
}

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
    vec3(0.85662715, 0.13731897, 0.11189821),
    vec3(0.09512124, 0.76124199, 0.07679942),
    vec3(0.04825161, 0.10143904, 0.81130237)
);
const mat3 AGX_OUTSET = mat3(
    vec3( 1.12710058, -0.14132976, -0.14132976),
    vec3(-0.11060664,  1.15782370, -0.11060664),
    vec3(-0.01649394, -0.01649394,  1.25193641)
);

vec3 agxContrast(vec3 x) {
    vec3 x2 = x * x;
    vec3 x4 = x2 * x2;
    return + 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4
           - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}

vec3 agxToneMap(vec3 val) {
    val = max(val, vec3(0.0));
    val = LINEAR_SRGB_TO_REC2020 * val;
    val = AGX_INSET * val;
    val = max(val, vec3(1e-10));
    val = (log2(val) - (-12.47393)) / (4.026069 - (-12.47393));
    val = clamp(val, 0.0, 1.0);
    val = agxContrast(val);
    vec3 luma = vec3(dot(val, vec3(0.2126, 0.7152, 0.0722)));
    val = pow(max(val, vec3(1e-6)), vec3(1.13));
    val = mix(luma, val, 1.24);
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

// ============================================================================
// MAIN IMAGE ENTRYPOINT
// ============================================================================
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
    float t = iTime;

    // 1. Terrain-Aware Soaring IMAX Camera (guaranteed clear air above Jupiter's boiling cloud sea!)
    float camZ = -t * 34.0;
    float camX = sin(t * 0.10) * 190.0 + cos(t * 0.052) * 105.0;

    WeatherSample Wcam = sampleJunoWeather(vec2(camX + t * 10.5, camZ + t * 2.0), t, 1.0);
    WeatherSample Wfwd = sampleJunoWeather(vec2(camX + 20.0 + t * 10.5, camZ - 120.0 + t * 2.0), t, 1.0);
    float safeFloor = max(Wcam.seaHeight + Wcam.domeHeight, Wfwd.seaHeight + Wfwd.domeHeight * 0.85);
    float camY = max(124.0, safeFloor + 64.0) + sin(t * 0.14 + 0.4) * 14.0;
    vec3 ro = vec3(camX, camY, camZ);

    // Panoramic vista framing: lower 52% infinite Juno cloud sea, upper 48% sky, moons, auroras & eclipse
    float lookZ = camZ - 360.0;
    vec3 target = vec3(
        camX + 38.0 + sin(t * 0.09) * 44.0,
        camY - 14.0 + sin(t * 0.08) * 10.0,
        lookZ
    );

    vec3 fwd = normalize(target - ro);
    vec3 right = normalize(cross(fwd, vec3(0.0, 1.0, 0.0)));
    vec3 up = normalize(cross(right, fwd));

    // Gentle aerodynamic banking roll
    float bank = cos(t * 0.10) * -0.064;
    vec3 rBank = right * cos(bank) + up * sin(bank);
    up = normalize(cross(rBank, fwd));
    right = rBank;

    // Interactive 360° Mouse Look when dragging on Shadertoy
    if (iMouse.z > 0.0) {
        vec2 m = (iMouse.xy / iResolution.xy - 0.5) * vec2(TAU * 0.90, PI * 0.78);
        vec3 mDir = vec3(sin(m.x) * cos(m.y), sin(m.y), -cos(m.x) * cos(m.y));
        vec3 baseF = normalize(target - ro);
        vec3 baseR = normalize(cross(baseF, vec3(0.0, 1.0, 0.0)));
        vec3 baseU = normalize(cross(baseR, baseF));
        fwd = normalize(baseR * mDir.x + baseU * mDir.y - baseF * mDir.z);
        right = normalize(cross(fwd, vec3(0.0, 1.0, 0.0)));
        up = normalize(cross(right, fwd));
    }

    vec3 rd = normalize(fwd * 1.15 + right * uv.x + up * uv.y);

    // 2. Evaluate Current Planetary Biome, Eclipse & Localized Storm Lightning
    Atmosphere A = evalAtmosphere(t, ro);

    // 2b. Trace Depth-Sorted Alien Jovian Sky Wildlife (Balloon Floaters + Fast Sky-Gliders)
    CreatureHit creature = traceJovianCreatures(ro, rd, t, camY, A);

    // 3. Coarse-to-Fine Volumetric Jovian Cloud Raymarch (Stops cleanly at creature depth!)
    float cosTheta = dot(rd, A.sunDir);
    float phaseFwd = hgPhase(cosTheta, 0.76);
    float phaseBack = hgPhase(cosTheta, -0.26);
    float phase = mix(phaseBack, phaseFwd, 0.62);
    float sunDim = 1.0 - A.eclipseAmt * 0.70;

    vec3 cloudAccum = vec3(0.0);
    float transmittance = 1.0;
    float godRayAccum = 0.0;

    float jitter = ign(fragCoord + vec2(fract(t * 5.71) * 29.0));
    float dist = 20.0 + jitter * 2.4;
    float maxDist = creature.hit ? min(2500.0, creature.dist) : 2500.0;

    // Analytic upper-slab fast-forward if camera starts above the cloud ceiling looking down
    if (ro.y > 224.0 && rd.y < -0.001) {
        dist = max(dist, (222.0 - ro.y) / rd.y);
    }

    int fineCooldown = 0;
    float prevStep = 0.0;

    for (int i = 0; i < CLOUD_STEPS; i++) {
        if (dist >= maxDist || transmittance < 0.012) break;

        float baseStep = 2.6 + dist * 0.014;
        vec3 wp = ro + rd * dist;

        // Instant sky exit once ray clears above the cloud ceiling
        if (wp.y > 226.0 && rd.y > 0.0) break;

        float topH, hCue, bCue, vCue, fCue;
        float dens = sampleCloud(wp, ro, dist, t, A, topH, hCue, bCue, vCue, fCue);

        if (dens > 0.0004) {
            // Coarse-to-fine step-back with fine cooldown: ZERO oscillation, ZERO silhouette stippling!
            if (prevStep > baseStep * 1.25) {
                dist -= prevStep * (0.68 + jitter * 0.24);
                fineCooldown = 5;
                prevStep = 0.0;
                continue;
            }
            fineCooldown = 3;

            // Ultra-fast directional derivative micro-sculpting (reuses local topH!) + 2 macro shadow taps
            vec3 pNear = wp + A.sunDir * 9.0 + vec3(t * 10.5, 0.0, t * 2.0);
            float dNear = evalCloudDensityFromTop(pNear, wp.y + A.sunDir.y * 9.0, topH, dist, A.stormAmt, false);
            float dMid  = sampleCloudShadow(wp + A.sunDir * 36.0, dist, t, A);
            float dFar  = sampleCloudShadow(wp + A.sunDir * 105.0, dist, t, A);

            // Crisp micro-billow relief slope toward the Jovian sun
            float microSlope = clamp((dens - dNear) * 24.0 + 0.38, 0.0, 1.45);
            float sunOD = dNear * 18.0 + dMid * 42.0 + dFar * 96.0;

            // Chromatic 3-Octave Multiple Scattering (warm amber-copper internal cloud glow!)
            vec3 scatter =
                exp(-sunOD * vec3(0.85, 1.08, 1.42)) * 0.62 +
                exp(-sunOD * vec3(0.28, 0.44, 0.72)) * 0.28 +
                exp(-sunOD * vec3(0.08, 0.14, 0.26)) * 0.10;

            // Beer-Powder silver-lining rim accent
            float powder = 1.0 - exp(-dens * baseStep * 20.0);
            float silverRim = mix(0.45, 0.55 + powder * 1.40, smoothstep(0.05, 0.88, cosTheta));

            // Multi-Band NASA Juno Chemical Cloud Palette
            vec3 bandAlb = mix(A.bandRust, A.bandOchre, smoothstep(0.16, 0.72, bCue));
            bandAlb = mix(bandAlb, A.bandIvory, smoothstep(0.56, 0.94, bCue) * 0.78);
            bandAlb = mix(bandAlb, A.bandSlate, fCue * 0.65);
            bandAlb = mix(bandAlb, mix(A.bandRust, A.bandOchre, 0.40) * 1.18, vCue * 0.74);
            vec3 albedo = mix(bandAlb, A.bandIvory, smoothstep(0.46, 0.92, hCue) * 0.64);

            // Direct sunlit illumination (turns dramatic copper-orange penumbra during eclipse!)
            vec3 sunTint = mix(A.sunColor, vec3(1.55, 0.46, 0.12) * 2.5, A.eclipseAmt * 0.80);
            vec3 directLit = sunTint * scatter * (0.26 * microSlope + phase * 3.85 * silverRim) * sunDim;

            // Velvety Chiaroscuro Crevice Shadows + Cool Zenith Fill + Fiery Lower Deck Bounce
            float creviceAO = 0.18 + 0.82 * smoothstep(0.04, 0.88, hCue);
            float shadowFill = 0.26 + 0.74 * exp(-sunOD * 0.38);
            vec3 skyAmb = mix(A.ambientBottom, A.ambientTop, hCue) * creviceAO * shadowFill;
            skyAmb = mix(A.cloudShadow, skyAmb, 0.84);

            // Emerald-violet polar aurora kissing twilight cloud tops!
            if (A.auroraAmt > 0.02) {
                skyAmb += mix(A.auroraA, A.auroraB, 0.28) * (0.13 * A.auroraAmt * hCue * creviceAO);
            }

            // Localized Internal Megavolt Storm Lightning (tightly focused electric storm core!)
            vec3 boltLit = vec3(0.0);
            if (A.lightningFlash > 0.02) {
                float dBolt = length(wp - A.lightningPos);
                float atten = exp(-dBolt * 0.0115) / (1.0 + dBolt * dBolt * 0.000045);
                float coreMask = smoothstep(0.003, 0.030, dens) * (0.35 + 0.65 * exp(-sunOD * 0.35));
                boltLit = mix(albedo, vec3(1.0), 0.42) * A.lightningCol * A.lightningFlash * atten * coreMask;
            }

            // Wavelength-tinted Jovian aerial perspective
            vec3 aerTrans = exp(-vec3(0.68, 0.90, 1.22) * (0.00044 + A.stormAmt * 0.00016) * dist);
            vec3 stepCol = albedo * (directLit + skyAmb) + boltLit;
            vec3 hazeCol = mix(A.fogColor * 0.72, A.skyHorizon * 0.66, 0.44) * (1.0 - A.eclipseAmt * 0.56);
            stepCol = stepCol * aerTrans + hazeCol * (vec3(1.0) - aerTrans);

            float alpha = 1.0 - exp(-dens * baseStep * 1.44);
            cloudAccum += transmittance * stepCol * alpha;
            transmittance *= (1.0 - alpha);

            prevStep = baseStep;
            dist += baseStep;
        } else {
            if (cosTheta > 0.55 && dist < 580.0 && A.eclipseAmt < 0.82) {
                float shaft = safePow(max(0.0, cosTheta), 16.0) * 0.00014 * baseStep;
                godRayAccum += shaft * transmittance * sunDim;
            }
            if (fineCooldown > 0) {
                fineCooldown--;
                prevStep = baseStep;
                dist += baseStep;
            } else {
                float skipStep = baseStep * 2.35;
                prevStep = skipStep;
                dist += skipStep;
            }
        }
    }

    // 4. Composite Depth-Sorted Alien Wildlife, Deep Sky Vault & Infinite Cloud Horizon!
    vec3 bgCol;
    if (creature.hit) {
        bgCol = creature.color;
    } else {
        bgCol = evalSkyDome(rd, t, A, jitter);
        if (rd.y < 0.015 && transmittance > 0.008) {
            vec3 horizonDeck = evalDistantJunoHorizon(ro, rd, t, A, cosTheta);
            float deckBlend = smoothstep(0.012, -0.028, rd.y);
            bgCol = mix(bgCol, horizonDeck, deckBlend);
        }
    }

    vec3 finalHdr = cloudAccum + transmittance * bgCol;
    finalHdr += A.sunColor * godRayAccum * (0.65 + A.sunDogAmt * 0.35);

    // 5. True Rec2020 AgX Filmic HDR Tone Mapping + Photographic Vignette + Dither
    float exposure = 1.22 / (1.0 + A.lightningFlash * 0.10);
    vec3 mapped = agxToneMap(finalHdr * exposure);

    vec2 vigUv = fragCoord / iResolution.xy - 0.5;
    float vig = 1.0 - smoothstep(0.32, 1.18, dot(vigUv, vigUv) * 1.45) * 0.25;
    mapped *= vig;

    vec3 srgb = linearToSrgb(mapped);
    srgb += (ign(fragCoord) - 0.5) * (1.5 / 255.0);

    fragColor = vec4(clamp(srgb, 0.0, 1.0), 1.0);
}
