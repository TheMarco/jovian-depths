import * as THREE from 'three';
import { CLOUD_TIME_SCALE } from './weatherField.js';

/**
 * 11 Radically Distinct Jovian Atmospheric Biomes calibrated for Linear-HDR + Rec2020 AgX Tone Mapping.
 * V6 Hardcore "Blow People's Minds" Upgrade:
 * - Adds Biome 10: `COSMOS TWILIGHT CANYON` (direct homage to Cosmos Jupiter: pitch-black starry
 *   space vault overhead, blazing golden-ivory wind-striated vapor cliffs, boiling warm ochre
 *   cumulus floor, rising backlit smoke plumes!).
 * V8 Planetary Cloud Morphology & Eclipse Upgrade:
 * - Adds 3 real planetary cloud-type weights smoothly blended across all 11 biomes:
 *     `lenticularStrength`  (aerodynamic stacked wave-disc lenticular saucers above peaks)
 *     `mammatusStrength`    (brooding bulbous hanging storm pouches beneath supercell anvils)
 *     `waveBillowStrength`  (Kelvin-Helmholtz breaking wave billows & gravity-wave streets)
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
    skyZenith: new THREE.Color(0x092354).multiplyScalar(1.24),
    skyHorizon: new THREE.Color(0xf59768).multiplyScalar(0.96),
    skyAbyss: new THREE.Color(0x150f22).multiplyScalar(0.88),
    sunColor: new THREE.Color(0xffbd86).multiplyScalar(4.05),
    sunDir: new THREE.Vector3(0.16, 0.18, -0.94).normalize(),
    cloudLit: new THREE.Color(0xffebd8),
    cloudMid: new THREE.Color(0xb96038),
    cloudShadow: new THREE.Color(0x161933),
    ambientTop: new THREE.Color(0x5b9bf3).multiplyScalar(0.92),
    ambientBottom: new THREE.Color(0x59417e).multiplyScalar(0.64),
    fogColor: new THREE.Color(0x564d68).multiplyScalar(0.58),
    lightningColor: new THREE.Color(0xc2e6ff).multiplyScalar(1.30),
    auroraColorA: new THREE.Color(0x4eb8b4),
    auroraColorB: new THREE.Color(0x5c68b8),
    accentColor: new THREE.Color(0xe8c48e),
    densityScale: 1.06,
    strataScale: 0.96,
    vortexStrength: 0.48,
    hazeAmount: 0.12,
    fogBankDensity: 0.48,
    stormChance: 0.18,
    biolumBoost: 0.96,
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
    lenticularStrength: 0.95,
    mammatusStrength: 0.18,
    waveBillowStrength: 0.85,
    pressureBase: 3.4,
    tempBase: 172,
    windBase: 310,
  },
  {
    id: 1,
    name: 'GREAT RED CYCLONE',
    subtitle: 'Anticyclonic Amphitheater · Banded Vortex Cliffs',
    skyZenith: new THREE.Color(0x16447d).multiplyScalar(1.18),
    skyHorizon: new THREE.Color(0xcf8252).multiplyScalar(0.92),
    skyAbyss: new THREE.Color(0x180704).multiplyScalar(0.86),
    sunColor: new THREE.Color(0xffdfb0).multiplyScalar(4.30),
    sunDir: new THREE.Vector3(0.48, 0.32, -0.82).normalize(),
    cloudLit: new THREE.Color(0xfff0da),
    cloudMid: new THREE.Color(0xa64a24),
    cloudShadow: new THREE.Color(0x1c0a07),
    ambientTop: new THREE.Color(0x5a8cc4).multiplyScalar(0.74),
    ambientBottom: new THREE.Color(0x66220e).multiplyScalar(0.60),
    fogColor: new THREE.Color(0x562d1b).multiplyScalar(0.44),
    lightningColor: new THREE.Color(0xffd49e).multiplyScalar(1.48),
    auroraColorA: new THREE.Color(0xd87c4a),
    auroraColorB: new THREE.Color(0x963c48),
    accentColor: new THREE.Color(0xd66834),
    densityScale: 1.20,
    strataScale: 1.42,
    vortexStrength: 2.30,
    hazeAmount: 0.10,
    fogBankDensity: 0.46,
    stormChance: 0.50,
    biolumBoost: 1.05,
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
    lenticularStrength: 0.45,
    mammatusStrength: 0.78,
    waveBillowStrength: 1.32,
    pressureBase: 9.6,
    tempBase: 228,
    windBase: 740,
  },
  {
    id: 2,
    name: 'ROSE-GOLD ALPENGLOW',
    subtitle: 'Sandstone Twilight · Silver-Lined Cathedral Cliffs',
    skyZenith: new THREE.Color(0x22172c).multiplyScalar(1.02),
    skyHorizon: new THREE.Color(0xdba088).multiplyScalar(0.98),
    skyAbyss: new THREE.Color(0x160a10).multiplyScalar(0.88),
    sunColor: new THREE.Color(0xffebd6).multiplyScalar(4.35),
    sunDir: new THREE.Vector3(0.18, 0.28, -0.94).normalize(),
    cloudLit: new THREE.Color(0xfce9da),
    cloudMid: new THREE.Color(0x9e564a),
    cloudShadow: new THREE.Color(0x231318),
    ambientTop: new THREE.Color(0xb88692).multiplyScalar(0.80),
    ambientBottom: new THREE.Color(0x662c32).multiplyScalar(0.72),
    fogColor: new THREE.Color(0x7d4c4e).multiplyScalar(0.60),
    lightningColor: new THREE.Color(0xffe4d8).multiplyScalar(1.36),
    auroraColorA: new THREE.Color(0xd88c9a),
    auroraColorB: new THREE.Color(0xdca878),
    accentColor: new THREE.Color(0xe2a494),
    densityScale: 1.10,
    strataScale: 0.84,
    vortexStrength: 0.62,
    hazeAmount: 0.24,
    fogBankDensity: 0.90,
    stormChance: 0.26,
    biolumBoost: 1.12,
    moonVisibility: 0.62,
    billowSharpness: 1.36,
    wispCurl: 1.08,
    cirrusStreaks: 0.44,
    cavernOpenness: 0.74,
    turbulenceFreq: 1.06,
    auroraStrength: 0.05,
    sunDogHalo: 0.56,
    iridescence: 0.68,
    diamondRain: 0.06,
    rainDensity: 0.05,
    spriteStorm: 0.10,
    canyonWallStrength: 1.16,
    castleTowerStrength: 1.36,
    ribbonShearStrength: 0.98,
    starFieldStrength: 0.34,
    lenticularStrength: 1.12,
    mammatusStrength: 0.24,
    waveBillowStrength: 0.62,
    pressureBase: 11.2,
    tempBase: 234,
    windBase: 360,
  },
  {
    id: 3,
    name: 'TURQUOISE ICE STRATOSPHERE',
    subtitle: 'High-Latitude Cirrus · 22° Ice-Crystal Halo',
    skyZenith: new THREE.Color(0x0a3466).multiplyScalar(1.26),
    skyHorizon: new THREE.Color(0x88bcd8).multiplyScalar(0.98),
    skyAbyss: new THREE.Color(0x091a2a).multiplyScalar(0.90),
    sunColor: new THREE.Color(0xf2f8ff).multiplyScalar(4.25),
    sunDir: new THREE.Vector3(0.24, 0.36, -0.90).normalize(),
    cloudLit: new THREE.Color(0xf4f8fc),
    cloudMid: new THREE.Color(0x5d89a6),
    cloudShadow: new THREE.Color(0x132436),
    ambientTop: new THREE.Color(0x7ab4d8).multiplyScalar(0.92),
    ambientBottom: new THREE.Color(0x284d66).multiplyScalar(0.74),
    fogColor: new THREE.Color(0x4c7c98).multiplyScalar(0.56),
    lightningColor: new THREE.Color(0xd2f0ff).multiplyScalar(1.40),
    auroraColorA: new THREE.Color(0x5cc4c8),
    auroraColorB: new THREE.Color(0x5e88cc),
    accentColor: new THREE.Color(0x8cc8e0),
    densityScale: 0.66,
    strataScale: 1.60,
    vortexStrength: 0.55,
    hazeAmount: 0.12,
    fogBankDensity: 0.44,
    stormChance: 0.12,
    biolumBoost: 1.04,
    moonVisibility: 0.98,
    billowSharpness: 0.30,
    wispCurl: 1.36,
    cirrusStreaks: 1.52,
    cavernOpenness: 0.92,
    turbulenceFreq: 1.12,
    auroraStrength: 0.18,
    sunDogHalo: 1.35,
    iridescence: 0.92,
    diamondRain: 0.45,
    rainDensity: 0.26,
    spriteStorm: 0.06,
    canyonWallStrength: 0.36,
    castleTowerStrength: 0.34,
    ribbonShearStrength: 1.44,
    starFieldStrength: 0.52,
    lenticularStrength: 0.72,
    mammatusStrength: 0.0,
    waveBillowStrength: 1.22,
    pressureBase: 1.1,
    tempBase: 118,
    windBase: 615,
  },
  {
    id: 4,
    name: 'SULFUR AURORA BELT',
    subtitle: 'Polar Magnetosphere · High-Latitude Aurora Vault',
    skyZenith: new THREE.Color(0x030712).multiplyScalar(0.76),
    skyHorizon: new THREE.Color(0x112536).multiplyScalar(0.78),
    skyAbyss: new THREE.Color(0x040811).multiplyScalar(0.84),
    sunColor: new THREE.Color(0xa6c8d8).multiplyScalar(1.25),
    sunDir: new THREE.Vector3(-0.42, 0.22, -0.88).normalize(),
    cloudLit: new THREE.Color(0x9fb8c2),
    cloudMid: new THREE.Color(0x283e4e),
    cloudShadow: new THREE.Color(0x080f1a),
    ambientTop: new THREE.Color(0x3a8c84).multiplyScalar(0.68),
    ambientBottom: new THREE.Color(0x262448).multiplyScalar(0.66),
    fogColor: new THREE.Color(0x142636).multiplyScalar(0.60),
    lightningColor: new THREE.Color(0xb4dcff).multiplyScalar(1.52),
    auroraColorA: new THREE.Color(0x4cc9b0),
    auroraColorB: new THREE.Color(0x606ec4),
    accentColor: new THREE.Color(0x70c4b8),
    densityScale: 0.82,
    strataScale: 1.22,
    vortexStrength: 0.72,
    hazeAmount: 0.16,
    fogBankDensity: 0.64,
    stormChance: 0.34,
    biolumBoost: 1.42,
    moonVisibility: 0.92,
    billowSharpness: 0.78,
    wispCurl: 1.22,
    cirrusStreaks: 0.42,
    cavernOpenness: 0.88,
    turbulenceFreq: 1.05,
    auroraStrength: 1.15,
    sunDogHalo: 0.0,
    iridescence: 0.32,
    diamondRain: 0.14,
    rainDensity: 0.08,
    spriteStorm: 0.28,
    canyonWallStrength: 0.82,
    castleTowerStrength: 0.68,
    ribbonShearStrength: 0.72,
    starFieldStrength: 1.28,
    lenticularStrength: 0.38,
    mammatusStrength: 0.15,
    waveBillowStrength: 0.78,
    pressureBase: 5.2,
    tempBase: 146,
    windBase: 410,
  },
  {
    id: 5,
    name: 'AMBER ABYSSAL SOUP',
    subtitle: 'Hydrosulfide Canyons · Ochre Crepuscular Shafts',
    skyZenith: new THREE.Color(0x4a2c14).multiplyScalar(1.04),
    skyHorizon: new THREE.Color(0xc48238).multiplyScalar(0.98),
    skyAbyss: new THREE.Color(0x160a03).multiplyScalar(0.90),
    sunColor: new THREE.Color(0xffd68c).multiplyScalar(4.10),
    sunDir: new THREE.Vector3(0.26, 0.44, -0.86).normalize(),
    cloudLit: new THREE.Color(0xf6dcab),
    cloudMid: new THREE.Color(0x8e5222),
    cloudShadow: new THREE.Color(0x1d0e06),
    ambientTop: new THREE.Color(0xbc8646).multiplyScalar(0.86),
    ambientBottom: new THREE.Color(0x5c2b0e).multiplyScalar(0.76),
    fogColor: new THREE.Color(0x7d4c20).multiplyScalar(0.72),
    lightningColor: new THREE.Color(0xffecc0).multiplyScalar(1.50),
    auroraColorA: new THREE.Color(0xdca85c),
    auroraColorB: new THREE.Color(0xb86434),
    accentColor: new THREE.Color(0xdca458),
    densityScale: 1.18,
    strataScale: 0.90,
    vortexStrength: 0.82,
    hazeAmount: 0.44,
    fogBankDensity: 1.18,
    stormChance: 0.46,
    biolumBoost: 1.28,
    moonVisibility: 0.0,
    billowSharpness: 0.78,
    wispCurl: 1.30,
    cirrusStreaks: 0.24,
    cavernOpenness: 0.56,
    turbulenceFreq: 1.08,
    auroraStrength: 0.0,
    sunDogHalo: 0.20,
    iridescence: 0.14,
    diamondRain: 0.0,
    rainDensity: 0.20,
    spriteStorm: 0.14,
    canyonWallStrength: 1.16,
    castleTowerStrength: 0.92,
    ribbonShearStrength: 0.58,
    starFieldStrength: 0.0,
    lenticularStrength: 0.22,
    mammatusStrength: 0.62,
    waveBillowStrength: 0.48,
    pressureBase: 19.8,
    tempBase: 292,
    windBase: 445,
  },
  {
    id: 6,
    name: 'OBSIDIAN SUPERCELL',
    subtitle: 'Mesocyclone Anvil · Towering Storm Castles',
    skyZenith: new THREE.Color(0x0a0d1c).multiplyScalar(0.96),
    skyHorizon: new THREE.Color(0x363e58).multiplyScalar(0.88),
    skyAbyss: new THREE.Color(0x05060c).multiplyScalar(0.90),
    sunColor: new THREE.Color(0xc4d0ec).multiplyScalar(2.35),
    sunDir: new THREE.Vector3(-0.34, 0.38, -0.86).normalize(),
    cloudLit: new THREE.Color(0xc2c8dc),
    cloudMid: new THREE.Color(0x3a4058),
    cloudShadow: new THREE.Color(0x0c0e1a),
    ambientTop: new THREE.Color(0x5c688c).multiplyScalar(0.76),
    ambientBottom: new THREE.Color(0x1f2238).multiplyScalar(0.72),
    fogColor: new THREE.Color(0x23273b).multiplyScalar(0.68),
    lightningColor: new THREE.Color(0xa6e4ff).multiplyScalar(1.65),
    auroraColorA: new THREE.Color(0x6cb8dc),
    auroraColorB: new THREE.Color(0x6c72b8),
    accentColor: new THREE.Color(0x8cc2dc),
    densityScale: 1.30,
    strataScale: 1.18,
    vortexStrength: 1.72,
    hazeAmount: 0.34,
    fogBankDensity: 1.24,
    stormChance: 0.96,
    biolumBoost: 1.48,
    moonVisibility: 0.08,
    billowSharpness: 1.48,
    wispCurl: 1.32,
    cirrusStreaks: 0.22,
    cavernOpenness: 0.48,
    turbulenceFreq: 1.46,
    auroraStrength: 0.06,
    sunDogHalo: 0.0,
    iridescence: 0.06,
    diamondRain: 0.0,
    rainDensity: 1.15,
    spriteStorm: 0.72,
    canyonWallStrength: 1.22,
    castleTowerStrength: 1.48,
    ribbonShearStrength: 0.90,
    starFieldStrength: 0.20,
    lenticularStrength: 0.25,
    mammatusStrength: 1.38,
    waveBillowStrength: 0.68,
    pressureBase: 28.6,
    tempBase: 314,
    windBase: 690,
  },
  {
    id: 7,
    name: 'EMERALD PHOSPHINE DEPTHS',
    subtitle: 'Deep Methane-Slate · Subtle Bioluminescent Abyss',
    skyZenith: new THREE.Color(0x081a20).multiplyScalar(1.04),
    skyHorizon: new THREE.Color(0x2c5c62).multiplyScalar(0.96),
    skyAbyss: new THREE.Color(0x051014).multiplyScalar(0.94),
    sunColor: new THREE.Color(0xd2e6e0).multiplyScalar(2.65),
    sunDir: new THREE.Vector3(0.28, 0.44, -0.85).normalize(),
    cloudLit: new THREE.Color(0xcce0da),
    cloudMid: new THREE.Color(0x2a5258),
    cloudShadow: new THREE.Color(0x08161a),
    ambientTop: new THREE.Color(0x4c8c88).multiplyScalar(0.82),
    ambientBottom: new THREE.Color(0x183c3e).multiplyScalar(0.84),
    fogColor: new THREE.Color(0x1d4248).multiplyScalar(0.74),
    lightningColor: new THREE.Color(0x9ce2dc).multiplyScalar(1.52),
    auroraColorA: new THREE.Color(0x52b8a4),
    auroraColorB: new THREE.Color(0x4a8cb0),
    accentColor: new THREE.Color(0x68b8aa),
    densityScale: 1.12,
    strataScale: 0.96,
    vortexStrength: 0.96,
    hazeAmount: 0.44,
    fogBankDensity: 1.22,
    stormChance: 0.44,
    biolumBoost: 1.62,
    moonVisibility: 0.06,
    billowSharpness: 0.92,
    wispCurl: 1.38,
    cirrusStreaks: 0.34,
    cavernOpenness: 0.58,
    turbulenceFreq: 1.24,
    auroraStrength: 0.34,
    sunDogHalo: 0.08,
    iridescence: 0.36,
    diamondRain: 0.10,
    rainDensity: 0.34,
    spriteStorm: 0.22,
    canyonWallStrength: 1.16,
    castleTowerStrength: 0.98,
    ribbonShearStrength: 0.68,
    starFieldStrength: 0.24,
    lenticularStrength: 0.32,
    mammatusStrength: 0.74,
    waveBillowStrength: 0.56,
    pressureBase: 36.4,
    tempBase: 342,
    windBase: 480,
  },
  {
    id: 8,
    name: 'CRIMSON PLASMA SQUALL',
    subtitle: 'Equatorial Iron-Oxide Superstorm · Red Sprites',
    skyZenith: new THREE.Color(0x140b0c).multiplyScalar(0.96),
    skyHorizon: new THREE.Color(0x7c3828).multiplyScalar(1.04),
    skyAbyss: new THREE.Color(0x280d08).multiplyScalar(1.05),
    sunColor: new THREE.Color(0xf2b080).multiplyScalar(2.95),
    sunDir: new THREE.Vector3(-0.22, 0.28, -0.93).normalize(),
    cloudLit: new THREE.Color(0xebc09a),
    cloudMid: new THREE.Color(0x5e2820),
    cloudShadow: new THREE.Color(0x130808),
    ambientTop: new THREE.Color(0x5a3438).multiplyScalar(0.72),
    ambientBottom: new THREE.Color(0x8c2e16).multiplyScalar(0.95),
    fogColor: new THREE.Color(0x4c221c).multiplyScalar(0.72),
    lightningColor: new THREE.Color(0xffdcb8).multiplyScalar(1.62),
    auroraColorA: new THREE.Color(0xc85848),
    auroraColorB: new THREE.Color(0x5c7eb8),
    accentColor: new THREE.Color(0xc86442),
    densityScale: 1.28,
    strataScale: 1.10,
    vortexStrength: 1.55,
    hazeAmount: 0.36,
    fogBankDensity: 1.24,
    stormChance: 0.88,
    biolumBoost: 1.38,
    moonVisibility: 0.0,
    billowSharpness: 1.42,
    wispCurl: 1.56,
    cirrusStreaks: 0.22,
    cavernOpenness: 0.52,
    turbulenceFreq: 1.55,
    auroraStrength: 0.12,
    sunDogHalo: 0.0,
    iridescence: 0.12,
    diamondRain: 0.0,
    rainDensity: 0.84,
    spriteStorm: 1.20,
    canyonWallStrength: 1.30,
    castleTowerStrength: 1.42,
    ribbonShearStrength: 0.84,
    starFieldStrength: 0.18,
    lenticularStrength: 0.30,
    mammatusStrength: 1.22,
    waveBillowStrength: 0.96,
    pressureBase: 44.2,
    tempBase: 386,
    windBase: 790,
  },
  {
    id: 9,
    name: 'CRYSTAL DIAMOND RAIN',
    subtitle: 'High-Pressure Ice-Slate Spires · Carbon Fall',
    skyZenith: new THREE.Color(0x09132c).multiplyScalar(1.12),
    skyHorizon: new THREE.Color(0x4a6494).multiplyScalar(1.02),
    skyAbyss: new THREE.Color(0x060b1a).multiplyScalar(0.94),
    sunColor: new THREE.Color(0xe6effa).multiplyScalar(3.55),
    sunDir: new THREE.Vector3(0.30, 0.42, -0.86).normalize(),
    cloudLit: new THREE.Color(0xecf2fa),
    cloudMid: new THREE.Color(0x44587e),
    cloudShadow: new THREE.Color(0x0c1324),
    ambientTop: new THREE.Color(0x7494c4).multiplyScalar(0.90),
    ambientBottom: new THREE.Color(0x2c345c).multiplyScalar(0.84),
    fogColor: new THREE.Color(0x2e4066).multiplyScalar(0.68),
    lightningColor: new THREE.Color(0xcce2ff).multiplyScalar(1.62),
    auroraColorA: new THREE.Color(0x6aa8d4),
    auroraColorB: new THREE.Color(0x7c7cb8),
    accentColor: new THREE.Color(0x96bce0),
    densityScale: 1.06,
    strataScale: 0.68,
    vortexStrength: 0.88,
    hazeAmount: 0.30,
    fogBankDensity: 0.96,
    stormChance: 0.56,
    biolumBoost: 1.46,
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
    lenticularStrength: 0.88,
    mammatusStrength: 0.42,
    waveBillowStrength: 0.82,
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
    biolumBoost: 1.18,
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
    lenticularStrength: 1.04,
    mammatusStrength: 0.20,
    waveBillowStrength: 0.92,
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
      lenticularStrength: b0.lenticularStrength,
      mammatusStrength: b0.mammatusStrength,
      waveBillowStrength: b0.waveBillowStrength,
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
      // Let the weather map drift slowly past a stationary craft. Keep
      // travel distances and deliberate biome overrides independent of it.
      const climateTime = elapsedTime * CLOUD_TIME_SCALE;
      const sx = worldPos.x * 0.00032 + climateTime * 0.0019;
      const sy = worldPos.y * 0.00044 + Math.sin(climateTime * 0.009) * 0.32;
      const sz = worldPos.z * 0.00032 - climateTime * 0.0023;

      const f1 = smooth3DNoise(sx, sy, sz);
      const f2 = smooth3DNoise(sx * 0.78 + 19.7, sy * 0.88 - 11.3, sz * 0.78 + 7.9);

      const tx = fract(0.08 + f1 * 1.25 + climateTime * 0.0034 + worldPos.x * 0.000095);
      const ty = fract(0.12 + f2 * 1.25 + climateTime * 0.0025 + worldPos.y * 0.00012 + worldPos.z * 0.000075);

      const introBias = Math.exp(-climateTime * 0.085) * Math.exp(-worldPos.lengthSq() / 1200000);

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
    let lenticularStrength = 0;
    let mammatusStrength = 0;
    let waveBillowStrength = 0;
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
      lenticularStrength += b.lenticularStrength * w;
      mammatusStrength += b.mammatusStrength * w;
      waveBillowStrength += b.waveBillowStrength * w;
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
    c.lenticularStrength = lenticularStrength;
    c.mammatusStrength = mammatusStrength;
    c.waveBillowStrength = waveBillowStrength;
    c.pressure = pressure + Math.sin(worldPos.y * 0.004 + elapsedTime * 0.2) * 0.45;
    c.temp = temp + Math.cos(worldPos.x * 0.003 + elapsedTime * 0.15) * 4.5;
    c.wind = wind + Math.sin(elapsedTime * 0.42 + worldPos.z * 0.002) * 32;

    return c;
  }
}
