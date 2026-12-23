import * as THREE from 'three';
import { DEFAULT_CLOUD_COVER, DEFAULT_CLOUD_HEIGHT } from './world/cloudCover.js';
import { createCloudVolumeTextures } from './world/noiseTextures.js';
import { BIOMES, BiomeDirector } from './world/biomes.js';
import { HDRPipeline, QUALITY_PRESETS } from './rendering/HDRPipeline.js';
import { JovianEcosystem } from './entities/creatures.js';
import { ScenarioMenagerieSystem } from './entities/scenarioCreatures.js';
import { BodyField } from './entities/bodyField.js';
import { EncounterDirector } from './entities/encounterDirector.js';
import { HuntersAndPreySystem } from './entities/huntersAndPrey.js';
import { WeatherField } from './world/weatherField.js';
import { StormAndParticleSystem } from './world/stormsAndParticles.js';
import { VortexStormSystem } from './world/vortexStorms.js';
import { FlightController } from './controls/flightController.js';
import { JovianAudioEngine } from './audio/audioEngine.js';
import { HudController } from './ui/hudController.js';

const _tmpDelta = new THREE.Vector3();
const _tmpRight = new THREE.Vector3();
const _sunPos = new THREE.Vector3();
const _rimPos = new THREE.Vector3();
const _vortexForce = new THREE.Vector3();
const _cloudProbePos = new THREE.Vector3();
const _strikePos = new THREE.Vector3();
const _vistaFwd = new THREE.Vector3();
const _vistaPos = new THREE.Vector3();
const _eclipseDir = new THREE.Vector3(0.36, 0.34, -0.87).normalize();
const _eclipseSide = new THREE.Vector3();
const _eclipseUp = new THREE.Vector3(0, 1, 0);
const _eclipseCopper = new THREE.Color(0xd96832);

// 9 Curated IMAX Scenic Vistas across ALL Vertical Strata + V8 Eclipse, Probe & Alien Menagerie (V key / nextVista())
const SCENIC_VISTAS = [
  {
    name: 'Canyon Wall Overlook',
    biomeIndex: 1, // Great Red Cyclone
    pos: [12, 22, 35],
    lookAt: [160, -15, -460],
  },
  {
    name: 'Stratosphere Breakout',
    biomeIndex: 0, // Ammonia Citadels cloud tops from Exosphere!
    pos: [0, 860, 40],
    lookAt: [110, 745, -520],
  },
  {
    name: 'Boiling Cumulus Sea',
    biomeIndex: 0, // Ammonia Citadels
    pos: [20, 145, 45],
    lookAt: [105, 95, -520],
  },
  {
    name: 'Starry Twilight Cliff',
    biomeIndex: 10, // Cosmos Twilight Canyon
    pos: [-35, -12, 30],
    lookAt: [165, 118, -460],
  },
  {
    name: 'Abyssal Supercell Trench',
    biomeIndex: 6, // Obsidian Supercell deep water-cloud abyss
    pos: [-20, -780, 40],
    lookAt: [95, -720, -410],
    spawnTornado: true,
    triggerLightning: true,
  },
  {
    name: 'Polar Aurora Cathedral',
    biomeIndex: 4, // Sulfur Aurora Belt
    pos: [18, 220, 30],
    lookAt: [-55, 360, -430],
  },
  {
    name: 'Galilean Eclipse Overlook',
    biomeIndex: 0, // Sunlit Ammonia Citadels with lenticular wave-discs & Diamond Ring eclipse!
    pos: [18, 245, 40],
    lookAt: [198, 375, -405],
    triggerEclipse: 0.84,
  },
  {
    name: 'Derelict Descent Probe',
    biomeIndex: 0, // Close-up encounter with the storm-scarred Galileo probe & blinking telemetry beacon!
    pos: [14, 72, 42],
    lookAt: [90, 58, -460],
    stageProbe: true,
  },
  {
    name: 'Alien Menagerie Overlook',
    biomeIndex: 0, // Sunlit close encounter with the Helix Crown, Ion Lattice and Flux Spires!
    pos: [14, 78, 42],
    lookAt: [82, 64, -460],
    stageAliens: true,
  },
];

function computeSpatialPanAndDist(worldPos, camera) {
  if (!worldPos) return { distance: 260, pan: 0 };
  _tmpDelta.copy(worldPos).sub(camera.position);
  const distance = _tmpDelta.length();
  if (distance < 0.001) return { distance: 40, pan: 0 };
  _tmpRight.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
  const pan = THREE.MathUtils.clamp((_tmpDelta.dot(_tmpRight) / distance) * 0.95, -0.95, 0.95);
  return { distance, pan };
}

function computeEffectiveStorm(stormSlider, biomeStormChance) {
  if (stormSlider <= 0.001) return 0;
  return THREE.MathUtils.clamp(
    stormSlider * (0.35 + biomeStormChance * 1.35) + Math.max(0, stormSlider - 0.6) * 0.8,
    0,
    1
  );
}

function showWebGLError() {
  // The illustrated gallery and its fullscreen controls still work without a GPU.
  document.querySelector('.entry-actions').remove();
  document.querySelector('.listening-note').style.visibility = 'hidden';
  document.getElementById('entry-sound').hidden = true;
  const description = document.querySelector('.entry-desc');
  description.setAttribute('role', 'alert');
  description.textContent = 'Explore the three lifeforms below. To fly, open this page in a browser with WebGL 2 and hardware acceleration enabled.';
  new HudController();
}

function init() {
  const canvas = document.getElementById('jovian-canvas');
  if (!canvas) return;

  const isCinemaMode =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('cinema') === '1';

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      powerPreference: 'high-performance',
      antialias: false,
      stencil: false,
      depth: true,
      alpha: false,
      preserveDrawingBuffer: isCinemaMode,
    });
  } catch (err) {
    console.error('Jovian Depths could not initialize WebGL 2.', err);
    showWebGLError();
    return;
  }

  if (!renderer.capabilities.isWebGL2) {
    showWebGLError();
    return;
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping; // Handled in HDRPipeline final AgX pass
  renderer.autoClear = false;

  const scene = new THREE.Scene();

  // Camera matched to HDRPipeline near=0.5, far=2600 depth linearization
  const camera = new THREE.PerspectiveCamera(
    62,
    Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight),
    0.5,
    2600
  );
  camera.position.set(0, 0, 0);
  camera.quaternion.identity();

  // Dynamic Scene Lighting synced every frame to BiomeDirector & Active Lightning Superbolts
  const sunLight = new THREE.DirectionalLight(0xffe1a6, 0.72);
  scene.add(sunLight);
  scene.add(sunLight.target);

  const rimLight = new THREE.DirectionalLight(0xc9b48c, 0.42);
  scene.add(rimLight);
  scene.add(rimLight.target);

  const hemiLight = new THREE.HemisphereLight(0x6da4d6, 0x52301d, 0.95);
  scene.add(hemiLight);

  const ambientLight = new THREE.AmbientLight(0x8a6d52, 0.24);
  scene.add(ambientLight);

  const stormLights = [
    new THREE.PointLight(0x9be2ff, 0, 1450, 1.35),
    new THREE.PointLight(0x9be2ff, 0, 1450, 1.35),
  ];
  for (const l of stormLights) {
    scene.add(l);
  }

  // Mutable User Settings (aligned with index.html initial slider values)
  const settings = {
    stormSlider: 0.45,
    densityMultiplier: 1.0,
    cloudCover: DEFAULT_CLOUD_COVER,
    cloudHeight: DEFAULT_CLOUD_HEIGHT,
    turbulenceMultiplier: 1.0,
    fxMultiplier: 1.0,
    windMultiplier: 1.0,
    exposure: 1.15,
    bloomStrength: 0.68,
    biolumMultiplier: 1.2,
    musicVolume: 0.65,
    sfxVolume: 0.8,
  };

  // Core Subsystems
  const cloudTextures = createCloudVolumeTextures();
  const pipeline = new HDRPipeline(renderer, cloudTextures);
  pipeline.resize(window.innerWidth, window.innerHeight);

  const biomeDirector = new BiomeDirector();
  const textureLoader = new THREE.TextureLoader();
  const ecosystem = new JovianEcosystem(scene, textureLoader);
  const scenarioMenagerie = new ScenarioMenagerieSystem(scene);
  const huntersAndPrey = new HuntersAndPreySystem(scene, textureLoader);
  const bodies = new BodyField();
  const encounters = new EncounterDirector(ecosystem, scenarioMenagerie, huntersAndPrey);
  const weather = new WeatherField();
  const stormSystem = new StormAndParticleSystem(scene, textureLoader, pipeline.cloudFieldUniforms);
  const vortexSystem = new VortexStormSystem(scene, cloudTextures, textureLoader);
  const audio = new JovianAudioEngine();

  let elapsed = 0;
  let lastFrameMs = performance.now();
  let lastEcoResult = { nearbyBioCount: 14 };
  let lastMenagerieResult = {
    nearbyBioCount: 0,
    probeDistance: 9999,
    probePos: null,
    probeBeaconPulse: 0,
  };
  let lastHuntResult = { nearbyBioCount: 0, activeHuntCount: 0, huntStrikeEvent: null };
  let lastVortexResult = { nearestVortexDist: 9999, vortexIntensity: 0, activeVortexCount: 0 };
  let lastStormResult = {
    activeBolts: [],
    lightningFlash: 0,
    newBoltEvent: null,
    newBolideEvent: null,
    auroraPulse: 0,
  };
  let nextAmbientSignalTime = 9.0;
  let nextProbeTelemetryTime = 4.0;
  let cameraCloudDensity = 0;
  let currentVistaIndex = -1;
  let pendingVistaBoltTimer = null;

  // Live Galilean Moon Eclipse state machine (~every 3.5 min organically, 38s smooth quintic arc)
  const eclipseState = {
    active: false,
    elapsed: 0,
    duration: 38.0,
    amount: 0,
    peakAmount: 1.0,
    nextAutoTime: 195.0,
    manualOverride: null, // Optional { amount, sweep } override for deterministic Cinema Mode
  };

  const quintic = (t) => {
    const u = THREE.MathUtils.clamp(t, 0, 1);
    return u * u * u * (u * (u * 6 - 15) + 10);
  };

  const updateEclipseState = (dt, nowElapsed, biome) => {
    let sweep = 0;
    if (eclipseState.manualOverride !== null) {
      eclipseState.amount = THREE.MathUtils.clamp(eclipseState.manualOverride.amount ?? 0, 0, 1);
      sweep = eclipseState.manualOverride.sweep ?? 0;
    } else {
      if (!eclipseState.active && nowElapsed >= eclipseState.nextAutoTime) {
        eclipseState.active = true;
        eclipseState.elapsed = 0;
        eclipseState.duration = 38.0;
        eclipseState.peakAmount = 0.96;
        eclipseState.nextAutoTime = nowElapsed + 210.0 + Math.random() * 45.0;
      }

      if (eclipseState.active) {
        eclipseState.elapsed += dt;
        const t = eclipseState.elapsed;
        const dur = eclipseState.duration;
        const riseEnd = dur * 0.34;
        const holdEnd = dur * 0.62;
        if (t >= dur) {
          eclipseState.active = false;
          eclipseState.amount = 0;
        } else if (t < riseEnd) {
          eclipseState.amount = quintic(t / riseEnd) * eclipseState.peakAmount;
        } else if (t < holdEnd) {
          eclipseState.amount = eclipseState.peakAmount;
        } else {
          eclipseState.amount = (1.0 - quintic((t - holdEnd) / (dur - holdEnd))) * eclipseState.peakAmount;
        }
        sweep = (t / dur) * 2.0 - 1.0; // -1 -> +1 across transit arc
      } else {
        eclipseState.amount = 0;
      }
    }

    // Sweep eclipse shadow cone direction gently across Jupiter's sun vector
    if (biome?.sunDir) {
      _eclipseSide.crossVectors(_eclipseUp, biome.sunDir);
      if (_eclipseSide.lengthSq() < 1e-4) _eclipseSide.set(1, 0, 0);
      _eclipseSide.normalize();
      _eclipseDir
        .copy(biome.sunDir)
        .addScaledVector(_eclipseSide, sweep * 0.24)
        .normalize();
    }

    return eclipseState.amount;
  };

  const sampleCloudAt = (worldPos, biome, effectiveStorm) =>
    pipeline.sampleApproxCloudDensity(worldPos, biome, {
      weather, effectiveStorm,
      turbulenceMultiplier: settings.turbulenceMultiplier,
      densityMultiplier: settings.densityMultiplier,
      cloudCover: settings.cloudCover,
      cloudHeight: settings.cloudHeight,
    });

  // Strength of the drifting cloud front at a point near the camera.
  const frontNear = (pos) => pipeline.frontStrength(pos.x + flight.worldOffset.x, pos.z + flight.worldOffset.z);

  let hud = null;
  const flight = new FlightController(camera, canvas, {
    canSteer: () => hud?.entryDismissed && !hud.controlsOpen,
    onModeChange: (isAutopilot) => {
      hud?.setAutopilotState(isAutopilot);
    },
  });

  // Lightning may only leave from, and land in, the clouds that are really there.
  stormSystem.strikes.cloudAt = (pos) => sampleCloudAt(_strikePos.copy(pos).add(flight.worldOffset), biomeDirector.current,
    computeEffectiveStorm(settings.stormSlider, biomeDirector.current.stormChance));

  encounters.cloudAt = stormSystem.strikes.cloudAt;

  // Custom materials read their own incident light. Bind their color uniforms
  // once so deep dives and eclipses affect them just like the scene lights.
  const faunaLights = [ecosystem, scenarioMenagerie, huntersAndPrey].map(system => {
    const prefix = system === scenarioMenagerie ? 'uSc' : 'u';
    const color = name => system.sharedUniforms[prefix + name].value;
    return {
      sun: color('SunColor'), top: color('AmbientTop'), bottom: color('AmbientBottom'),
      sky: color('SkyZenith'), horizon: color('SkyHorizon'), haze: color('FogColor'),
    };
  });
  const syncSceneLights = (biome, effectiveStorm, activeBolts, auroraPulse = 0, altitudeY = 0, eclipseAmount = 0) => {
    const abyssDepth = THREE.MathUtils.clamp((-altitudeY - 340) / 860, 0, 1);
    const stratFactor = THREE.MathUtils.clamp((altitudeY - 340) / 560, 0, 1);
    const eclipseDim = THREE.MathUtils.lerp(1.0, 0.12, eclipseAmount);
    const eclipseAmbDim = THREE.MathUtils.lerp(1.0, 0.34, eclipseAmount);
    const penumbraCopper = Math.sin(eclipseAmount * Math.PI) * 0.65;
    const sunAltAtten = THREE.MathUtils.lerp(1.0, 0.08, abyssDepth) * eclipseDim;
    const ambAltAtten = THREE.MathUtils.lerp(1.0, 0.24, abyssDepth) * eclipseAmbDim;

    // Keep sun direction anchored to camera so directional speculars & shadows stay uniform everywhere
    _sunPos.copy(biome.sunDir).multiplyScalar(650).add(camera.position);
    sunLight.position.copy(_sunPos);
    sunLight.target.position.copy(camera.position);
    sunLight.target.updateMatrixWorld();

    // biome.sunColor already carries HDR intensity (~2.6..5.4); scale smoothly for balanced PBR response
    sunLight.color.copy(biome.sunColor);
    if (penumbraCopper > 0.02) {
      sunLight.color.lerp(_eclipseCopper, penumbraCopper * 0.45);
    }
    sunLight.intensity = (0.64 + stratFactor * 0.16) * (1.0 - effectiveStorm * 0.30) * sunAltAtten;
    for (const light of faunaLights) {
      light.sun.copy(sunLight.color).multiplyScalar(sunAltAtten);
      light.top.copy(biome.ambientTop).multiplyScalar(ambAltAtten);
      light.bottom.copy(biome.ambientBottom).multiplyScalar(ambAltAtten);
      light.sky.copy(biome.skyZenith).multiplyScalar(ambAltAtten);
      light.horizon.copy(biome.skyHorizon).multiplyScalar(ambAltAtten);
      light.haze.copy(biome.fogColor).multiplyScalar(ambAltAtten);
    }

    // Subtle grazing horizon rim light from opposite side for dramatic creature silhouettes
    _rimPos.set(-biome.sunDir.x, -biome.sunDir.y * 0.35 + 0.25, -biome.sunDir.z)
      .normalize()
      .multiplyScalar(550)
      .add(camera.position);
    rimLight.position.copy(_rimPos);
    rimLight.target.position.copy(camera.position);
    rimLight.target.updateMatrixWorld();
    rimLight.color.copy(biome.skyHorizon);
    if (biome.accentColor) {
      rimLight.color.lerp(biome.accentColor, 0.22);
    }
    if (penumbraCopper > 0.02) {
      rimLight.color.lerp(_eclipseCopper, penumbraCopper * 0.72);
    }
    rimLight.intensity = 0.38 * ambAltAtten * (1.0 + penumbraCopper * 0.4);

    hemiLight.color.copy(biome.ambientTop);
    const auroraGlow = ((biome.auroraStrength ?? 0) + auroraPulse * 0.65) * settings.fxMultiplier;
    if (biome.auroraColorA && auroraGlow > 0.02) {
      hemiLight.color.lerp(biome.auroraColorA, Math.min(0.42, auroraGlow * 0.26));
    }
    hemiLight.groundColor.copy(biome.ambientBottom);
    hemiLight.intensity = (0.90 + Math.min(0.26, auroraGlow * 0.14)) * ambAltAtten;

    ambientLight.color.copy(biome.fogColor);
    ambientLight.intensity = 0.22 * ambAltAtten;

    // Sync top 2 active lightning bolts into dynamic HDR point lights illuminating glossy Medusas & Floaters
    const boltBoost = 1.0 + abyssDepth * 0.75;
    for (let i = 0; i < stormLights.length; i++) {
      const bolt = activeBolts?.[i];
      if (bolt && bolt.intensity > 0.02) {
        stormLights[i].position.copy(bolt.pos);
        stormLights[i].color.copy(bolt.color);
        stormLights[i].intensity = bolt.intensity * 18.0 * boltBoost;
      } else {
        stormLights[i].intensity = 0;
      }
    }
  };

  const triggerLightningAction = () => {
    // With no cloud of our own in reach, the storm on the horizon answers.
    const evt = stormSystem.triggerSuperbolt(camera.position, flight.forward, biomeDirector.current)
      ?? pipeline.strikeFarStorm(flight.forward);
    if (evt) {
      audio.playThunder(evt);
    }
    return evt;
  };

  const signalColony = () => {
    const pos = ecosystem.signalColony(camera.position);
    const { distance, pan } = computeSpatialPanAndDist(pos, camera);
    audio.playResonance({ pan, distance, sizeScale: 1.05, manual: true });
    return pos;
  };

  const triggerBolideAction = () => {
    if (typeof stormSystem.triggerBolide !== 'function') return null;
    const evt = stormSystem.triggerBolide(camera.position, flight.forward, biomeDirector.current);
    hud?.pulseFxIndicator();
    if (evt) {
      audio.playBolideBoom(evt);
    }
    return evt;
  };

  const triggerEclipseAction = (options = {}) => {
    const opts = typeof options === 'number' ? { amount: options, instant: true } : (options || {});
    const instant = Boolean(opts.instant);
    const peak = THREE.MathUtils.clamp(Number(opts.peak ?? opts.amount ?? 1.0), 0.15, 1.0);
    const duration = Math.max(12.0, Number(opts.duration) || 38.0);

    eclipseState.active = true;
    eclipseState.duration = duration;
    eclipseState.peakAmount = peak;
    if (instant) {
      const targetAmt = THREE.MathUtils.clamp(Number(opts.amount ?? peak), 0.0, peak);
      const riseEnd = duration * 0.34;
      if (targetAmt >= peak * 0.99) {
        eclipseState.elapsed = duration * 0.44;
      } else {
        // Invert quintic ramp cleanly so next frame continues smoothly from exact targetAmt with zero jump
        let lo = 0;
        let hi = 1;
        const normTarget = targetAmt / Math.max(0.001, peak);
        for (let iter = 0; iter < 12; iter++) {
          const mid = 0.5 * (lo + hi);
          if (quintic(mid) < normTarget) lo = mid;
          else hi = mid;
        }
        eclipseState.elapsed = 0.5 * (lo + hi) * riseEnd;
      }
      updateEclipseState(0, elapsed, biomeDirector.current);
      eclipseState.amount = targetAmt;
    } else {
      eclipseState.elapsed = 0;
      eclipseState.amount = 0.02;
    }
    eclipseState.nextAutoTime = elapsed + 210.0;
    hud?.pulseFxIndicator();
    return {
      active: eclipseState.active,
      eclipseAmount: eclipseState.amount,
      duration: eclipseState.duration,
    };
  };

  const triggerAtmosphericEventAction = () => {
    // Occasionally initiate a breathtaking Galilean Moon Eclipse when clicking Atmospheric Event in sunlit skies!
    const domId = biomeDirector.current.dominant?.id ?? 0;
    const sunlitBiome = domId === 0 || domId === 1 || domId === 2 || domId === 3 || domId === 10;
    if (!eclipseState.active && sunlitBiome && Math.random() < 0.22) {
      triggerEclipseAction({ instant: false, peak: 0.96, duration: 36.0 });
      return { type: 'eclipse', eclipseAmount: eclipseState.amount };
    }

    let evt = null;
    if (typeof stormSystem.triggerAtmosphericEvent === 'function') {
      evt = stormSystem.triggerAtmosphericEvent(camera.position, flight.forward, biomeDirector.current);
    } else {
      evt = stormSystem.triggerSuperbolt(camera.position, flight.forward, biomeDirector.current);
      if (evt) evt = { type: 'superbolt', ...evt };
    }
    hud?.pulseFxIndicator();
    if (evt) {
      audio.playAtmosphericEvent(evt);
    }
    return evt;
  };

  const triggerHuntAction = () => {
    encounters.huntTime = 9;
    huntersAndPrey.triggerHuntShowcase(camera.position, flight.forward);
    hud?.pulseHuntIndicator();
    audio.playHuntLaunch({ pan: 0, distance: 210 });
  };

  const stepBiomeAction = (delta) => {
    const count = BIOMES.length;
    if (count === 0) return;
    const currentIdx = biomeDirector.overrideIndex ?? biomeDirector.current.dominant?.id ?? 0;
    const nextIdx = (currentIdx + delta + count) % count;
    // Gradual, natural atmospheric front transition (never hard-cut on user step)
    biomeDirector.setOverride(nextIdx);
    hud?.setActiveBiomeChip(nextIdx, BIOMES[nextIdx]?.name || '');
  };

  const nextVistaAction = (indexOrOpts = null, maybeOpts = null) => {
    let targetIdx;
    let opts = {};
    if (typeof indexOrOpts === 'number' && Number.isFinite(indexOrOpts)) {
      targetIdx = ((Math.floor(indexOrOpts) % SCENIC_VISTAS.length) + SCENIC_VISTAS.length) % SCENIC_VISTAS.length;
      opts = (maybeOpts && typeof maybeOpts === 'object') ? maybeOpts : {};
    } else {
      targetIdx = (currentVistaIndex + 1) % SCENIC_VISTAS.length;
      opts = (indexOrOpts && typeof indexOrOpts === 'object') ? indexOrOpts : {};
    }

    currentVistaIndex = targetIdx;
    const vista = SCENIC_VISTAS[targetIdx];
    const instant = Boolean(opts.instant);
    const biomeIdx = BIOMES[vista.biomeIndex] ? vista.biomeIndex : Math.min(vista.biomeIndex, BIOMES.length - 1);

    // Reset vertical floating-origin wrap so each curated vista lands in its exact atmospheric stratum
    flight.worldOffset.y = 0;

    // Set vista biome (gradual atmospheric front on user V press; instant when QA passes { instant: true })
    biomeDirector.setOverride(biomeIdx, { instant });
    if (instant) {
      for (let i = 0; i < BIOMES.length; i++) {
        biomeDirector.weights[i] = i === biomeIdx ? 1 : 0;
        if (biomeDirector.targetWeights) biomeDirector.targetWeights[i] = i === biomeIdx ? 1 : 0;
      }
      const snapped = biomeDirector.update(flight.worldPosition, elapsed, 0.016);
      const effStorm = computeEffectiveStorm(settings.stormSlider, snapped.stormChance);
      syncSceneLights(snapped, effStorm, lastStormResult.activeBolts, lastStormResult.auroraPulse || 0, vista.pos[1]);
    }
    hud?.setActiveBiomeChip(biomeIdx, BIOMES[biomeIdx]?.name || '');

    // Ensure arrival position is guaranteed clear-air (< 0.05 cloud density) even after floating-origin wraps
    const targetBiome = BIOMES[biomeIdx] || biomeDirector.current;
    const effStorm = computeEffectiveStorm(settings.stormSlider, targetBiome.stormChance);
    let arrX = vista.pos[0];
    let arrY = vista.pos[1];
    let arrZ = vista.pos[2];
    _cloudProbePos.set(arrX + flight.worldOffset.x, arrY + flight.worldOffset.y, arrZ + flight.worldOffset.z);
    let arrDensity = sampleCloudAt(_cloudProbePos, targetBiome, effStorm);
    if (arrDensity >= 0.05) {
      let bestD = arrDensity;
      for (const dy of [0, -28, 28, -56, 56]) {
        for (const dx of [0, 48, -48, 96, -96]) {
          for (const dz of [0, 48, -48]) {
            _cloudProbePos.set(
              vista.pos[0] + dx + flight.worldOffset.x,
              vista.pos[1] + dy + flight.worldOffset.y,
              vista.pos[2] + dz + flight.worldOffset.z
            );
            const d = sampleCloudAt(_cloudProbePos, targetBiome, effStorm);
            if (d < bestD) {
              bestD = d;
              arrX = vista.pos[0] + dx;
              arrY = vista.pos[1] + dy;
              arrZ = vista.pos[2] + dz;
            }
          }
        }
        if (bestD < 0.02) break;
      }
      arrDensity = bestD;
    }

    // Smooth IMAX glide (or instant snap) to curated framing
    const arrivalPos = [arrX, arrY, arrZ];
    flight.glideToVista(arrivalPos, vista.lookAt, { duration: instant ? 0 : 1.85, instant });
    if (instant) {
      cameraCloudDensity = arrDensity;
      pipeline.resetHistory?.();
    }
    hud?.announceVista(vista.name);

    // Stage vista-specific storm spectacles cleanly along the vista sightline
    if (pendingVistaBoltTimer) {
      clearTimeout(pendingVistaBoltTimer);
      pendingVistaBoltTimer = null;
    }
    _vistaPos.set(arrX, arrY, arrZ);
    _vistaFwd.set(
      vista.lookAt[0] - arrX,
      vista.lookAt[1] - arrY,
      vista.lookAt[2] - arrZ
    ).normalize();

    if (vista.spawnTornado) {
      vortexSystem.spawnShowcaseVortex(_vistaPos, _vistaFwd);
    }
    if (vista.stageProbe) {
      scenarioMenagerie.stageProbeVista(_vistaPos, _vistaFwd);
      audio.playProbeTelemetry({ pan: 0.28, distance: 78 });
      nextProbeTelemetryTime = elapsed + 10.5;
    }
    encounters.vista(vista.stageAliens ? scenarioMenagerie.stageAlienVista(_vistaPos, _vistaFwd, camera.aspect, instant) : []);
    if (instant) encounters.firstFrame = true;
    else if (vista.stageAliens) flight.linger = flight.vistaHoldTimer = 11; // hover while they fly in
    if (typeof vista.triggerEclipse === 'number') {
      triggerEclipseAction({ instant: true, amount: vista.triggerEclipse, peak: 0.96, duration: 38.0 });
    } else if (instant && eclipseState.active) {
      eclipseState.active = false;
      eclipseState.amount = 0;
    }
    if (vista.triggerLightning) {
      if (instant) {
        stormSystem.triggerSuperbolt(_vistaPos, _vistaFwd, biomeDirector.current);
      } else {
        pendingVistaBoltTimer = setTimeout(() => {
          pendingVistaBoltTimer = null;
          triggerLightningAction();
        }, 1250);
      }
    }

    return {
      index: targetIdx,
      name: vista.name,
      biomeIndex: biomeIdx,
      pos: arrivalPos,
      lookAt: [...vista.lookAt],
      cloudDensity: arrDensity,
    };
  };

  const unlockAudioAndSync = () => {
    audio.unlock().then((ok) => {
      hud?.setAudioState(ok && audio.isEnabled());
    });
    hud?.setAudioState(true);
  };

  let pendingFeature = null;
  hud = new HudController({
    biomes: BIOMES,
    onFeature: (kind) => {
      pendingFeature = kind;
    },
    onEnterManual: (sound) => {
      if (sound) unlockAudioAndSync();
      flight.setAutopilot(false);
    },
    onEnterCruise: (sound) => {
      if (sound) unlockAudioAndSync();
      flight.setAutopilot(true);
    },
    onReturnToTitle: () => {
      if (audio.isEnabled()) audio.setEnabled(false);
      hud.setAudioState(false);
    },
    onToggleAutopilot: () => {
      const next = flight.toggleAutopilot();
      hud.setAutopilotState(next);
    },
    onToggleAudio: () => {
      if (!audio.unlocked) {
        unlockAudioAndSync();
        return;
      }
      const enabled = audio.toggle();
      hud.setAudioState(enabled);
    },
    onSelectBiome: (idxOrNull) => {
      if (idxOrNull === null || idxOrNull === undefined) {
        biomeDirector.setOverride(null);
      } else if (BIOMES[idxOrNull]) {
        biomeDirector.setOverride(idxOrNull);
      }
    },
    onStepBiome: stepBiomeAction,
    onRenderScale: scale => pipeline.setRenderScale(scale),
    onSelectQuality: (quality) => {
      if (QUALITY_PRESETS[quality]) {
        pipeline.setQuality(quality);
      }
    },
    onTriggerLightning: triggerLightningAction,
    onSignalColony: signalColony,
    onTriggerAtmosphericEvent: triggerAtmosphericEventAction,
    onTriggerHunt: triggerHuntAction,
    onNextVista: () => nextVistaAction(),
    onStormChange: (v) => {
      settings.stormSlider = v;
    },
    onDensityChange: (v) => {
      settings.densityMultiplier = v;
    },
    onCoverChange: (v) => {
      settings.cloudCover = v;
    },
    onHeightChange: (v) => {
      settings.cloudHeight = v;
    },
    onPrecipitationChange: (value) => { weather.mode = value; },
    onTurbulenceChange: (v) => {
      settings.turbulenceMultiplier = v;
    },
    onFxChange: (v) => {
      settings.fxMultiplier = v;
    },
    onWindChange: (v) => {
      settings.windMultiplier = v;
    },
    onExposureChange: (v) => {
      settings.exposure = v;
    },
    onBloomChange: (v) => {
      settings.bloomStrength = v;
    },
    onBiolumChange: (v) => {
      settings.biolumMultiplier = v;
    },
    onMusicVolumeChange: (v) => {
      settings.musicVolume = v;
      audio.setMusicVolume(v);
    },
    onSfxVolumeChange: (v) => {
      settings.sfxVolume = v;
      audio.setSfxVolume(v);
    },
  });

  // Responsive Window Resize
  const onResize = () => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    pipeline.resize(w, h);
  };
  window.addEventListener('resize', onResize);

  // Render one synced biome step immediately so frame 0 lighting & uniforms are crisp
  const initialBiome = biomeDirector.update(flight.worldPosition, 0, 0.016);
  const initialStorm = computeEffectiveStorm(settings.stormSlider, initialBiome.stormChance);
  syncSceneLights(initialBiome, initialStorm, []);

  // Expose Director / Automation Verification API on window.__JOVIAN__
  window.__JOVIAN__ = {
    setBiome(idxOrNull, options = {}) {
      const parsed = idxOrNull === 'auto' || idxOrNull === null || idxOrNull === undefined
        ? null
        : Number(idxOrNull);
      if (parsed !== null && !BIOMES[parsed]) return false;

      const instant = typeof options === 'object' && options !== null
        ? Boolean(options.instant)
        : false;

      biomeDirector.setOverride(parsed, { instant });
      if (instant) {
        if (parsed !== null) {
          for (let i = 0; i < BIOMES.length; i++) {
            biomeDirector.weights[i] = i === parsed ? 1 : 0;
            if (biomeDirector.targetWeights) biomeDirector.targetWeights[i] = i === parsed ? 1 : 0;
          }
        }
        const snapped = biomeDirector.update(flight.worldPosition, elapsed, 10.0);
        const effStorm = computeEffectiveStorm(settings.stormSlider, snapped.stormChance);
        syncSceneLights(snapped, effStorm, lastStormResult.activeBolts, lastStormResult.auroraPulse || 0);
        pipeline.resetHistory?.();
      }
      hud.setActiveBiomeChip(parsed, parsed !== null ? BIOMES[parsed]?.name : '');
      return true;
    },
    setQuality(q) {
      if (!QUALITY_PRESETS[q]) return false;
      pipeline.setQuality(q);
      hud.setActiveQualityChip(q);
      return true;
    },
    triggerLightning() {
      return triggerLightningAction();
    },
    signalColony,
    triggerWhaleCall: signalColony, // Compatibility for existing cinema scripts.
    triggerAtmosphericEvent() {
      return triggerAtmosphericEventAction();
    },
    triggerBolide() {
      return triggerBolideAction();
    },
    triggerEclipse(opts) {
      return triggerEclipseAction(opts);
    },
    triggerHunt() {
      triggerHuntAction();
    },
    spawnTornado() {
      return vortexSystem.spawnShowcaseVortex(camera.position, flight.forward);
    },
    nextVista(indexOrOpts, maybeOpts) {
      return nextVistaAction(indexOrOpts, maybeOpts);
    },
    flyIntoCloud(mode = 'inside') {
      const biome = biomeDirector.current;
      const effStorm = computeEffectiveStorm(settings.stormSlider, biome.stormChance);
      const wantClear = mode === 'clear';
      let bestScore = wantClear ? Infinity : -1;
      let bestX = camera.position.x;
      let bestY = camera.position.y;
      let bestZ = camera.position.z;

      // Search navigable mid-canyon volume around camera for guaranteed dense cloud bank core (or clear vista)
      const baseX = camera.position.x;
      const baseY = camera.position.y;
      const baseZ = camera.position.z;
      for (let dy = -220; dy <= 220; dy += 44) {
        for (let dx = -300; dx <= 300; dx += 60) {
          for (let dz = -440; dz <= 80; dz += 52) {
            _cloudProbePos.set(
              baseX + dx + flight.worldOffset.x,
              baseY + dy + flight.worldOffset.y,
              baseZ + dz + flight.worldOffset.z
            );
            const d = sampleCloudAt(_cloudProbePos, biome, effStorm);
            if (wantClear ? d < bestScore : d > bestScore) {
              bestScore = d;
              bestX = baseX + dx;
              bestY = baseY + dy;
              bestZ = baseZ + dz;
            }
          }
        }
      }

      if (mode === 'entering') {
        // Walk outward from the dense cloud core to find the wispy entry boundary (~0.25..0.48)
        let entryX = bestX;
        let entryY = bestY;
        let entryZ = bestZ + 120;
        let foundWall = false;
        let closestDiff = Infinity;

        const rays = [
          [0, 0, 1],
          [0.707, 0, 0.707],
          [-0.707, 0, 0.707],
          [1, 0, 0],
          [-1, 0, 0],
          [0, -0.35, 0.937],
          [0, 0.35, 0.937],
        ];
        for (const [rx, ry, rz] of rays) {
          for (let dist = 35; dist <= 260; dist += 15) {
            const cx = bestX + rx * dist;
            const cy = bestY + ry * dist;
            const cz = bestZ + rz * dist;
            _cloudProbePos.set(
              cx + flight.worldOffset.x,
              cy + flight.worldOffset.y,
              cz + flight.worldOffset.z
            );
            const d = sampleCloudAt(_cloudProbePos, biome, effStorm);
            if (d >= 0.25 && d <= 0.48) {
              entryX = cx;
              entryY = cy;
              entryZ = cz;
              foundWall = true;
              break;
            }
            const diff = Math.abs(d - 0.36);
            if (diff < closestDiff) {
              closestDiff = diff;
              entryX = cx;
              entryY = cy;
              entryZ = cz;
            }
          }
          if (foundWall) break;
        }

        flight.teleport(entryX, entryY, entryZ);
        flight.lookAt(bestX, bestY, bestZ);
      } else {
        flight.teleport(bestX, bestY, bestZ);
        flight.lookAt(bestX + 20, bestY + 12, bestZ - 260);
      }

      flight.setAutopilot(false);
      hud.setAutopilotState(false);
      cameraCloudDensity = sampleCloudAt(flight.worldPosition, biome, effStorm);
      pipeline.resetHistory?.();
      return {
        mode,
        pos: [camera.position.x, camera.position.y, camera.position.z],
        cloudDensity: cameraCloudDensity,
      };
    },
    setTurbulence(v) {
      const clamped = THREE.MathUtils.clamp(Number(v) || 1.0, 0.3, 2.0);
      settings.turbulenceMultiplier = clamped;
      hud.setSliderValue('turbulence', clamped);
      return clamped;
    },
    setFx(v) {
      const clamped = THREE.MathUtils.clamp(Number(v) ?? 1.0, 0.0, 2.0);
      settings.fxMultiplier = clamped;
      hud.setSliderValue('fx', clamped);
      return clamped;
    },
    dismissEntry() {
      hud.dismissEntry();
    },
    setAutopilot(bool) {
      flight.setAutopilot(Boolean(bool));
      hud.setAutopilotState(flight.autopilot);
    },
    setHudVisible(bool) {
      hud.setHudVisible(Boolean(bool));
    },
    teleport(x, y, z) {
      flight.teleport(Number(x) || 0, Number(y) || 0, Number(z) || 0);
      pipeline.resetHistory?.();
    },
    lookAt(x, y, z) {
      flight.lookAt(Number(x) || 0, Number(y) || 0, Number(z) || 0);
    },
    focusSpecimen(kind = 'crown') {
      const spec = scenarioMenagerie.getSpecimenPose(kind);
      if (!spec) return null;
      encounters.feature(scenarioMenagerie.getSpecimen(kind));
      const [px, py, pz] = spec.pos;
      const [fx, fy, fz] = spec.forward;
      const fwd = new THREE.Vector3(fx, fy, fz).normalize();
      const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0));
      if (right.lengthSq() < 1e-4) right.set(1, 0, 0);
      else right.normalize();
      const dist = Math.max(44, spec.scale * 1.45);
      // Place camera at a heroic front-three-quarter angle so we verify both silhouette & forward heading
      const cx = px + fwd.x * dist * 0.62 + right.x * dist * 0.78;
      const cy = py + dist * 0.16;
      const cz = pz + fwd.z * dist * 0.62 + right.z * dist * 0.78;
      flight.setAutopilot(false);
      hud.setAutopilotState(false);
      flight.teleport(cx, cy, cz);
      flight.lookAt(px, py, pz);
      pipeline.resetHistory?.();
      return { ...spec, cameraPos: [cx, cy, cz] };
    },
    goToStratum(stratumKey) {
      const key = String(stratumKey || '').toLowerCase();
      const presets = {
        stratosphere: { y: 860, lookDy: -115, biome: 0 },
        exosphere: { y: 920, lookDy: -140, biome: 0 },
        ammonia: { y: 185, lookDy: -35, biome: 0 },
        canyon: { y: 18, lookDy: -22, biome: 1 },
        abyss: { y: -790, lookDy: 45, biome: 6 },
      };
      const cfg = presets[key] || presets.canyon;
      flight.worldOffset.y = 0;
      flight.teleport(camera.position.x, cfg.y, camera.position.z);
      flight.lookAt(camera.position.x + 90, cfg.y + cfg.lookDy, camera.position.z - 460);
      if (typeof cfg.biome === 'number') {
        biomeDirector.setOverride(cfg.biome, { instant: true });
        hud.setActiveBiomeChip(cfg.biome);
      }
      pipeline.resetHistory?.();
      return { stratum: key, altitudeY: flight.worldPosition.y };
    },
    getState() {
      const cur = biomeDirector.current;
      const dom = cur.dominant;
      const totalBio =
        (lastEcoResult.nearbyBioCount || 0) +
        (lastHuntResult.nearbyBioCount || 0) +
        (lastMenagerieResult.nearbyBioCount || 0);
      const altY = flight.worldPosition.y;
      const stratum =
        altY >= 600
          ? 'EXOSPHERE'
          : altY >= 140
            ? 'UPPER AMMONIA DECK'
            : altY >= -420
              ? 'HYDROSULFIDE CANYON'
              : 'ABYSSAL WATER SUPERCELL';
      return {
        biomeCount: BIOMES.length,
        biomeIndex: dom?.id ?? 0,
        biomeName: dom?.name ?? '',
        biomeOverride: biomeDirector.overrideIndex,
        transitioningTo: cur.transitioningTo ?? null,
        transitionProgress: cur.transitionProgress ?? 1,
        fogBankDensity: cur.fogBankDensity ?? 1,
        weights: cur.weights ? Array.from(cur.weights) : null,
        quality: pipeline.quality,
        renderScale: pipeline.renderScale,
        renderSize: [pipeline.width, pipeline.height],
        dynamicVolScale: Number(pipeline.dynamicVolScale.toFixed(3)),
        isAutoScaled: pipeline.isAutoScaled,
        autopilot: flight.autopilot,
        hudVisible: hud.hudVisible,
        audioEnabled: audio.isEnabled(),
        entryDismissed: hud.entryDismissed,
        cameraPos: [camera.position.x, camera.position.y, camera.position.z],
        forward: [flight.forward.x, flight.forward.y, flight.forward.z],
        worldOffset: [flight.worldOffset.x, flight.worldOffset.y, flight.worldOffset.z],
        altitudeY: Number(altY.toFixed(1)),
        stratum,
        effectiveStorm: computeEffectiveStorm(settings.stormSlider, cur.stormChance),
        activeBoltCount: lastStormResult.activeBolts?.length || 0,
        auroraPulse: lastStormResult.auroraPulse || 0,
        eclipseAmount: Number(eclipseState.amount.toFixed(3)),
        nearbyBioCount: totalBio,
        activeHuntCount: lastHuntResult.activeHuntCount || 0,
        menagerieLoadedCount: scenarioMenagerie.getLoadedCount(),
        probeDistance: Number((lastMenagerieResult.probeDistance ?? 9999).toFixed(1)),
        nearestVortexDist: lastVortexResult.nearestVortexDist ?? 9999,
        vortexIntensity: lastVortexResult.vortexIntensity ?? 0,
        activeVortexCount: lastVortexResult.activeVortexCount ?? 0,
        cameraCloudDensity,
        vistaIndex: currentVistaIndex,
        vistaCount: SCENIC_VISTAS.length,
        fps: hud.currentFps,
        settings: { ...settings },
      };
    },
  };

  // Optional deep-link inspection query (?specimen=crown|lattice|spire|probe|encounter)
  const initialSpecimenParam =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('specimen')?.toLowerCase() || ''
      : '';
  let pendingSpecimenFocus = initialSpecimenParam;

  // Main Animation Loop (pauses cleanly when tab is hidden so background tabs use 0% GPU)
  let rafId = 0;
  function animate(nowMs) {
    rafId = requestAnimationFrame(animate);
    // Prime the temporal buffers, then hold the opening composition while the
    // illustrated guide is up. Deep links still need frames to load their models.
    if (document.hidden || hud.controlsOpen || (!hud.entryDismissed && !pendingSpecimenFocus && elapsed > 0.45)) {
      lastFrameMs = nowMs;
      return;
    }

    const rawDt = (nowMs - lastFrameMs) * 0.001;
    lastFrameMs = nowMs;
    const dt = Math.min(Math.max(rawDt, 0.0005), 0.06);
    elapsed += dt;

    try {
      // Steer only towards an established silhouette in the previous frame.
      const showcaseTarget = flight.autopilot ? encounters.showcaseTarget : null;

      // 2. Sample cyclonic vortex wind force & update 6DoF flight & world position
      const prevEffectiveStorm = computeEffectiveStorm(
        settings.stormSlider,
        biomeDirector.current.stormChance
      );
      _vortexForce.set(0, 0, 0);
      vortexSystem.sampleWindForce(camera.position, _vortexForce);
      flight.update(dt, elapsed, {
        stormIntensity: prevEffectiveStorm,
        gust: weather.gust,
        turbulence: settings.turbulenceMultiplier,
        windMultiplier: settings.windMultiplier,
        showcaseTarget,
        clearance: encounters.clearance,
        sunDir: biomeDirector.current.sunDir,
        vortexForce: _vortexForce,
        cameraCloudDensity,
      });
      // The predators detect a wrapped origin from the camera step. Everything
      // else that owns world positions follows it here, before it is updated.
      if (flight.lastOriginShift.lengthSq() > 0) {
        for (const system of [ecosystem, scenarioMenagerie, encounters, stormSystem, vortexSystem, weather]) {
          system.shiftOrigin(flight.lastOriginShift);
        }
      }

      // 3. Update infinite 3D procedural biome blending, live Galilean Eclipse & local cloud density
      const altitudeY = flight.worldPosition.y;
      const biome = biomeDirector.update(flight.worldPosition, elapsed, dt);
      const eclipseAmount = updateEclipseState(dt, elapsed, biome);
      const effectiveStorm = computeEffectiveStorm(settings.stormSlider, biome.stormChance);
      weather.update(dt, flight.worldPosition, biome, effectiveStorm, settings);
      const rawCloudDensity = sampleCloudAt(flight.worldPosition, biome, effectiveStorm);
      cameraCloudDensity += (rawCloudDensity - cameraCloudDensity) * (1.0 - Math.exp(-dt * 4.5));

      // 4. Update atmospheric storms, meteor bolides, sprites/jets, diamond rain, virga, vapor wisps & particles
      lastStormResult = stormSystem.update(
        dt,
        elapsed,
        camera.position,
        flight.velocity,
        flight.forward,
        biome,
        effectiveStorm,
        settings.windMultiplier,
        flight.boostAmount,
        settings.fxMultiplier,
        settings.turbulenceMultiplier,
        cameraCloudDensity,
        altitudeY,
        weather
      ) || lastStormResult;

      const auroraPulse = lastStormResult.auroraPulse || 0;

      const farThunder = pipeline.updateFarStorms(dt, effectiveStorm, flight.forward);
      if (farThunder) audio.playThunder(farThunder);
      if (lastStormResult.newBoltEvent) {
        audio.playThunder(lastStormResult.newBoltEvent);
      }
      if (lastStormResult.newBolideEvent) {
        audio.playBolideBoom(lastStormResult.newBolideEvent);
      }

      // 4b. Update colossal Jovian mesocyclone tornado funnels (connecting infinite cloud decks)
      lastVortexResult = vortexSystem.update(
        dt,
        elapsed,
        camera.position,
        biome,
        effectiveStorm,
        settings.windMultiplier,
        settings.fxMultiplier,
        lastStormResult.activeBolts,
        frontNear
      ) || lastVortexResult;

      // 5. Update colossal Jovian ecosystem, Scenario 3D Hero Menagerie (GLBs + Galileo Probe) & Hunters vs Prey
      // Note: systems apply biome.biolumBoost internally to biolumMult
      lastEcoResult = ecosystem.update(
        dt,
        elapsed,
        camera.position,
        biome,
        effectiveStorm,
        settings.biolumMultiplier,
        lastStormResult.activeBolts,
        weather
      ) || lastEcoResult;

      if (pendingFeature && scenarioMenagerie.crowns[0]?.worldPos.lengthSq() > 0) {
        encounters.feature(scenarioMenagerie.stageFeatured(pendingFeature, camera));
        pendingFeature = null;
        pipeline.resetHistory();
      }
      lastMenagerieResult = scenarioMenagerie.update(
        dt,
        elapsed,
        camera.position,
        biome,
        effectiveStorm,
        settings.biolumMultiplier,
        lastStormResult.activeBolts,
        altitudeY,
        weather
      ) || lastMenagerieResult;

      if (pendingSpecimenFocus) {
        if (pendingSpecimenFocus === 'encounter') {
          if (scenarioMenagerie.getLoadedCount() >= 3) {
            pendingSpecimenFocus = '';
            hud.dismissEntry();
            hud.setHudVisible(false);
            flight.setAutopilot(false);
            hud.setAutopilotState(false);
            nextVistaAction(SCENIC_VISTAS.length - 1, { instant: true });
          }
        } else {
          const spec = scenarioMenagerie.getSpecimenPose(pendingSpecimenFocus);
          if (spec && (spec.pos[0] !== 0 || spec.pos[1] !== 0 || spec.pos[2] !== 0)) {
            const targetKind = pendingSpecimenFocus;
            pendingSpecimenFocus = '';
            hud.dismissEntry();
            hud.setHudVisible(false);
            biomeDirector.setOverride(0, { instant: true });
            window.__JOVIAN__.focusSpecimen(targetKind);
          }
        }
      }

      lastHuntResult = huntersAndPrey.update(
        dt,
        elapsed,
        camera.position,
        biome,
        effectiveStorm,
        settings.biolumMultiplier,
        lastStormResult.activeBolts,
        flight.forward,
        weather
      ) || lastHuntResult;
      encounters.update(camera, dt, effectiveStorm, eclipseAmount);
      bodies.update(encounters.catalog, camera, dt, weather.gust, settings.biolumMultiplier);
      weather.trackWake(dt, encounters.lead);

      if (lastHuntResult.huntStrikeEvent) {
        const { distance, pan } = computeSpatialPanAndDist(lastHuntResult.huntStrikeEvent.pos, camera);
        audio.playHuntStrike({
          pan,
          distance,
          intensity: lastHuntResult.huntStrikeEvent.intensity ?? 1.0,
        });
      }

      // Occasional radio telemetry from the nearby descent probe.
      if (
        lastMenagerieResult.probeDistance < 240 &&
        lastMenagerieResult.probePos &&
        elapsed >= nextProbeTelemetryTime
      ) {
        const { distance, pan } = computeSpatialPanAndDist(lastMenagerieResult.probePos, camera);
        audio.playProbeTelemetry({ pan, distance });
        nextProbeTelemetryTime = elapsed + 9.0 + Math.random() * 5.0;
      }

      const totalNearbyBio =
        (lastEcoResult.nearbyBioCount || 0) +
        (lastHuntResult.nearbyBioCount || 0) +
        (lastMenagerieResult.nearbyBioCount || 0);

      // Ambient signals from nearby colonies.
      if (elapsed >= nextAmbientSignalTime && encounters.showcaseTarget) {
        const { distance, pan } = computeSpatialPanAndDist(encounters.showcaseTarget, camera);
        if (distance < 380) {
          const source = encounters.lead.actor;
          if (source.uniforms?.uScSignal) scenarioMenagerie.response.signal(source, elapsed);
          audio.playResonance({
            pan,
            distance,
            sizeScale: 0.8 + Math.random() * 0.65,
            manual: false,
          });
          nextAmbientSignalTime = elapsed + 13 + Math.random() * 11;
        } else {
          nextAmbientSignalTime = elapsed + 4.0;
        }
      }

      // 6. Sync scene PBR lights + storm point lights + spatial altitude/eclipse-reactive audio modulation
      syncSceneLights(biome, effectiveStorm, lastStormResult.activeBolts, auroraPulse, altitudeY, eclipseAmount);
      audio.update(dt, {
        speed: flight.speed,
        boostAmount: flight.boostAmount,
        stormIntensity: effectiveStorm,
        windMultiplier: settings.windMultiplier * weather.jet,
        auroraStrength: (biome.auroraStrength ?? 0) + auroraPulse * 0.65,
        diamondRain: weather.diamond,
        rainDensity: weather.density,
        rainProfile: weather.rain,
        fxMultiplier: settings.fxMultiplier,
        nearestVortexDist: lastVortexResult.nearestVortexDist ?? 9999,
        vortexIntensity: lastVortexResult.vortexIntensity ?? 0,
        cameraCloudDensity,
        altitudeY,
        eclipseAmount,
      });

      // 7. Adapt the rendering budget separately from the simulation clock.
      pipeline.updateAdaptivePerformance(rawDt * 1000, dt);
      camera.updateMatrixWorld();
      pipeline.render(scene, camera, {
        time: elapsed,
        biome,
        weather,
        probe: scenarioMenagerie.probe,
        bodies,
        biolumMultiplier: settings.biolumMultiplier,
        worldOffset: flight.worldOffset,
        altitudeY,
        densityMultiplier: settings.densityMultiplier,
        cloudCover: settings.cloudCover,
        cloudHeight: settings.cloudHeight,
        turbulenceMultiplier: settings.turbulenceMultiplier,
        fxMultiplier: settings.fxMultiplier,
        auroraPulse,
        eclipseAmount,
        eclipseDir: _eclipseDir,
        windMultiplier: settings.windMultiplier,
        effectiveStorm,
        cameraCloudDensity,
        activeBolts: lastStormResult.activeBolts || [],
        boltLightVolume: stormSystem.boltLightVolume,
        exposure: settings.exposure,
        bloomStrength: settings.bloomStrength,
        boostAmount: flight.boostAmount,
        lightningFlash: lastStormResult.lightningFlash || 0,
      });

      // 8. Update HUD telemetry (altitude stratum, barometric pressure, eclipse badge & AUTO HDR badge)
      hud.updateTelemetry(dt, nowMs, {
        biome,
        windMultiplier: settings.windMultiplier * weather.jet,
        nearbyBioCount: totalNearbyBio,
        autopilot: flight.autopilot,
        boostAmount: flight.boostAmount,
        effectiveStorm,
        lightningFlash: lastStormResult.lightningFlash || 0,
        altitudeY,
        eclipseAmount,
        heading: THREE.MathUtils.radToDeg(Math.atan2(flight.forward.x, -flight.forward.z)),
        autoScaled: pipeline.isAutoScaled,
        width: pipeline.width,
        height: pipeline.height,
        frameSeconds: rawDt,
      });
    } catch (err) {
      // Keep animation loop resilient if any transient frame exception occurs
      console.error('[Jovian Depths] Frame error:', err);
    }
  }

  if (isCinemaMode) {
    // Deterministic 1080p Cinematic Capture Mode (?cinema=1)
    pipeline.autoScaleEnabled = false;
    pipeline.setQuality('cinematic');
    pipeline.resize(window.innerWidth, window.innerHeight);
    flight.setAutopilot(false);
    hud.dismissEntry();
    hud.setHudVisible(false);
    for (const sel of ['#entry-overlay', '#telemetry', '.hud-toolbar', '#controls-hint', '#reticle', '#director-panel']) {
      const node = document.querySelector(sel);
      if (node) node.style.display = 'none';
    }

    const _cinLookMat = new THREE.Matrix4();
    const _cinTarget = new THREE.Vector3();
    const _cinUp = new THREE.Vector3(0, 1, 0);
    const _cinBankQ = new THREE.Quaternion();
    const _cinAxisZ = new THREE.Vector3(0, 0, 1);
    const _cinPrevPos = new THREE.Vector3();
    let _cinHasPrevPos = false;
    let _cinPixelBuf = null;

    const cinemaStep = (dtSec = 1 / 30) => {
      const dt = Math.min(Math.max(Number(dtSec) || 1 / 30, 0.001), 0.06);
      elapsed += dt;
      const altitudeY = flight.worldPosition.y;
      const biome = biomeDirector.update(flight.worldPosition, elapsed, dt);
      const eclipseAmount = updateEclipseState(dt, elapsed, biome);
      const effectiveStorm = computeEffectiveStorm(settings.stormSlider, biome.stormChance);
      weather.update(dt, flight.worldPosition, biome, effectiveStorm, settings);
      const rawCloudDensity = sampleCloudAt(flight.worldPosition, biome, effectiveStorm);
      cameraCloudDensity += (rawCloudDensity - cameraCloudDensity) * (1.0 - Math.exp(-dt * 4.5));

      lastStormResult = stormSystem.update(
        dt,
        elapsed,
        camera.position,
        flight.velocity,
        flight.forward,
        biome,
        effectiveStorm,
        settings.windMultiplier,
        flight.boostAmount,
        settings.fxMultiplier,
        settings.turbulenceMultiplier,
        cameraCloudDensity,
        altitudeY,
        weather
      ) || lastStormResult;

      pipeline.updateFarStorms(dt, effectiveStorm, flight.forward);
      const auroraPulse = lastStormResult.auroraPulse || 0;

      lastVortexResult = vortexSystem.update(
        dt,
        elapsed,
        camera.position,
        biome,
        effectiveStorm,
        settings.windMultiplier,
        settings.fxMultiplier,
        lastStormResult.activeBolts,
        frontNear
      ) || lastVortexResult;

      lastEcoResult = ecosystem.update(
        dt,
        elapsed,
        camera.position,
        biome,
        effectiveStorm,
        settings.biolumMultiplier,
        lastStormResult.activeBolts,
        weather
      ) || lastEcoResult;

      lastMenagerieResult = scenarioMenagerie.update(
        dt,
        elapsed,
        camera.position,
        biome,
        effectiveStorm,
        settings.biolumMultiplier,
        lastStormResult.activeBolts,
        altitudeY,
        weather
      ) || lastMenagerieResult;

      lastHuntResult = huntersAndPrey.update(
        dt,
        elapsed,
        camera.position,
        biome,
        effectiveStorm,
        settings.biolumMultiplier,
        lastStormResult.activeBolts,
        flight.forward,
        weather
      ) || lastHuntResult;
      encounters.update(camera, dt, effectiveStorm, eclipseAmount);
      bodies.update(encounters.catalog, camera, dt, weather.gust, settings.biolumMultiplier);
      weather.trackWake(dt, encounters.lead);

      syncSceneLights(biome, effectiveStorm, lastStormResult.activeBolts, auroraPulse, altitudeY, eclipseAmount);
      camera.updateMatrixWorld();
      pipeline.render(scene, camera, {
        time: elapsed,
        biome,
        weather,
        probe: scenarioMenagerie.probe,
        bodies,
        biolumMultiplier: settings.biolumMultiplier,
        worldOffset: flight.worldOffset,
        altitudeY,
        densityMultiplier: settings.densityMultiplier,
        cloudCover: settings.cloudCover,
        cloudHeight: settings.cloudHeight,
        turbulenceMultiplier: settings.turbulenceMultiplier,
        fxMultiplier: settings.fxMultiplier,
        auroraPulse,
        eclipseAmount,
        eclipseDir: _eclipseDir,
        windMultiplier: settings.windMultiplier,
        effectiveStorm,
        cameraCloudDensity,
        activeBolts: lastStormResult.activeBolts || [],
        boltLightVolume: stormSystem.boltLightVolume,
        exposure: settings.exposure,
        bloomStrength: settings.bloomStrength,
        boostAmount: flight.boostAmount,
        lightningFlash: lastStormResult.lightningFlash || 0,
        captureMode: true,
      });
      return { elapsed, cameraCloudDensity, eclipseAmount };
    };

    window.__JOVIAN_CINEMA__ = {
      isReady() {
        return {
          loadedCount: scenarioMenagerie.getLoadedCount(),
          ready: scenarioMenagerie.getLoadedCount() >= 4,
          skyReady: pipeline.paintedSky.settled,
          width: renderer.domElement.width,
          height: renderer.domElement.height,
        };
      },
      setQuality(q = 'cinematic') {
        pipeline.autoScaleEnabled = false;
        pipeline.setQuality(q);
        pipeline.resize(window.innerWidth, window.innerHeight);
      },
      setBiome(idx, instant = false) {
        const parsed = idx === null || idx === 'auto' ? null : Number(idx);
        biomeDirector.setOverride(parsed, { instant: Boolean(instant) });
        if (instant && typeof parsed === 'number' && BIOMES[parsed]) {
          for (let i = 0; i < BIOMES.length; i++) {
            biomeDirector.weights[i] = i === parsed ? 1 : 0;
            if (biomeDirector.targetWeights) biomeDirector.targetWeights[i] = i === parsed ? 1 : 0;
          }
          biomeDirector.update(flight.worldPosition, elapsed, 0.001);
        }
      },
      setSettings(partial = {}) {
        Object.assign(settings, partial);
      },
      setEclipse(amount = null, sweep = 0) {
        if (amount === null || amount === undefined) {
          eclipseState.manualOverride = null;
          eclipseState.active = false;
          eclipseState.amount = 0;
        } else {
          eclipseState.manualOverride = { amount: Number(amount), sweep: Number(sweep) || 0 };
        }
      },
      setPose({ pos, lookAt, roll = 0, fov = 62, dt = 1 / 30, resetVelocity = false } = {}) {
        flight.worldOffset.set(0, 0, 0);
        if (Array.isArray(pos) && pos.length === 3) {
          camera.position.set(pos[0], pos[1], pos[2]);
        }
        flight.worldPosition.copy(camera.position);
        if (resetVelocity || !_cinHasPrevPos) {
          flight.velocity.set(0, 0, -24);
          _cinPrevPos.copy(camera.position);
          _cinHasPrevPos = true;
        } else {
          const invDt = 1 / Math.max(dt, 0.005);
          flight.velocity.subVectors(camera.position, _cinPrevPos).multiplyScalar(invDt);
          if (flight.velocity.lengthSq() > 140 * 140) {
            flight.velocity.setLength(140);
          }
          _cinPrevPos.copy(camera.position);
        }
        flight.speed = flight.velocity.length();
        if (Array.isArray(lookAt) && lookAt.length === 3) {
          _cinTarget.set(lookAt[0], lookAt[1], lookAt[2]);
          _cinLookMat.lookAt(camera.position, _cinTarget, _cinUp);
          camera.quaternion.setFromRotationMatrix(_cinLookMat);
          if (roll) {
            _cinBankQ.setFromAxisAngle(_cinAxisZ, roll);
            camera.quaternion.multiply(_cinBankQ);
          }
        }
        flight.forward.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
        if (Math.abs(camera.fov - fov) > 0.01) {
          camera.fov = fov;
          camera.updateProjectionMatrix();
        }
        camera.updateMatrixWorld();
      },
      resetHistory() {
        cameraCloudDensity = 0;
        pipeline.resetHistory?.();
      },
      sampleCloud(pos, biomeIdx = 0) {
        const b = BIOMES[biomeIdx] || biomeDirector.current;
        _cloudProbePos.set(pos[0], pos[1], pos[2]);
        return sampleCloudAt(_cloudProbePos, b, computeEffectiveStorm(settings.stormSlider, b.stormChance));
      },
      findClearCorridor(startPos, endPos, biomeIdx = 0) {
        const b = BIOMES[biomeIdx] || biomeDirector.current;
        const effStorm = computeEffectiveStorm(settings.stormSlider, b.stormChance);
        let bestDx = 0;
        let bestDz = 0;
        let bestScore = Infinity;
        for (let dx = -360; dx <= 360; dx += 60) {
          for (let dz = -360; dz <= 360; dz += 60) {
            let score = 0;
            for (let s = 0; s <= 6; s++) {
              const u = s / 6;
              _cloudProbePos.set(
                startPos[0] + (endPos[0] - startPos[0]) * u + dx,
                startPos[1] + (endPos[1] - startPos[1]) * u,
                startPos[2] + (endPos[2] - startPos[2]) * u + dz
              );
              const d = sampleCloudAt(_cloudProbePos, b, effStorm);
              score += d * d;
            }
            if (score < bestScore) {
              bestScore = score;
              bestDx = dx;
              bestDz = dz;
            }
          }
        }
        return { dx: bestDx, dz: bestDz, avgDensity: Math.sqrt(bestScore / 7) };
      },
      stageProbeVista() {
        return scenarioMenagerie.stageProbeVista(camera.position, flight.forward);
      },
      stageAlienVista() {
        encounters.vista(scenarioMenagerie.stageAlienVista(camera.position, flight.forward, camera.aspect, true));
        encounters.firstFrame = true;
      },
      stageLeviathanAt(posArr, yawRad = 0) {
        if (!scenarioMenagerie.crowns.length) return false;
        const w = scenarioMenagerie.crowns[0];
        const ang = w.startAngle + elapsed * w.orbitSpeed;
        const offX = Math.cos(ang) * w.orbitRx + Math.sin(ang * 0.5) * 22.0;
        const offY = Math.sin(ang * 1.45) * w.orbitRy;
        const offZ = Math.sin(ang) * w.orbitRz;
        w.anchor.set(posArr[0] - offX, posArr[1] - offY, posArr[2] - offZ);
        return true;
      },
      stageDrifterAt(posArr) {
        if (!scenarioMenagerie.lattices.length) return false;
        const n = scenarioMenagerie.lattices[0];
        n.basePos.set(posArr[0], posArr[1], posArr[2]);
        return true;
      },
      stageGlidersAt(posArr) {
        const mf = scenarioMenagerie.spireFormation;
        if (!mf.members.length) return false;
        const lead = mf.members[0];
        const ang = mf.startAngle + elapsed * mf.orbitSpeed - lead.arcLag;
        const offX = Math.cos(ang) * mf.orbitRx + Math.sin(ang * 0.5) * 22.0 + lead.lateralOff * Math.sin(ang);
        const offY = Math.sin(ang * 1.45) * mf.orbitRy + lead.vertOff;
        const offZ = Math.sin(ang) * mf.orbitRz - lead.lateralOff * Math.cos(ang);
        mf.anchor.set(posArr[0] - offX, posArr[1] - offY, posArr[2] - offZ);
        return true;
      },
      getSpecimenPose(kind) {
        return scenarioMenagerie.getSpecimenPose(kind);
      },
      triggerBolide() {
        return stormSystem.triggerBolide(camera.position, flight.forward, biomeDirector.current);
      },
      triggerAtmosphericEvent() {
        if (typeof stormSystem.triggerAtmosphericEvent === 'function') {
          return stormSystem.triggerAtmosphericEvent(camera.position, flight.forward, biomeDirector.current);
        }
        return stormSystem.triggerSuperbolt(camera.position, flight.forward, biomeDirector.current);
      },
      triggerHunt() {
        encounters.huntTime = 9;
        huntersAndPrey.triggerHuntShowcase(camera.position, flight.forward);
      },
      triggerLightning() {
        return stormSystem.triggerSuperbolt(camera.position, flight.forward, biomeDirector.current);
      },
      spawnTornado() {
        return vortexSystem.spawnShowcaseVortex(camera.position, flight.forward);
      },
      strikeFarStorm: () => pipeline.strikeFarStorm(flight.forward),
      step: cinemaStep,
      async stepAndUpload(dtSec, ingestUrl) {
        cinemaStep(dtSec);
        const gl = renderer.getContext();
        const w = renderer.domElement.width;
        const h = renderer.domElement.height;
        const need = w * h * 4;
        if (!_cinPixelBuf || _cinPixelBuf.length !== need) {
          _cinPixelBuf = new Uint8Array(need);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, _cinPixelBuf);
        const res = await fetch(ingestUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: _cinPixelBuf,
        });
        if (!res.ok) throw new Error(`Ingest HTTP ${res.status}`);
        return true;
      },
    };
  } else {
    rafId = requestAnimationFrame(animate);
  }

  // Clean disposal on page unload
  window.addEventListener('beforeunload', () => {
    if (pendingVistaBoltTimer) clearTimeout(pendingVistaBoltTimer);
    cancelAnimationFrame(rafId);
    window.removeEventListener('resize', onResize);
    flight.dispose();
    scenarioMenagerie.dispose();
    huntersAndPrey.dispose?.();
    vortexSystem.dispose();
    hud.dispose();
    audio.dispose();
    renderer.dispose();
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
