import * as THREE from 'three';

/**
 * 11 Radically Distinct Jovian Atmospheric Biomes calibrated for Linear-HDR + Rec2020 AgX Tone Mapping.
 * V6 Hardcore "Blow People's Minds" Upgrade:
 * - Adds Biome 10: `COSMOS TWILIGHT CANYON` (direct homage to Cosmos Jupiter: pitch-black starry
 *   space vault overhead, blazing golden-ivory wind-striated vapor cliffs, boiling warm ochre
 *   cumulus floor, rising backlit smoke plumes!).
 * - Enriches ALL 11 biomes (`0..10`) with multi-type 3D cloud architectural mix ratios:
 *     `canyonWallStrength`  (colossal sweeping curved striated vapor cliffs)
 *     `castleTowerStrength` (monumental hyper-granular vertical cauliflower cumulonimbus castles)
 *     `ribbonShearStrength` (long wind-sheared diagonal dark/silver stratus ribbons & cirrus arcs)
 *     `starFieldStrength`   (multi-size high-altitude starry space vault intensity)
 * - Exposes `BiomeDirector.current.weights` (`Float32Array(11)`, sum = 1.0), gradual ~6.8s S-curve
 *   transitions, and approaching-horizon atmospheric front tinting.
 */
export const BIOMES = [
  {
    id: 0,
    name: 'AMMONIA CITADELS',
    subtitle: 'Sunlit Upper Deck · Castles, Ribbons & Cloud Sea',
    skyZenith: new THREE.Color(0x104c9e).multiplyScalar(1.32),
    skyHorizon: new THREE.Color(0xe6be84).multiplyScalar(0.98),
    skyAbyss: new THREE.Color(0x1c0f09).multiplyScalar(0.88),
    sunColor: new THREE.Color(0xffe19e).multiplyScalar(3.85),
    sunDir: new THREE.Vector3(0.36, 0.36, -0.86).normalize(),
    cloudLit: new THREE.Color(0xfff0d4),
    cloudMid: new THREE.Color(0xb26c3b),
    cloudShadow: new THREE.Color(0x281812),
    ambientTop: new THREE.Color(0x5da4ec).multiplyScalar(0.86),
    ambientBottom: new THREE.Color(0x6e3a1c).multiplyScalar(0.68),
    fogColor: new THREE.Color(0x886748).multiplyScalar(0.64),
    lightningColor: new THREE.Color(0x9ce0ff).multiplyScalar(1.25),
    auroraColorA: new THREE.Color(0x28e8c8),
    auroraColorB: new THREE.Color(0x7c5cff),
    accentColor: new THREE.Color(0xffd28c),
    densityScale: 1.06,
    strataScale: 0.96,
    vortexStrength: 0.48,
    hazeAmount: 0.16,
    fogBankDensity: 0.72,
    stormChance: 0.20,
    biolumBoost: 1.08,
    moonVisibility: 1.0,
    billowSharpness: 1.32,
    wispCurl: 0.96,
    cirrusStreaks: 0.44,
    cavernOpenness: 0.78,
    turbulenceFreq: 1.05,
    auroraStrength: 0.0,
    sunDogHalo: 0.08,
    iridescence: 0.24,
    diamondRain: 0.0,
    rainDensity: 0.04,
    spriteStorm: 0.05,
    canyonWallStrength: 0.92,
    castleTowerStrength: 1.42,
    ribbonShearStrength: 1.18,
    starFieldStrength: 0.14,
    pressureBase: 3.4,
    tempBase: 172,
    windBase: 310,
  },
  {
    id: 1,
    name: 'GREAT RED CYCLONE',
    subtitle: 'Anticyclonic Amphitheater · Banded Vortex Cliffs',
    skyZenith: new THREE.Color(0x195096).multiplyScalar(1.24),
    skyHorizon: new THREE.Color(0xd98448).multiplyScalar(0.92),
    skyAbyss: new THREE.Color(0x1a0602).multiplyScalar(0.85),
    sunColor: new THREE.Color(0xffd89c).multiplyScalar(4.25),
    sunDir: new THREE.Vector3(0.48, 0.34, -0.81).normalize(),
    cloudLit: new THREE.Color(0xffedd0),
    cloudMid: new THREE.Color(0xb0481e),
    cloudShadow: new THREE.Color(0x1e0804),
    ambientTop: new THREE.Color(0x669ed4).multiplyScalar(0.76),
    ambientBottom: new THREE.Color(0x6e200a).multiplyScalar(0.62),
    fogColor: new THREE.Color(0x5a2b16).multiplyScalar(0.46),
    lightningColor: new THREE.Color(0xffb85c).multiplyScalar(1.55),
    auroraColorA: new THREE.Color(0xff7738),
    auroraColorB: new THREE.Color(0xd92652),
    accentColor: new THREE.Color(0xe65c22),
    densityScale: 1.22,
    strataScale: 1.44,
    vortexStrength: 2.35,
    hazeAmount: 0.10,
    fogBankDensity: 0.48,
    stormChance: 0.52,
    biolumBoost: 1.22,
    moonVisibility: 0.32,
    billowSharpness: 1.24,
    wispCurl: 1.42,
    cirrusStreaks: 0.62,
    cavernOpenness: 0.76,
    turbulenceFreq: 1.40,
    auroraStrength: 0.0,
    sunDogHalo: 0.08,
    iridescence: 0.12,
    diamondRain: 0.0,
    rainDensity: 0.32,
    spriteStorm: 0.45,
    canyonWallStrength: 1.72,
    castleTowerStrength: 0.96,
    ribbonShearStrength: 1.22,
    starFieldStrength: 0.06,
    pressureBase: 9.6,
    tempBase: 228,
    windBase: 740,
  },
  {
    id: 2,
    name: 'ROSE-GOLD ALPENGLOW',
    subtitle: 'Sulfur Sunset · Silver-Lined Cathedral Cliffs',
    skyZenith: new THREE.Color(0x36143e).multiplyScalar(1.04),
    skyHorizon: new THREE.Color(0xf28c7c).multiplyScalar(1.02),
    skyAbyss: new THREE.Color(0x180614).multiplyScalar(0.88),
    sunColor: new THREE.Color(0xffead8).multiplyScalar(4.5),
    sunDir: new THREE.Vector3(0.16, 0.32, -0.93).normalize(),
    cloudLit: new THREE.Color(0xffebe0),
    cloudMid: new THREE.Color(0xb85272),
    cloudShadow: new THREE.Color(0x2c0e24),
    ambientTop: new THREE.Color(0xe694ac).multiplyScalar(0.86),
    ambientBottom: new THREE.Color(0x742544).multiplyScalar(0.78),
    fogColor: new THREE.Color(0x964c62).multiplyScalar(0.66),
    lightningColor: new THREE.Color(0xffb4f2).multiplyScalar(1.40),
    auroraColorA: new THREE.Color(0xff80c4),
    auroraColorB: new THREE.Color(0xffd088),
    accentColor: new THREE.Color(0xffa0bd),
    densityScale: 1.10,
    strataScale: 0.84,
    vortexStrength: 0.62,
    hazeAmount: 0.28,
    fogBankDensity: 1.02,
    stormChance: 0.28,
    biolumBoost: 1.42,
    moonVisibility: 0.55,
    billowSharpness: 1.36,
    wispCurl: 1.08,
    cirrusStreaks: 0.44,
    cavernOpenness: 0.74,
    turbulenceFreq: 1.06,
    auroraStrength: 0.06,
    sunDogHalo: 0.58,
    iridescence: 0.96,
    diamondRain: 0.08,
    rainDensity: 0.05,
    spriteStorm: 0.10,
    canyonWallStrength: 1.16,
    castleTowerStrength: 1.36,
    ribbonShearStrength: 0.98,
    starFieldStrength: 0.30,
    pressureBase: 11.2,
    tempBase: 234,
    windBase: 360,
  },
  {
    id: 3,
    name: 'TURQUOISE ICE STRATOSPHERE',
    subtitle: 'Frozen Cirrus Deck · 22° Sun-Dog Halo',
    skyZenith: new THREE.Color(0x084e8c).multiplyScalar(1.42),
    skyHorizon: new THREE.Color(0x8be8f5).multiplyScalar(1.04),
    skyAbyss: new THREE.Color(0x051c30).multiplyScalar(0.92),
    sunColor: new THREE.Color(0xe8fbff).multiplyScalar(4.25),
    sunDir: new THREE.Vector3(0.24, 0.36, -0.90).normalize(),
    cloudLit: new THREE.Color(0xf6feff),
    cloudMid: new THREE.Color(0x4eb4cc),
    cloudShadow: new THREE.Color(0x12324c),
    ambientTop: new THREE.Color(0x7be0fa).multiplyScalar(1.02),
    ambientBottom: new THREE.Color(0x245e7d).multiplyScalar(0.80),
    fogColor: new THREE.Color(0x52a2be).multiplyScalar(0.60),
    lightningColor: new THREE.Color(0xb8f8ff).multiplyScalar(1.45),
    auroraColorA: new THREE.Color(0x38ffe8),
    auroraColorB: new THREE.Color(0x64a8ff),
    accentColor: new THREE.Color(0x6ef2ff),
    densityScale: 0.64,
    strataScale: 1.62,
    vortexStrength: 0.55,
    hazeAmount: 0.12,
    fogBankDensity: 0.48,
    stormChance: 0.12,
    biolumBoost: 1.30,
    moonVisibility: 0.96,
    billowSharpness: 0.28,
    wispCurl: 1.38,
    cirrusStreaks: 1.55,
    cavernOpenness: 0.94,
    turbulenceFreq: 1.12,
    auroraStrength: 0.22,
    sunDogHalo: 1.45,
    iridescence: 1.30,
    diamondRain: 0.55,
    rainDensity: 0.0,
    spriteStorm: 0.08,
    canyonWallStrength: 0.36,
    castleTowerStrength: 0.32,
    ribbonShearStrength: 1.46,
    starFieldStrength: 0.48,
    pressureBase: 1.1,
    tempBase: 118,
    windBase: 615,
  },
  {
    id: 4,
    name: 'SULFUR AURORA BELT',
    subtitle: 'Polar Magnetosphere · 3D Emerald & UV Curtains',
    skyZenith: new THREE.Color(0x020512).multiplyScalar(0.70),
    skyHorizon: new THREE.Color(0x092434).multiplyScalar(0.76),
    skyAbyss: new THREE.Color(0x02050e).multiplyScalar(0.82),
    sunColor: new THREE.Color(0x6ec4de).multiplyScalar(0.85),
    sunDir: new THREE.Vector3(-0.42, 0.24, -0.87).normalize(),
    cloudLit: new THREE.Color(0x78cfd4),
    cloudMid: new THREE.Color(0x163d4f),
    cloudShadow: new THREE.Color(0x050d1c),
    ambientTop: new THREE.Color(0x1bb892).multiplyScalar(0.72),
    ambientBottom: new THREE.Color(0x281452).multiplyScalar(0.74),
    fogColor: new THREE.Color(0x0b2232).multiplyScalar(0.64),
    lightningColor: new THREE.Color(0x4affc8).multiplyScalar(1.65),
    auroraColorA: new THREE.Color(0x06ff9e),
    auroraColorB: new THREE.Color(0x8e24ff),
    accentColor: new THREE.Color(0x24ffbe),
    densityScale: 0.80,
    strataScale: 1.22,
    vortexStrength: 0.72,
    hazeAmount: 0.16,
    fogBankDensity: 0.70,
    stormChance: 0.34,
    biolumBoost: 2.30,
    moonVisibility: 0.88,
    billowSharpness: 0.74,
    wispCurl: 1.24,
    cirrusStreaks: 0.42,
    cavernOpenness: 0.90,
    turbulenceFreq: 1.05,
    auroraStrength: 1.35,
    sunDogHalo: 0.0,
    iridescence: 0.42,
    diamondRain: 0.18,
    rainDensity: 0.08,
    spriteStorm: 0.32,
    canyonWallStrength: 0.82,
    castleTowerStrength: 0.68,
    ribbonShearStrength: 0.72,
    starFieldStrength: 1.25,
    pressureBase: 5.2,
    tempBase: 146,
    windBase: 410,
  },
  {
    id: 5,
    name: 'AMBER ABYSSAL SOUP',
    subtitle: 'Hydrosulfide Ocean · Golden Crepuscular Shafts',
    skyZenith: new THREE.Color(0x6b3506).multiplyScalar(1.10),
    skyHorizon: new THREE.Color(0xde8216).multiplyScalar(1.06),
    skyAbyss: new THREE.Color(0x1a0801).multiplyScalar(0.90),
    sunColor: new THREE.Color(0xffc048).multiplyScalar(4.2),
    sunDir: new THREE.Vector3(0.24, 0.50, -0.83).normalize(),
    cloudLit: new THREE.Color(0xffcf66),
    cloudMid: new THREE.Color(0x9e4b0a),
    cloudShadow: new THREE.Color(0x260d02),
    ambientTop: new THREE.Color(0xd98722).multiplyScalar(0.98),
    ambientBottom: new THREE.Color(0x692905).multiplyScalar(0.84),
    fogColor: new THREE.Color(0x9e5610).multiplyScalar(0.92),
    lightningColor: new THREE.Color(0xfff0aa).multiplyScalar(1.55),
    auroraColorA: new THREE.Color(0xffbe42),
    auroraColorB: new THREE.Color(0xff6b1a),
    accentColor: new THREE.Color(0xffb838),
    densityScale: 1.22,
    strataScale: 0.90,
    vortexStrength: 0.82,
    hazeAmount: 0.86,
    fogBankDensity: 1.82,
    stormChance: 0.48,
    biolumBoost: 1.78,
    moonVisibility: 0.0,
    billowSharpness: 0.62,
    wispCurl: 1.35,
    cirrusStreaks: 0.24,
    cavernOpenness: 0.30,
    turbulenceFreq: 1.08,
    auroraStrength: 0.0,
    sunDogHalo: 0.22,
    iridescence: 0.18,
    diamondRain: 0.0,
    rainDensity: 0.22,
    spriteStorm: 0.15,
    canyonWallStrength: 1.12,
    castleTowerStrength: 0.86,
    ribbonShearStrength: 0.58,
    starFieldStrength: 0.0,
    pressureBase: 19.8,
    tempBase: 292,
    windBase: 445,
  },
  {
    id: 6,
    name: 'OBSIDIAN SUPERCELL',
    subtitle: 'Mesocyclone Anvil · Towering Storm Castles',
    skyZenith: new THREE.Color(0x090a1b).multiplyScalar(0.96),
    skyHorizon: new THREE.Color(0x363a5c).multiplyScalar(0.86),
    skyAbyss: new THREE.Color(0x04040b).multiplyScalar(0.90),
    sunColor: new THREE.Color(0xa6b8f2).multiplyScalar(2.15),
    sunDir: new THREE.Vector3(-0.34, 0.40, -0.85).normalize(),
    cloudLit: new THREE.Color(0xa4add8),
    cloudMid: new THREE.Color(0x34385a),
    cloudShadow: new THREE.Color(0x0b0c1e),
    ambientTop: new THREE.Color(0x5a5f96).multiplyScalar(0.76),
    ambientBottom: new THREE.Color(0x1f1942).multiplyScalar(0.74),
    fogColor: new THREE.Color(0x21203d).multiplyScalar(0.70),
    lightningColor: new THREE.Color(0x8be6ff).multiplyScalar(1.70),
    auroraColorA: new THREE.Color(0x5cd2ff),
    auroraColorB: new THREE.Color(0x7e66ff),
    accentColor: new THREE.Color(0x7ad8ff),
    densityScale: 1.34,
    strataScale: 1.18,
    vortexStrength: 1.75,
    hazeAmount: 0.38,
    fogBankDensity: 1.40,
    stormChance: 0.98,
    biolumBoost: 2.30,
    moonVisibility: 0.08,
    billowSharpness: 1.48,
    wispCurl: 1.32,
    cirrusStreaks: 0.22,
    cavernOpenness: 0.42,
    turbulenceFreq: 1.46,
    auroraStrength: 0.08,
    sunDogHalo: 0.0,
    iridescence: 0.08,
    diamondRain: 0.0,
    rainDensity: 1.20,
    spriteStorm: 0.78,
    canyonWallStrength: 1.22,
    castleTowerStrength: 1.48,
    ribbonShearStrength: 0.90,
    starFieldStrength: 0.20,
    pressureBase: 28.6,
    tempBase: 314,
    windBase: 690,
  },
  {
    id: 7,
    name: 'EMERALD PHOSPHINE DEPTHS',
    subtitle: 'Bioluminescent Abyss · Phosphorescent Vapor',
    skyZenith: new THREE.Color(0x052422).multiplyScalar(1.08),
    skyHorizon: new THREE.Color(0x1a785f).multiplyScalar(1.02),
    skyAbyss: new THREE.Color(0x03120f).multiplyScalar(0.95),
    sunColor: new THREE.Color(0x9effcf).multiplyScalar(2.55),
    sunDir: new THREE.Vector3(0.28, 0.46, -0.84).normalize(),
    cloudLit: new THREE.Color(0xa6f7cc),
    cloudMid: new THREE.Color(0x1c6e58),
    cloudShadow: new THREE.Color(0x051b16),
    ambientTop: new THREE.Color(0x3ad6a4).multiplyScalar(0.92),
    ambientBottom: new THREE.Color(0x0f5c4a).multiplyScalar(0.98),
    fogColor: new THREE.Color(0x125444).multiplyScalar(0.84),
    lightningColor: new THREE.Color(0x5effc6).multiplyScalar(1.65),
    auroraColorA: new THREE.Color(0x2eff9a),
    auroraColorB: new THREE.Color(0x10c8e8),
    accentColor: new THREE.Color(0x42ffb8),
    densityScale: 1.12,
    strataScale: 0.96,
    vortexStrength: 0.96,
    hazeAmount: 0.62,
    fogBankDensity: 1.60,
    stormChance: 0.44,
    biolumBoost: 2.75,
    moonVisibility: 0.05,
    billowSharpness: 0.88,
    wispCurl: 1.40,
    cirrusStreaks: 0.34,
    cavernOpenness: 0.52,
    turbulenceFreq: 1.24,
    auroraStrength: 0.48,
    sunDogHalo: 0.08,
    iridescence: 0.52,
    diamondRain: 0.12,
    rainDensity: 0.38,
    spriteStorm: 0.25,
    canyonWallStrength: 1.16,
    castleTowerStrength: 0.96,
    ribbonShearStrength: 0.68,
    starFieldStrength: 0.24,
    pressureBase: 36.4,
    tempBase: 342,
    windBase: 480,
  },
  {
    id: 8,
    name: 'CRIMSON PLASMA SQUALL',
    subtitle: 'Pyroclastic Ash Plumes · Red Sprites & Blue Jets',
    skyZenith: new THREE.Color(0x14060a).multiplyScalar(0.96),
    skyHorizon: new THREE.Color(0xa82516).multiplyScalar(1.12),
    skyAbyss: new THREE.Color(0x4d0b05).multiplyScalar(1.22),
    sunColor: new THREE.Color(0xff7438).multiplyScalar(2.75),
    sunDir: new THREE.Vector3(-0.22, 0.28, -0.93).normalize(),
    cloudLit: new THREE.Color(0xff9652),
    cloudMid: new THREE.Color(0x59181c),
    cloudShadow: new THREE.Color(0x120507),
    ambientTop: new THREE.Color(0x521d2b).multiplyScalar(0.74),
    ambientBottom: new THREE.Color(0xe63512).multiplyScalar(1.50),
    fogColor: new THREE.Color(0x661a14).multiplyScalar(0.82),
    lightningColor: new THREE.Color(0xff528c).multiplyScalar(1.80),
    auroraColorA: new THREE.Color(0xff3b5c),
    auroraColorB: new THREE.Color(0x3a82ff),
    accentColor: new THREE.Color(0xff4a38),
    densityScale: 1.30,
    strataScale: 1.10,
    vortexStrength: 1.55,
    hazeAmount: 0.44,
    fogBankDensity: 1.56,
    stormChance: 0.90,
    biolumBoost: 2.10,
    moonVisibility: 0.0,
    billowSharpness: 1.42,
    wispCurl: 1.62,
    cirrusStreaks: 0.22,
    cavernOpenness: 0.48,
    turbulenceFreq: 1.60,
    auroraStrength: 0.16,
    sunDogHalo: 0.0,
    iridescence: 0.16,
    diamondRain: 0.0,
    rainDensity: 0.90,
    spriteStorm: 1.35,
    canyonWallStrength: 1.30,
    castleTowerStrength: 1.42,
    ribbonShearStrength: 0.84,
    starFieldStrength: 0.18,
    pressureBase: 44.2,
    tempBase: 386,
    windBase: 790,
  },
  {
    id: 9,
    name: 'CRYSTAL DIAMOND RAIN',
    subtitle: 'Metallic-Pressure Spires · Prismatic Carbon Fall',
    skyZenith: new THREE.Color(0x060d34).multiplyScalar(1.16),
    skyHorizon: new THREE.Color(0x3f54b8).multiplyScalar(1.06),
    skyAbyss: new THREE.Color(0x04071a).multiplyScalar(0.95),
    sunColor: new THREE.Color(0xdcebff).multiplyScalar(3.45),
    sunDir: new THREE.Vector3(0.30, 0.42, -0.86).normalize(),
    cloudLit: new THREE.Color(0xe6f2ff),
    cloudMid: new THREE.Color(0x384999),
    cloudShadow: new THREE.Color(0x0a0f2e),
    ambientTop: new THREE.Color(0x7096ff).multiplyScalar(0.96),
    ambientBottom: new THREE.Color(0x3f247d).multiplyScalar(0.94),
    fogColor: new THREE.Color(0x283578).multiplyScalar(0.74),
    lightningColor: new THREE.Color(0xb88cff).multiplyScalar(1.75),
    auroraColorA: new THREE.Color(0x4ad8ff),
    auroraColorB: new THREE.Color(0xb454ff),
    accentColor: new THREE.Color(0x8cc8ff),
    densityScale: 1.06,
    strataScale: 0.68,
    vortexStrength: 0.88,
    hazeAmount: 0.34,
    fogBankDensity: 1.12,
    stormChance: 0.60,
    biolumBoost: 2.20,
    moonVisibility: 0.35,
    billowSharpness: 1.18,
    wispCurl: 1.22,
    cirrusStreaks: 0.48,
    cavernOpenness: 0.74,
    turbulenceFreq: 1.22,
    auroraStrength: 0.52,
    sunDogHalo: 0.44,
    iridescence: 0.86,
    diamondRain: 1.35,
    rainDensity: 0.42,
    spriteStorm: 0.42,
    canyonWallStrength: 1.08,
    castleTowerStrength: 1.34,
    ribbonShearStrength: 0.92,
    starFieldStrength: 0.80,
    pressureBase: 62.5,
    tempBase: 418,
    windBase: 560,
  },
  {
    id: 10,
    name: 'COSMOS TWILIGHT CANYON',
    subtitle: 'Stratospheric Edge · Starry Void & Golden Cliffs',
    skyZenith: new THREE.Color(0x010104).multiplyScalar(0.18),
    skyHorizon: new THREE.Color(0x2c1709).multiplyScalar(0.46),
    skyAbyss: new THREE.Color(0x160a04).multiplyScalar(0.85),
    sunColor: new THREE.Color(0xffe09c).multiplyScalar(4.65),
    sunDir: new THREE.Vector3(0.56, 0.22, -0.80).normalize(),
    cloudLit: new THREE.Color(0xfff2d6),
    cloudMid: new THREE.Color(0xc87a32),
    cloudShadow: new THREE.Color(0x1e0d06),
    ambientTop: new THREE.Color(0x162038).multiplyScalar(0.32),
    ambientBottom: new THREE.Color(0x98501c).multiplyScalar(0.82),
    fogColor: new THREE.Color(0x361e0f).multiplyScalar(0.40),
    lightningColor: new THREE.Color(0xfff0c2).multiplyScalar(1.60),
    auroraColorA: new THREE.Color(0xffc864),
    auroraColorB: new THREE.Color(0x5288ff),
    accentColor: new THREE.Color(0xffd078),
    densityScale: 1.18,
    strataScale: 0.92,
    vortexStrength: 0.72,
    hazeAmount: 0.03,
    fogBankDensity: 0.34,
    stormChance: 0.16,
    biolumBoost: 1.45,
    moonVisibility: 1.0,
    billowSharpness: 1.42,
    wispCurl: 1.10,
    cirrusStreaks: 0.18,
    cavernOpenness: 0.88,
    turbulenceFreq: 1.15,
    auroraStrength: 0.0,
    sunDogHalo: 0.04,
    iridescence: 0.18,
    diamondRain: 0.06,
    rainDensity: 0.0,
    spriteStorm: 0.12,
    canyonWallStrength: 1.52,
    castleTowerStrength: 0.92,
    ribbonShearStrength: 0.24,
    starFieldStrength: 1.50,
    pressureBase: 1.8,
    tempBase: 138,
    windBase: 465,
  },
];

// 11 well-separated golden-lattice biome anchor sites on the unit 2D torus [0, 1)^2
const TORUS_SITES = [
  [0.08, 0.12], // 0 Ammonia Citadels
  [0.38, 0.09], // 1 Great Red Cyclone
  [0.68, 0.15], // 2 Rose-Gold Alpenglow
  [0.94, 0.18], // 10 anchor neighbor spacing -> 3 Turquoise Ice Stratosphere
  [0.22, 0.42], // 4 Sulfur Aurora Belt
  [0.54, 0.40], // 5 Amber Abyssal Soup
  [0.84, 0.46], // 6 Obsidian Supercell
  [0.10, 0.72], // 7 Emerald Phosphine Depths
  [0.40, 0.70], // 8 Crimson Plasma Squall
  [0.72, 0.74], // 9 Crystal Diamond Rain
  [0.56, 0.94], // 10 Cosmos Twilight Canyon
];

function hash3(ix, iy, iz) {
  let n = ix * 374761393 + iy * 668265263 + iz * 2147483647;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function smooth3DNoise(x, y, z) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);

  const n000 = hash3(ix, iy, iz);
  const n100 = hash3(ix + 1, iy, iz);
  const n010 = hash3(ix, iy + 1, iz);
  const n110 = hash3(ix + 1, iy + 1, iz);
  const n001 = hash3(ix, iy, iz + 1);
  const n101 = hash3(ix + 1, iy, iz + 1);
  const n011 = hash3(ix, iy + 1, iz + 1);
  const n111 = hash3(ix + 1, iy + 1, iz + 1);

  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;

  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;

  return nxy0 + (nxy1 - nxy0) * uz;
}

function fract(v) {
  return v - Math.floor(v);
}

function torusDelta(a, b) {
  let d = a - b;
  if (d > 0.5) d -= 1.0;
  else if (d < -0.5) d += 1.0;
  return d;
}

function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export class BiomeDirector {
  constructor() {
    const count = BIOMES.length;
    this.overrideIndex = null; // null = endless procedural 3D drift across all 11 biomes
    this.weights = new Float32Array(count);
    this.targetWeights = new Float32Array(count);
    this.weights[0] = 1;
    this.targetWeights[0] = 1;

    // Gradual organic override transition state (smooth ~6.8s S-curve roll-in)
    this._fromWeights = new Float32Array(count);
    this._fromWeights[0] = 1;
    this._transitionActive = false;
    this._transitionElapsed = 0;
    this._transitionDuration = 6.8;
    this._transitionTargetIndex = null;
    this._lastWorldPos = new THREE.Vector3();
    this._frontDir = new THREE.Vector3(0.18, 0.04, -0.98).normalize();
    this._hasLastPos = false;

    const b0 = BIOMES[0];
    this.current = {
      dominant: b0,
      weights: new Float32Array(count),
      transitioningTo: null,
      transitionProgress: 1.0,
      frontSkyHorizon: b0.skyHorizon.clone(),
      frontCloudTint: b0.cloudLit.clone(),
      frontStrength: 0.0,
      frontDirection: this._frontDir.clone(),
      skyZenith: b0.skyZenith.clone(),
      skyHorizon: b0.skyHorizon.clone(),
      skyAbyss: b0.skyAbyss.clone(),
      sunColor: b0.sunColor.clone(),
      sunDir: b0.sunDir.clone(),
      cloudLit: b0.cloudLit.clone(),
      cloudMid: b0.cloudMid.clone(),
      cloudShadow: b0.cloudShadow.clone(),
      ambientTop: b0.ambientTop.clone(),
      ambientBottom: b0.ambientBottom.clone(),
      fogColor: b0.fogColor.clone(),
      lightningColor: b0.lightningColor.clone(),
      auroraColorA: b0.auroraColorA.clone(),
      auroraColorB: b0.auroraColorB.clone(),
      accentColor: b0.accentColor.clone(),
      densityScale: b0.densityScale,
      strataScale: b0.strataScale,
      vortexStrength: b0.vortexStrength,
      hazeAmount: b0.hazeAmount,
      fogBankDensity: b0.fogBankDensity,
      stormChance: b0.stormChance,
      biolumBoost: b0.biolumBoost,
      moonVisibility: b0.moonVisibility,
      billowSharpness: b0.billowSharpness,
      wispCurl: b0.wispCurl,
      cirrusStreaks: b0.cirrusStreaks,
      cavernOpenness: b0.cavernOpenness,
      turbulenceFreq: b0.turbulenceFreq,
      auroraStrength: b0.auroraStrength,
      sunDogHalo: b0.sunDogHalo,
      iridescence: b0.iridescence,
      diamondRain: b0.diamondRain,
      rainDensity: b0.rainDensity,
      spriteStorm: b0.spriteStorm,
      canyonWallStrength: b0.canyonWallStrength,
      castleTowerStrength: b0.castleTowerStrength,
      ribbonShearStrength: b0.ribbonShearStrength,
      starFieldStrength: b0.starFieldStrength,
      pressure: b0.pressureBase,
      temp: b0.tempBase,
      wind: b0.windBase,
    };
    this.current.weights[0] = 1.0;
  }

  /**
   * Select a biome override (0..10) or null for Endless 3D Drift.
   * Default (`instant: false`) initiates a gradual, organic ~6.8s atmospheric crossfade
   * with an approaching horizon front; `instant: true` snaps immediately (for QA automation).
   */
  setOverride(indexOrNull, options = {}) {
    const count = BIOMES.length;
    const instant = Boolean(options && options.instant);
    const parsed =
      indexOrNull === null || indexOrNull === undefined || indexOrNull === 'auto'
        ? null
        : Number(indexOrNull);

    if (parsed !== null && !BIOMES[parsed]) return;

    this.overrideIndex = parsed;

    if (instant && parsed !== null) {
      for (let i = 0; i < count; i++) {
        const w = i === parsed ? 1.0 : 0.0;
        this.weights[i] = w;
        this.targetWeights[i] = w;
        this._fromWeights[i] = w;
        this.current.weights[i] = w;
      }
      this._transitionActive = false;
      this._transitionElapsed = this._transitionDuration;
      this._transitionTargetIndex = parsed;
      this.current.transitioningTo = null;
      this.current.transitionProgress = 1.0;
      this.current.frontStrength = 0.0;
      return;
    }

    if (parsed !== null) {
      this._fromWeights.set(this.weights);
      for (let i = 0; i < count; i++) {
        this.targetWeights[i] = i === parsed ? 1.0 : 0.0;
      }
      if (this.weights[parsed] > 0.97) {
        this._transitionActive = false;
        this.current.transitioningTo = null;
        this.current.transitionProgress = 1.0;
        this.current.frontStrength = 0.0;
      } else {
        this._transitionActive = true;
        this._transitionElapsed = 0;
        this._transitionDuration = 6.8;
        this._transitionTargetIndex = parsed;
      }
    } else {
      this._transitionActive = false;
      this._transitionTargetIndex = null;
    }
  }

  update(worldPos, elapsedTime, dt) {
    const count = BIOMES.length;
    const safeDt = Math.min(Math.max(dt || 0.016, 0.0001), 0.12);

    if (this._hasLastPos) {
      const dx = worldPos.x - this._lastWorldPos.x;
      const dy = worldPos.y - this._lastWorldPos.y;
      const dz = worldPos.z - this._lastWorldPos.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 0.04) {
        const inv = 1.0 / Math.sqrt(d2);
        const fBlend = 1.0 - Math.exp(-safeDt * 1.4);
        this._frontDir.x += (dx * inv - this._frontDir.x) * fBlend;
        this._frontDir.y += (dy * inv * 0.25 - this._frontDir.y) * fBlend;
        this._frontDir.z += (dz * inv - this._frontDir.z) * fBlend;
        if (this._frontDir.lengthSq() > 1e-5) this._frontDir.normalize();
      }
    }
    this._lastWorldPos.copy(worldPos);
    this._hasLastPos = true;

    let frontTargetIdx = -1;
    let frontStrength = 0.0;
    let transitioningTo = null;
    let transitionProgress = 1.0;

    if (this.overrideIndex !== null && BIOMES[this.overrideIndex]) {
      const targetIdx = this.overrideIndex;
      for (let i = 0; i < count; i++) {
        this.targetWeights[i] = i === targetIdx ? 1.0 : 0.0;
      }

      if (this._transitionActive) {
        this._transitionElapsed += safeDt;
        const rawP = Math.min(1.0, this._transitionElapsed / this._transitionDuration);
        const ease = rawP * rawP * rawP * (rawP * (rawP * 6.0 - 15.0) + 10.0);

        for (let i = 0; i < count; i++) {
          this.weights[i] = this._fromWeights[i] + (this.targetWeights[i] - this._fromWeights[i]) * ease;
        }

        transitionProgress = rawP;
        if (rawP >= 0.999) {
          this._transitionActive = false;
          transitionProgress = 1.0;
          transitioningTo = null;
          frontStrength = 0.0;
        } else {
          transitioningTo = BIOMES[targetIdx].name;
          frontTargetIdx = targetIdx;
          frontStrength = smoothstep(0.0, 0.28, rawP) * (1.0 - smoothstep(0.72, 1.0, rawP));
        }
      } else {
        const settle = 1.0 - Math.exp(-safeDt * 0.65);
        for (let i = 0; i < count; i++) {
          this.weights[i] += (this.targetWeights[i] - this.weights[i]) * settle;
        }
      }
    } else {
      const sx = worldPos.x * 0.00032 + elapsedTime * 0.0019;
      const sy = worldPos.y * 0.00044 + Math.sin(elapsedTime * 0.009) * 0.32;
      const sz = worldPos.z * 0.00032 - elapsedTime * 0.0023;

      const f1 = smooth3DNoise(sx, sy, sz);
      const f2 = smooth3DNoise(sx * 0.78 + 19.7, sy * 0.88 - 11.3, sz * 0.78 + 7.9);

      const tx = fract(0.08 + f1 * 1.25 + elapsedTime * 0.0034 + worldPos.x * 0.000095);
      const ty = fract(0.12 + f2 * 1.25 + elapsedTime * 0.0025 + worldPos.y * 0.00012 + worldPos.z * 0.000075);

      const introBias = Math.exp(-elapsedTime * 0.085) * Math.exp(-worldPos.lengthSq() / 1200000);

      let sum = 0;
      for (let i = 0; i < count; i++) {
        const dx = torusDelta(tx, TORUS_SITES[i][0]);
        const dy = torusDelta(ty, TORUS_SITES[i][1]);
        const d2 = dx * dx + dy * dy;
        let w = Math.exp(-d2 * 36.0);
        if (i === 0) w += introBias * 4.2;
        this.targetWeights[i] = w;
        sum += w;
      }
      const invSum = 1.0 / Math.max(sum, 0.0001);
      for (let i = 0; i < count; i++) {
        this.targetWeights[i] *= invSum;
      }

      const driftRate = 1.0 - Math.exp(-safeDt * 0.24);
      for (let i = 0; i < count; i++) {
        this.weights[i] += (this.targetWeights[i] - this.weights[i]) * driftRate;
      }
    }

    let dominantIdx = 0;
    let bestWeight = -1;
    let secondIdx = -1;
    let secondWeight = -1;
    let targetBestIdx = 0;
    let targetBestW = -1;
    let wSum = 0;
    for (let i = 0; i < count; i++) {
      wSum += this.weights[i];
      if (this.targetWeights[i] > targetBestW) {
        targetBestW = this.targetWeights[i];
        targetBestIdx = i;
      }
    }
    const invWSum = 1.0 / Math.max(wSum, 0.0001);
    const c = this.current;
    for (let i = 0; i < count; i++) {
      const wn = this.weights[i] * invWSum;
      this.weights[i] = wn;
      c.weights[i] = wn;
      if (wn > bestWeight) {
        secondWeight = bestWeight;
        secondIdx = dominantIdx;
        bestWeight = wn;
        dominantIdx = i;
      } else if (wn > secondWeight) {
        secondWeight = wn;
        secondIdx = i;
      }
    }

    if (this.overrideIndex === null) {
      if (targetBestIdx !== dominantIdx && targetBestW > 0.34) {
        frontTargetIdx = targetBestIdx;
        transitioningTo = BIOMES[targetBestIdx].name;
        transitionProgress = Math.min(0.99, Math.max(0.02, c.weights[targetBestIdx] / Math.max(0.05, c.weights[targetBestIdx] + bestWeight)));
        frontStrength = smoothstep(0.32, 0.80, targetBestW) * (1.0 - smoothstep(0.68, 0.96, c.weights[targetBestIdx])) * 0.85;
      } else if (secondIdx >= 0 && secondWeight > 0.18 && bestWeight < 0.78) {
        frontTargetIdx = secondIdx;
        transitioningTo = BIOMES[secondIdx].name;
        transitionProgress = secondWeight / Math.max(0.05, bestWeight + secondWeight);
        frontStrength = smoothstep(0.16, 0.45, secondWeight) * 0.65;
      }
    }

    c.dominant = BIOMES[dominantIdx];
    c.transitioningTo = transitioningTo;
    c.transitionProgress = transitionProgress;
    c.frontDirection.copy(this._frontDir);

    if (frontTargetIdx >= 0 && frontStrength > 0.005) {
      const fb = BIOMES[frontTargetIdx];
      c.frontSkyHorizon.copy(fb.skyHorizon);
      c.frontCloudTint.copy(fb.cloudLit).lerp(fb.fogColor, 0.38);
      c.frontStrength = frontStrength;
    } else {
      c.frontSkyHorizon.copy(c.dominant.skyHorizon);
      c.frontCloudTint.copy(c.dominant.cloudLit);
      c.frontStrength = 0.0;
    }

    c.skyZenith.setRGB(0, 0, 0);
    c.skyHorizon.setRGB(0, 0, 0);
    c.skyAbyss.setRGB(0, 0, 0);
    c.sunColor.setRGB(0, 0, 0);
    c.sunDir.set(0, 0, 0);
    c.cloudLit.setRGB(0, 0, 0);
    c.cloudMid.setRGB(0, 0, 0);
    c.cloudShadow.setRGB(0, 0, 0);
    c.ambientTop.setRGB(0, 0, 0);
    c.ambientBottom.setRGB(0, 0, 0);
    c.fogColor.setRGB(0, 0, 0);
    c.lightningColor.setRGB(0, 0, 0);
    c.auroraColorA.setRGB(0, 0, 0);
    c.auroraColorB.setRGB(0, 0, 0);
    c.accentColor.setRGB(0, 0, 0);

    let densityScale = 0;
    let strataScale = 0;
    let vortexStrength = 0;
    let hazeAmount = 0;
    let fogBankDensity = 0;
    let stormChance = 0;
    let biolumBoost = 0;
    let moonVisibility = 0;
    let billowSharpness = 0;
    let wispCurl = 0;
    let cirrusStreaks = 0;
    let cavernOpenness = 0;
    let turbulenceFreq = 0;
    let auroraStrength = 0;
    let sunDogHalo = 0;
    let iridescence = 0;
    let diamondRain = 0;
    let rainDensity = 0;
    let spriteStorm = 0;
    let canyonWallStrength = 0;
    let castleTowerStrength = 0;
    let ribbonShearStrength = 0;
    let starFieldStrength = 0;
    let pressure = 0;
    let temp = 0;
    let wind = 0;

    for (let i = 0; i < count; i++) {
      const w = c.weights[i];
      if (w < 0.0005) continue;
      const b = BIOMES[i];

      c.skyZenith.r += b.skyZenith.r * w;
      c.skyZenith.g += b.skyZenith.g * w;
      c.skyZenith.b += b.skyZenith.b * w;

      c.skyHorizon.r += b.skyHorizon.r * w;
      c.skyHorizon.g += b.skyHorizon.g * w;
      c.skyHorizon.b += b.skyHorizon.b * w;

      c.skyAbyss.r += b.skyAbyss.r * w;
      c.skyAbyss.g += b.skyAbyss.g * w;
      c.skyAbyss.b += b.skyAbyss.b * w;

      c.sunColor.r += b.sunColor.r * w;
      c.sunColor.g += b.sunColor.g * w;
      c.sunColor.b += b.sunColor.b * w;

      c.sunDir.addScaledVector(b.sunDir, w);

      c.cloudLit.r += b.cloudLit.r * w;
      c.cloudLit.g += b.cloudLit.g * w;
      c.cloudLit.b += b.cloudLit.b * w;

      c.cloudMid.r += b.cloudMid.r * w;
      c.cloudMid.g += b.cloudMid.g * w;
      c.cloudMid.b += b.cloudMid.b * w;

      c.cloudShadow.r += b.cloudShadow.r * w;
      c.cloudShadow.g += b.cloudShadow.g * w;
      c.cloudShadow.b += b.cloudShadow.b * w;

      c.ambientTop.r += b.ambientTop.r * w;
      c.ambientTop.g += b.ambientTop.g * w;
      c.ambientTop.b += b.ambientTop.b * w;

      c.ambientBottom.r += b.ambientBottom.r * w;
      c.ambientBottom.g += b.ambientBottom.g * w;
      c.ambientBottom.b += b.ambientBottom.b * w;

      c.fogColor.r += b.fogColor.r * w;
      c.fogColor.g += b.fogColor.g * w;
      c.fogColor.b += b.fogColor.b * w;

      c.lightningColor.r += b.lightningColor.r * w;
      c.lightningColor.g += b.lightningColor.g * w;
      c.lightningColor.b += b.lightningColor.b * w;

      c.auroraColorA.r += b.auroraColorA.r * w;
      c.auroraColorA.g += b.auroraColorA.g * w;
      c.auroraColorA.b += b.auroraColorA.b * w;

      c.auroraColorB.r += b.auroraColorB.r * w;
      c.auroraColorB.g += b.auroraColorB.g * w;
      c.auroraColorB.b += b.auroraColorB.b * w;

      c.accentColor.r += b.accentColor.r * w;
      c.accentColor.g += b.accentColor.g * w;
      c.accentColor.b += b.accentColor.b * w;

      densityScale += b.densityScale * w;
      strataScale += b.strataScale * w;
      vortexStrength += b.vortexStrength * w;
      hazeAmount += b.hazeAmount * w;
      fogBankDensity += b.fogBankDensity * w;
      stormChance += b.stormChance * w;
      biolumBoost += b.biolumBoost * w;
      moonVisibility += b.moonVisibility * w;
      billowSharpness += b.billowSharpness * w;
      wispCurl += b.wispCurl * w;
      cirrusStreaks += b.cirrusStreaks * w;
      cavernOpenness += b.cavernOpenness * w;
      turbulenceFreq += b.turbulenceFreq * w;
      auroraStrength += b.auroraStrength * w;
      sunDogHalo += b.sunDogHalo * w;
      iridescence += b.iridescence * w;
      diamondRain += b.diamondRain * w;
      rainDensity += b.rainDensity * w;
      spriteStorm += b.spriteStorm * w;
      canyonWallStrength += b.canyonWallStrength * w;
      castleTowerStrength += b.castleTowerStrength * w;
      ribbonShearStrength += b.ribbonShearStrength * w;
      starFieldStrength += b.starFieldStrength * w;
      pressure += b.pressureBase * w;
      temp += b.tempBase * w;
      wind += b.windBase * w;
    }

    c.sunDir.normalize();
    c.densityScale = densityScale;
    c.strataScale = strataScale;
    c.vortexStrength = vortexStrength;
    c.hazeAmount = hazeAmount;
    c.fogBankDensity = fogBankDensity;
    c.stormChance = stormChance;
    c.biolumBoost = biolumBoost;
    c.moonVisibility = moonVisibility;
    c.billowSharpness = billowSharpness;
    c.wispCurl = wispCurl;
    c.cirrusStreaks = cirrusStreaks;
    c.cavernOpenness = cavernOpenness;
    c.turbulenceFreq = turbulenceFreq;
    c.auroraStrength = auroraStrength;
    c.sunDogHalo = sunDogHalo;
    c.iridescence = iridescence;
    c.diamondRain = diamondRain;
    c.rainDensity = rainDensity;
    c.spriteStorm = spriteStorm;
    c.canyonWallStrength = canyonWallStrength;
    c.castleTowerStrength = castleTowerStrength;
    c.ribbonShearStrength = ribbonShearStrength;
    c.starFieldStrength = starFieldStrength;
    c.pressure = pressure + Math.sin(worldPos.y * 0.004 + elapsedTime * 0.2) * 0.45;
    c.temp = temp + Math.cos(worldPos.x * 0.003 + elapsedTime * 0.15) * 4.5;
    c.wind = wind + Math.sin(elapsedTime * 0.42 + worldPos.z * 0.002) * 32;

    return c;
  }
}
