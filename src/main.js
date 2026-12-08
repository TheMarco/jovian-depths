import * as THREE from 'three';
import { createCloudVolumeTextures } from './world/noiseTextures.js';
import { BIOMES, BiomeDirector } from './world/biomes.js';
import { HDRPipeline, QUALITY_PRESETS, sampleApproxCloudDensity } from './rendering/HDRPipeline.js';
import { JovianEcosystem } from './entities/creatures.js';
import { HuntersAndPreySystem } from './entities/huntersAndPrey.js';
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
const _vistaFwd = new THREE.Vector3();
const _vistaPos = new THREE.Vector3();

// 6 Curated IMAX Scenic Vistas across ALL 4 Vertical Strata (V key / window.__JOVIAN__.nextVista())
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

function showWebGLError(message) {
  const overlay = document.getElementById('entry-overlay');
  if (!overlay) return;
  overlay.classList.remove('is-hidden');
  overlay.innerHTML = `
    <div class="entry-card">
      <p class="entry-eyebrow">WEBGL2 INITIALIZATION</p>
      <h2 class="entry-title">JOVIAN DEPTHS</h2>
      <p class="entry-desc">${message}</p>
    </div>
  `;
}

function init() {
  const canvas = document.getElementById('jovian-canvas');
  if (!canvas) return;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      powerPreference: 'high-performance',
      antialias: false,
      stencil: false,
      depth: true,
      alpha: false,
    });
  } catch (err) {
    showWebGLError(`Unable to initialize WebGL2 HDR graphics context: ${err?.message || 'Unknown error'}`);
    return;
  }

  if (!renderer.capabilities.isWebGL2) {
    showWebGLError('This volumetric HDR simulation requires a WebGL2-capable browser and GPU.');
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
  const huntersAndPrey = new HuntersAndPreySystem(scene);
  const stormSystem = new StormAndParticleSystem(scene);
  const vortexSystem = new VortexStormSystem(scene, cloudTextures);
  const audio = new JovianAudioEngine();

  let elapsed = 0;
  let lastFrameMs = performance.now();
  let lastEcoResult = { nearbyBioCount: 14, nearestCreaturePos: null, sonarTriggeredWhale: false };
  let lastHuntResult = { nearbyBioCount: 0, activeHuntCount: 0, huntStrikeEvent: null };
  let lastVortexResult = { nearestVortexDist: 9999, vortexIntensity: 0, activeVortexCount: 0 };
  let lastStormResult = {
    activeBolts: [],
    lightningFlash: 0,
    newBoltEvent: null,
    sonar: { origin: new THREE.Vector3(), radius: 0, strength: 0, active: false },
    auroraPulse: 0,
  };
  let nextAmbientWhaleTime = 9.0;
  let cameraCloudDensity = 0;
  let currentVistaIndex = -1;
  let pendingVistaBoltTimer = null;

  const sampleCloudAt = (worldPos, biome, timeSec, windMult, effStorm) => {
    if (typeof pipeline.sampleApproxCloudDensity === 'function') {
      const v = pipeline.sampleApproxCloudDensity(worldPos, biome, timeSec, windMult, effStorm);
      if (Number.isFinite(v)) return THREE.MathUtils.clamp(v, 0, 1);
    }
    const v = sampleApproxCloudDensity(
      worldPos,
      biome?.strataScale ?? 1.0,
      biome?.cavernOpenness ?? 0.7,
      timeSec,
      windMult,
      effStorm
    );
    return Number.isFinite(v) ? THREE.MathUtils.clamp(v, 0, 1) : 0;
  };

  let hud = null;
  const flight = new FlightController(camera, canvas, {
    onModeChange: (isAutopilot) => {
      hud?.setAutopilotState(isAutopilot);
    },
  });

  const syncSceneLights = (biome, effectiveStorm, activeBolts, auroraPulse = 0, altitudeY = 0) => {
    const abyssDepth = THREE.MathUtils.clamp((-altitudeY - 340) / 860, 0, 1);
    const stratFactor = THREE.MathUtils.clamp((altitudeY - 340) / 560, 0, 1);
    const sunAltAtten = THREE.MathUtils.lerp(1.0, 0.08, abyssDepth);
    const ambAltAtten = THREE.MathUtils.lerp(1.0, 0.24, abyssDepth);

    // Keep sun direction anchored to camera so directional speculars & shadows stay uniform everywhere
    _sunPos.copy(biome.sunDir).multiplyScalar(650).add(camera.position);
    sunLight.position.copy(_sunPos);
    sunLight.target.position.copy(camera.position);
    sunLight.target.updateMatrixWorld();

    // biome.sunColor already carries HDR intensity (~2.6..5.4); scale smoothly for balanced PBR response
    sunLight.color.copy(biome.sunColor);
    sunLight.intensity = (0.64 + stratFactor * 0.16) * (1.0 - effectiveStorm * 0.30) * sunAltAtten;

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
    rimLight.intensity = 0.38 * ambAltAtten;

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

  const triggerSonarAction = () => {
    stormSystem.triggerSonar(camera.position, flight.forward);
    hud?.pulseSonarIndicator();
    const totalBio = (lastEcoResult.nearbyBioCount || 0) + (lastHuntResult.nearbyBioCount || 0);
    audio.playSonar(totalBio || 6);
  };

  const triggerLightningAction = () => {
    const evt = stormSystem.triggerSuperbolt(camera.position, flight.forward, biomeDirector.current);
    if (evt) {
      audio.playThunder(evt);
    }
    return evt;
  };

  const triggerWhaleAction = () => {
    const pos = ecosystem.triggerWhaleCall(camera.position);
    const { distance, pan } = computeSpatialPanAndDist(pos, camera);
    audio.playWhaleCall({ pan, distance, sizeScale: 1.05, manual: true });
    return pos;
  };

  const triggerAtmosphericEventAction = () => {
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
    let arrDensity = sampleCloudAt(_cloudProbePos, targetBiome, elapsed, settings.windMultiplier, effStorm);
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
            const d = sampleCloudAt(_cloudProbePos, targetBiome, elapsed, settings.windMultiplier, effStorm);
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

  hud = new HudController({
    onEnterManual: () => {
      unlockAudioAndSync();
      flight.setAutopilot(false);
    },
    onEnterCruise: () => {
      unlockAudioAndSync();
      flight.setAutopilot(true);
    },
    onTriggerSonar: triggerSonarAction,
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
    onSelectQuality: (quality) => {
      if (QUALITY_PRESETS[quality]) {
        pipeline.setQuality(quality);
      }
    },
    onTriggerLightning: triggerLightningAction,
    onTriggerWhale: triggerWhaleAction,
    onTriggerAtmosphericEvent: triggerAtmosphericEventAction,
    onTriggerHunt: triggerHuntAction,
    onNextVista: () => nextVistaAction(),
    onStormChange: (v) => {
      settings.stormSlider = v;
    },
    onDensityChange: (v) => {
      settings.densityMultiplier = v;
    },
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
    triggerSonar() {
      triggerSonarAction();
    },
    triggerWhaleCall() {
      return triggerWhaleAction();
    },
    triggerAtmosphericEvent() {
      return triggerAtmosphericEventAction();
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
            const d = sampleCloudAt(_cloudProbePos, biome, elapsed, settings.windMultiplier, effStorm);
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
            const d = sampleCloudAt(_cloudProbePos, biome, elapsed, settings.windMultiplier, effStorm);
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
      cameraCloudDensity = sampleCloudAt(
        flight.worldPosition,
        biome,
        elapsed,
        settings.windMultiplier,
        effStorm
      );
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
      const totalBio = (lastEcoResult.nearbyBioCount || 0) + (lastHuntResult.nearbyBioCount || 0);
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
        sonarActive: Boolean(lastStormResult.sonar?.active),
        nearbyBioCount: totalBio,
        activeHuntCount: lastHuntResult.activeHuntCount || 0,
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

  // Main Animation Loop (pauses cleanly when tab is hidden so background tabs use 0% GPU)
  let rafId = 0;
  function animate(nowMs) {
    rafId = requestAnimationFrame(animate);
    if (document.hidden) {
      lastFrameMs = nowMs;
      return;
    }

    const rawDt = (nowMs - lastFrameMs) * 0.001;
    lastFrameMs = nowMs;
    const dt = Math.min(Math.max(rawDt, 0.0005), 0.06);
    elapsed += dt;

    try {
      // 1. Query showcase target from ecosystem for graceful Autopilot Cruise framing
      const showcaseTarget = flight.autopilot ? ecosystem.getShowcaseTarget(camera.position) : null;

      // 2. Sample cyclonic vortex wind force & update 6DoF flight & world position
      const prevEffectiveStorm = computeEffectiveStorm(
        settings.stormSlider,
        biomeDirector.current.stormChance
      );
      _vortexForce.set(0, 0, 0);
      vortexSystem.sampleWindForce(camera.position, _vortexForce);
      flight.update(dt, elapsed, {
        stormIntensity: prevEffectiveStorm,
        windMultiplier: settings.windMultiplier,
        showcaseTarget,
        sunDir: biomeDirector.current.sunDir,
        vortexForce: _vortexForce,
        cameraCloudDensity,
      });

      // 3. Update infinite 3D procedural biome blending & probe live local cloud density at camera
      const altitudeY = flight.worldPosition.y;
      const biome = biomeDirector.update(flight.worldPosition, elapsed, dt);
      const effectiveStorm = computeEffectiveStorm(settings.stormSlider, biome.stormChance);
      const rawCloudDensity = sampleCloudAt(
        flight.worldPosition,
        biome,
        elapsed,
        settings.windMultiplier,
        effectiveStorm
      );
      cameraCloudDensity += (rawCloudDensity - cameraCloudDensity) * (1.0 - Math.exp(-dt * 4.5));

      // 4. Update atmospheric storms, sprites/jets, diamond rain, virga, vapor wisps, sonar & particles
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
        altitudeY
      ) || lastStormResult;

      const auroraPulse = lastStormResult.auroraPulse || 0;

      if (lastStormResult.newBoltEvent) {
        audio.playThunder(lastStormResult.newBoltEvent);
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
        lastStormResult.activeBolts
      ) || lastVortexResult;

      // 5. Update colossal Jovian ecosystem (biome-endemic mega-fauna) & high-speed Hunters vs Prey
      // Note: both systems apply biome.biolumBoost internally to biolumMult
      lastEcoResult = ecosystem.update(
        dt,
        elapsed,
        camera.position,
        biome,
        lastStormResult.sonar,
        effectiveStorm,
        settings.biolumMultiplier,
        lastStormResult.activeBolts
      ) || lastEcoResult;

      lastHuntResult = huntersAndPrey.update(
        dt,
        elapsed,
        camera.position,
        biome,
        lastStormResult.sonar,
        effectiveStorm,
        settings.biolumMultiplier,
        lastStormResult.activeBolts,
        flight.forward
      ) || lastHuntResult;

      if (lastHuntResult.huntStrikeEvent) {
        const { distance, pan } = computeSpatialPanAndDist(lastHuntResult.huntStrikeEvent.pos, camera);
        audio.playHuntStrike({
          pan,
          distance,
          intensity: lastHuntResult.huntStrikeEvent.intensity ?? 1.0,
        });
      }

      const totalNearbyBio = (lastEcoResult.nearbyBioCount || 0) + (lastHuntResult.nearbyBioCount || 0);

      // Whale calls triggered by Sonar waking a herd OR atmospheric proximity drift near Floaters
      if (lastEcoResult.sonarTriggeredWhale) {
        const { distance, pan } = computeSpatialPanAndDist(lastEcoResult.nearestCreaturePos, camera);
        audio.playWhaleCall({ pan, distance, sizeScale: 1.15, manual: false });
      } else if (elapsed >= nextAmbientWhaleTime && lastEcoResult.nearestCreaturePos) {
        const { distance, pan } = computeSpatialPanAndDist(lastEcoResult.nearestCreaturePos, camera);
        if (distance < 380) {
          audio.playWhaleCall({
            pan,
            distance,
            sizeScale: 0.8 + Math.random() * 0.65,
            manual: false,
          });
          nextAmbientWhaleTime = elapsed + 13 + Math.random() * 11;
        } else {
          nextAmbientWhaleTime = elapsed + 4.0;
        }
      }

      // 6. Sync scene PBR lights + storm point lights + spatial altitude-reactive audio modulation
      syncSceneLights(biome, effectiveStorm, lastStormResult.activeBolts, auroraPulse, altitudeY);
      audio.update(dt, {
        speed: flight.speed,
        boostAmount: flight.boostAmount,
        stormIntensity: effectiveStorm,
        windMultiplier: settings.windMultiplier,
        auroraStrength: (biome.auroraStrength ?? 0) + auroraPulse * 0.65,
        diamondRain: biome.diamondRain ?? 0,
        rainDensity: biome.rainDensity ?? 0,
        fxMultiplier: settings.fxMultiplier,
        nearestVortexDist: lastVortexResult.nearestVortexDist ?? 9999,
        vortexIntensity: lastVortexResult.vortexIntensity ?? 0,
        cameraCloudDensity,
        altitudeY,
      });

      // 7. Silent 60 FPS dynamic cloud scale lock + Full-HDR Render Pipeline
      pipeline.updateAdaptivePerformance(rawDt * 1000, dt);
      camera.updateMatrixWorld();
      pipeline.render(scene, camera, {
        time: elapsed,
        biome,
        worldOffset: flight.worldOffset,
        altitudeY,
        densityMultiplier: settings.densityMultiplier,
        turbulenceMultiplier: settings.turbulenceMultiplier,
        fxMultiplier: settings.fxMultiplier,
        auroraPulse,
        windMultiplier: settings.windMultiplier,
        effectiveStorm,
        cameraCloudDensity,
        activeBolts: lastStormResult.activeBolts || [],
        sonar: lastStormResult.sonar || { origin: camera.position, radius: 0, strength: 0 },
        exposure: settings.exposure,
        bloomStrength: settings.bloomStrength,
        boostAmount: flight.boostAmount,
        lightningFlash: lastStormResult.lightningFlash || 0,
      });

      // 8. Update HUD telemetry (altitude stratum, barometric pressure & AUTO HDR badge)
      hud.updateTelemetry(dt, nowMs, {
        biome,
        windMultiplier: settings.windMultiplier,
        nearbyBioCount: totalNearbyBio,
        autopilot: flight.autopilot,
        boostAmount: flight.boostAmount,
        effectiveStorm,
        lightningFlash: lastStormResult.lightningFlash || 0,
        altitudeY,
        autoScaled: pipeline.isAutoScaled,
      });
    } catch (err) {
      // Keep animation loop resilient if any transient frame exception occurs
      console.error('[Jovian Depths] Frame error:', err);
    }
  }

  rafId = requestAnimationFrame(animate);

  // Clean disposal on page unload
  window.addEventListener('beforeunload', () => {
    if (pendingVistaBoltTimer) clearTimeout(pendingVistaBoltTimer);
    cancelAnimationFrame(rafId);
    window.removeEventListener('resize', onResize);
    flight.dispose();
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
