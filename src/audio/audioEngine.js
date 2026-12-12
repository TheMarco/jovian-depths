/**
 * Spatial Web Audio Soundscape Engine for JOVIAN DEPTHS
 * - Seamless crossfaded looping for cosmic synth score & dynamic wind bed
 * - Real-time BiquadFilter & aerodynamic sub-rumble modulation driven by speed, boost & storm intensity
 * - Distance-delayed stereo-panned rolling thunder + close sub-bass shockwave boom
 * - Spatially panned, size-pitch-shifted Jovian leviathan resonances
 * - Interactive Sonar pulse + ethereal procedural pentatonic bioluminescent harmonic chime echoes
 * - Fully resilient against browser autoplay policies and headless/no-audio environments
 */

const AUDIO_URLS = {
  score: '/assets/audio/cosmic-score.mp3',
  wind: '/assets/audio/wind-loop.mp3',
  thunder: '/assets/audio/thunder.mp3',
  sonar: '/assets/audio/sonar-pulse.mp3',
  probeTelemetry: '/assets/audio/probe-telemetry.mp3',
  bolideCrack: '/assets/audio/bolide-crack.mp3',
};

// Cosmic D-minor / F-major ethereal pentatonic frequencies (Hz) for bioluminescent echoes
const CHIME_SCALE = [293.66, 349.23, 440.0, 523.25, 587.33, 698.46, 880.0, 1046.5];
// High crystalline diamond-rain & aurora harmonic sparkles (Hz)
const CRYSTAL_SCALE = [1174.66, 1396.91, 1760.0, 2093.0, 2349.32, 2793.83];

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

class CrossfadeLooper {
  constructor(ctx, outputNode, buffer, { fadeDuration = 2.5, trimStart = 0.08, trimEnd = 0.12, gain = 1.0 } = {}) {
    this.ctx = ctx;
    this.outputNode = outputNode;
    this.buffer = buffer;
    this.baseGain = gain;
    this.activeSources = [];
    this.running = false;
    this.nextStartTime = 0;

    const usable = Math.max(0.5, buffer.duration - trimStart - trimEnd);
    this.trimStart = Math.min(trimStart, buffer.duration * 0.1);
    this.fadeDuration = Math.min(fadeDuration, usable * 0.35);
    this.segmentDuration = usable;
    this.stepInterval = Math.max(0.25, this.segmentDuration - this.fadeDuration);
  }

  start() {
    if (this.running || !this.buffer) return;
    this.running = true;
    this.nextStartTime = this.ctx.currentTime + 0.05;
    this._scheduleSegment(this.nextStartTime, true);
    this.nextStartTime += this.stepInterval;
  }

  update() {
    if (!this.running || !this.buffer) return;
    const lookahead = 1.2;
    while (this.nextStartTime < this.ctx.currentTime + lookahead) {
      this._scheduleSegment(this.nextStartTime, false);
      this.nextStartTime += this.stepInterval;
    }
  }

  _scheduleSegment(startTime, isFirst) {
    try {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffer;

      const env = this.ctx.createGain();
      const fadeIn = isFirst ? Math.min(1.4, this.fadeDuration) : this.fadeDuration;
      const endTime = startTime + this.segmentDuration;
      const fadeOutStart = Math.max(startTime + fadeIn, endTime - this.fadeDuration);

      env.gain.setValueAtTime(0.0001, startTime);
      env.gain.linearRampToValueAtTime(this.baseGain, startTime + fadeIn);
      env.gain.setValueAtTime(this.baseGain, fadeOutStart);
      env.gain.linearRampToValueAtTime(0.0001, endTime);

      src.connect(env);
      env.connect(this.outputNode);

      src.start(startTime, this.trimStart, this.segmentDuration + 0.05);
      src.stop(endTime + 0.06);

      const entry = { src, env };
      this.activeSources.push(entry);
      src.onended = () => {
        try {
          src.disconnect();
          env.disconnect();
        } catch {
          // Ignore already disconnected
        }
        const idx = this.activeSources.indexOf(entry);
        if (idx >= 0) this.activeSources.splice(idx, 1);
      };
    } catch {
      // Ignore audio scheduling errors cleanly
    }
  }

  stop() {
    this.running = false;
    const now = this.ctx.currentTime;
    for (const { src, env } of this.activeSources) {
      try {
        env.gain.cancelScheduledValues(now);
        env.gain.setValueAtTime(env.gain.value, now);
        env.gain.linearRampToValueAtTime(0.0001, now + 0.25);
        src.stop(now + 0.3);
      } catch {
        // Ignore
      }
    }
    this.activeSources.length = 0;
  }
}

export class JovianAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.windFilter = null;
    this.windGain = null;
    this.rumbleOsc = null;
    this.rumbleGain = null;
    this.shimmerOscA = null;
    this.shimmerOscB = null;
    this.shimmerLfo = null;
    this.shimmerFilter = null;
    this.shimmerGain = null;
    this.rainSource = null;
    this.rainFilter = null;
    this.rainGain = null;
    this.vortexSubFilter = null;
    this.vortexHowlFilter = null;
    this.vortexLfo = null;
    this.vortexGain = null;
    this.cloudMuffleFilter = null;
    this.cloudWhooshFilter = null;
    this.cloudWhooshGain = null;
    this.eclipseOscA = null;
    this.eclipseOscB = null;
    this.eclipseFilter = null;
    this.eclipseGain = null;
    this.echoSend = null;

    this.buffers = {
      score: null,
      wind: null,
      thunder: null,
      sonar: null,
      probeTelemetry: null,
      bolideCrack: null,
    };

    this.scoreLooper = null;
    this.windLooper = null;

    this.unlocked = false;
    this.enabled = false;
    this.loadingPromise = null;
    this.musicVolume = 0.65;
    this.sfxVolume = 0.8;

    this._lastAutoSignalTime = -10;
    this._lastManualSignalTime = -10;
    this._lastHuntStrikeTime = -10;
    this._lastProbeTelemetryTime = -10;
    this._lastBolideBoomTime = -10;
    this._sparkleCooldown = 0.7;
    this._pendingTimers = new Set();
  }

  isEnabled() {
    return this.enabled;
  }

  async unlock() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;

      if (!this.ctx) {
        this.ctx = new AudioCtx();
        this._buildGraph();
      }

      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }

      this.unlocked = true;
      this.enabled = true;
      this._rampParam(this.masterGain.gain, 1.0, 0.55);

      if (!this.loadingPromise) {
        this.loadingPromise = this._loadAllAssets();
      }
      await this.loadingPromise;

      if (this.enabled) {
        this._startLoopers();
      }
      return true;
    } catch {
      return false;
    }
  }

  _buildGraph() {
    const ctx = this.ctx;

    // Gentle mastering compressor for huge dynamic thunder & resonance headroom
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -10;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.008;
    compressor.release.value = 0.24;
    compressor.connect(ctx.destination);

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.0001;
    this.masterGain.connect(compressor);

    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = this.musicVolume;
    this.musicGain.connect(this.masterGain);

    // Subtle in-cloud low-pass atmospheric dampening filter (opens crystal-clear when bursting into open sky)
    this.cloudMuffleFilter = ctx.createBiquadFilter();
    this.cloudMuffleFilter.type = 'lowpass';
    this.cloudMuffleFilter.frequency.value = 18000;
    this.cloudMuffleFilter.Q.value = 0.65;
    this.cloudMuffleFilter.connect(this.masterGain);

    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.value = this.sfxVolume;
    this.sfxGain.connect(this.cloudMuffleFilter);

    // Dynamic wind bed filter + gain
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 520;
    this.windFilter.Q.value = 1.25;

    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.28;

    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.sfxGain);

    // Subtle cavern stereo echo send for sonar chimes and distant resonances
    this.echoSend = ctx.createGain();
    this.echoSend.gain.value = 0.34;

    const delayL = ctx.createDelay(2.0);
    const delayR = ctx.createDelay(2.0);
    delayL.delayTime.value = 0.43;
    delayR.delayTime.value = 0.61;

    const fbL = ctx.createGain();
    const fbR = ctx.createGain();
    fbL.gain.value = 0.42;
    fbR.gain.value = 0.42;

    const echoFilter = ctx.createBiquadFilter();
    echoFilter.type = 'lowpass';
    echoFilter.frequency.value = 2400;

    const panL = this._createPanner(-0.68);
    const panR = this._createPanner(0.68);

    this.echoSend.connect(echoFilter);
    echoFilter.connect(delayL);
    echoFilter.connect(delayR);

    delayL.connect(fbL);
    fbL.connect(delayR);
    delayR.connect(fbR);
    fbR.connect(delayL);

    delayL.connect(panL);
    delayR.connect(panR);
    panL.connect(this.sfxGain);
    panR.connect(this.sfxGain);

    // Subtle procedural aerodynamic sub-bass rumble oscillator (boost & heavy storm)
    try {
      const rumbleFilter = ctx.createBiquadFilter();
      rumbleFilter.type = 'lowpass';
      rumbleFilter.frequency.value = 110;

      this.rumbleGain = ctx.createGain();
      this.rumbleGain.gain.value = 0.0001;

      this.rumbleOsc = ctx.createOscillator();
      this.rumbleOsc.type = 'triangle';
      this.rumbleOsc.frequency.value = 46;

      this.rumbleOsc.connect(rumbleFilter);
      rumbleFilter.connect(this.rumbleGain);
      this.rumbleGain.connect(this.sfxGain);
      this.rumbleOsc.start();
    } catch {
      this.rumbleOsc = null;
      this.rumbleGain = null;
    }

    // Procedural Crystal / Aurora Harmonic Shimmer Bed (scales with biome.auroraStrength + biome.diamondRain)
    try {
      this.shimmerFilter = ctx.createBiquadFilter();
      this.shimmerFilter.type = 'bandpass';
      this.shimmerFilter.frequency.value = 1180;
      this.shimmerFilter.Q.value = 2.2;

      this.shimmerGain = ctx.createGain();
      this.shimmerGain.gain.value = 0.0001;

      this.shimmerOscA = ctx.createOscillator();
      this.shimmerOscA.type = 'sine';
      this.shimmerOscA.frequency.value = 587.33; // D5

      this.shimmerOscB = ctx.createOscillator();
      this.shimmerOscB.type = 'triangle';
      this.shimmerOscB.frequency.value = 881.4; // gently detuned A5 chorus

      const oscBGain = ctx.createGain();
      oscBGain.gain.value = 0.42;

      // Slow ethereal frequency shimmer LFO
      this.shimmerLfo = ctx.createOscillator();
      this.shimmerLfo.type = 'sine';
      this.shimmerLfo.frequency.value = 0.13;
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = 460;
      this.shimmerLfo.connect(lfoDepth);
      lfoDepth.connect(this.shimmerFilter.frequency);

      this.shimmerOscA.connect(this.shimmerFilter);
      this.shimmerOscB.connect(oscBGain);
      oscBGain.connect(this.shimmerFilter);
      this.shimmerFilter.connect(this.shimmerGain);
      this.shimmerGain.connect(this.sfxGain);
      if (this.echoSend) {
        this.shimmerGain.connect(this.echoSend);
      }

      this.shimmerOscA.start();
      this.shimmerOscB.start();
      this.shimmerLfo.start();
    } catch {
      this.shimmerOscA = null;
      this.shimmerOscB = null;
      this.shimmerLfo = null;
      this.shimmerFilter = null;
      this.shimmerGain = null;
    }

    // Procedural Ammonia Rain / Virga Atmospheric Hiss Bed (scales with biome.rainDensity)
    try {
      const rainBuf = this._createRainNoiseBuffer(ctx);
      this.rainFilter = ctx.createBiquadFilter();
      this.rainFilter.type = 'bandpass';
      this.rainFilter.frequency.value = 1850;
      this.rainFilter.Q.value = 0.68;

      this.rainGain = ctx.createGain();
      this.rainGain.gain.value = 0.0001;

      this.rainSource = ctx.createBufferSource();
      this.rainSource.buffer = rainBuf;
      this.rainSource.loop = true;

      this.rainSource.connect(this.rainFilter);
      this.rainFilter.connect(this.rainGain);
      this.rainGain.connect(this.sfxGain);

      // Resonant deep sub-bass storm roar + hollow mesocyclone funnel howl (taps rain noise buffer)
      this.vortexGain = ctx.createGain();
      this.vortexGain.gain.value = 0.0001;

      this.vortexSubFilter = ctx.createBiquadFilter();
      this.vortexSubFilter.type = 'lowpass';
      this.vortexSubFilter.frequency.value = 115;
      this.vortexSubFilter.Q.value = 2.4;

      this.vortexHowlFilter = ctx.createBiquadFilter();
      this.vortexHowlFilter.type = 'bandpass';
      this.vortexHowlFilter.frequency.value = 275;
      this.vortexHowlFilter.Q.value = 4.8;

      const howlMix = ctx.createGain();
      howlMix.gain.value = 0.55;

      this.vortexLfo = ctx.createOscillator();
      this.vortexLfo.type = 'sine';
      this.vortexLfo.frequency.value = 0.21;
      const vortexLfoDepth = ctx.createGain();
      vortexLfoDepth.gain.value = 68;
      this.vortexLfo.connect(vortexLfoDepth);
      vortexLfoDepth.connect(this.vortexHowlFilter.frequency);

      this.rainSource.connect(this.vortexSubFilter);
      this.rainSource.connect(this.vortexHowlFilter);
      this.vortexSubFilter.connect(this.vortexGain);
      this.vortexHowlFilter.connect(howlMix);
      howlMix.connect(this.vortexGain);
      this.vortexGain.connect(this.sfxGain);
      if (this.echoSend) {
        const vortexEchoSend = ctx.createGain();
        vortexEchoSend.gain.value = 0.35;
        this.vortexGain.connect(vortexEchoSend);
        vortexEchoSend.connect(this.echoSend);
      }

      // Authentic airplane-in-cloud muffled pressure roar / vapor whoosh (taps stereo noise buffer)
      this.cloudWhooshFilter = ctx.createBiquadFilter();
      this.cloudWhooshFilter.type = 'lowpass';
      this.cloudWhooshFilter.frequency.value = 340;
      this.cloudWhooshFilter.Q.value = 1.1;

      this.cloudWhooshGain = ctx.createGain();
      this.cloudWhooshGain.gain.value = 0.0001;

      this.rainSource.connect(this.cloudWhooshFilter);
      this.cloudWhooshFilter.connect(this.cloudWhooshGain);
      this.cloudWhooshGain.connect(this.sfxGain);

      this.vortexLfo.start();
      this.rainSource.start();
    } catch {
      this.rainSource = null;
      this.rainFilter = null;
      this.rainGain = null;
      this.vortexSubFilter = null;
      this.vortexHowlFilter = null;
      this.vortexLfo = null;
      this.vortexGain = null;
      this.cloudWhooshFilter = null;
      this.cloudWhooshGain = null;
    }

    // Galilean Moon Eclipse Deep Low-Frequency Harmonic Awe Bed (scales smoothly with eclipseAmount)
    try {
      this.eclipseFilter = ctx.createBiquadFilter();
      this.eclipseFilter.type = 'lowpass';
      this.eclipseFilter.frequency.value = 240;
      this.eclipseFilter.Q.value = 1.6;

      this.eclipseGain = ctx.createGain();
      this.eclipseGain.gain.value = 0.0001;

      this.eclipseOscA = ctx.createOscillator();
      this.eclipseOscA.type = 'sine';
      this.eclipseOscA.frequency.value = 73.42; // Deep resonant D2

      this.eclipseOscB = ctx.createOscillator();
      this.eclipseOscB.type = 'triangle';
      this.eclipseOscB.frequency.value = 110.22; // Warm detuned A2 celestial fifth

      const eclipseMixB = ctx.createGain();
      eclipseMixB.gain.value = 0.45;

      this.eclipseOscA.connect(this.eclipseFilter);
      this.eclipseOscB.connect(eclipseMixB);
      eclipseMixB.connect(this.eclipseFilter);
      this.eclipseFilter.connect(this.eclipseGain);
      this.eclipseGain.connect(this.sfxGain);
      if (this.echoSend) {
        const eclipseEcho = ctx.createGain();
        eclipseEcho.gain.value = 0.35;
        this.eclipseGain.connect(eclipseEcho);
        eclipseEcho.connect(this.echoSend);
      }

      this.eclipseOscA.start();
      this.eclipseOscB.start();
    } catch {
      this.eclipseOscA = null;
      this.eclipseOscB = null;
      this.eclipseFilter = null;
      this.eclipseGain = null;
    }
  }

  _createRainNoiseBuffer(ctx) {
    const sampleRate = ctx.sampleRate || 44100;
    const length = Math.floor(sampleRate * 3.5);
    const buffer = ctx.createBuffer(2, length, sampleRate);
    const xfade = Math.min(2048, Math.floor(length * 0.1));

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      // Warm pink-tinted hiss + delicate ammonia micro-droplet texture
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let prev = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.95 * b2 + white * 0.048;
        const pink = b0 + b1 + b2 + white * 0.14;
        // High-pass shimmer for soft raindrop sleet
        const droplet = Math.random() < 0.0035 ? (Math.random() * 2 - 1) * 0.48 : 0;
        const val = (pink * 0.62 + (white - prev) * 0.18 + droplet) * 0.55;
        prev = white;
        data[i] = clamp(val, -0.95, 0.95);
      }
      // Seamless loop boundary crossfade
      for (let i = 0; i < xfade; i++) {
        const t = i / xfade;
        const tailIdx = length - xfade + i;
        data[i] = data[i] * t + data[tailIdx] * (1 - t);
      }
    }
    return buffer;
  }

  _createPanner(panValue) {
    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = clamp(panValue, -0.95, 0.95);
      return panner;
    }
    const fallback = this.ctx.createGain();
    fallback.gain.value = 1.0;
    return fallback;
  }

  async _loadAllAssets() {
    const entries = Object.entries(AUDIO_URLS);
    await Promise.all(
      entries.map(async ([key, url]) => {
        try {
          const res = await fetch(url);
          if (!res.ok) return;
          const arrayBuf = await res.arrayBuffer();
          if (!this.ctx) return;
          this.buffers[key] = await this.ctx.decodeAudioData(arrayBuf.slice(0));
        } catch {
          this.buffers[key] = null;
        }
      })
    );
  }

  _startLoopers() {
    if (!this.ctx || !this.unlocked) return;

    if (this.buffers.score && !this.scoreLooper) {
      this.scoreLooper = new CrossfadeLooper(this.ctx, this.musicGain, this.buffers.score, {
        fadeDuration: 3.4,
        trimStart: 0.08,
        trimEnd: 0.14,
        gain: 0.9,
      });
    }
    if (this.scoreLooper && !this.scoreLooper.running) {
      this.scoreLooper.start();
    }

    if (this.buffers.wind && !this.windLooper) {
      this.windLooper = new CrossfadeLooper(this.ctx, this.windFilter, this.buffers.wind, {
        fadeDuration: 1.8,
        trimStart: 0.08,
        trimEnd: 0.12,
        gain: 0.85,
      });
    }
    if (this.windLooper && !this.windLooper.running) {
      this.windLooper.start();
    }
  }

  _rampParam(param, value, seconds = 0.18) {
    if (!this.ctx || !param) return;
    const now = this.ctx.currentTime;
    try {
      param.cancelScheduledValues(now);
      param.setValueAtTime(param.value, now);
      param.linearRampToValueAtTime(value, now + seconds);
    } catch {
      param.value = value;
    }
  }

  setEnabled(enabled) {
    const next = Boolean(enabled);
    if (next && !this.unlocked) {
      this.unlock();
      return true;
    }
    this.enabled = next;
    if (this.ctx && this.masterGain) {
      if (next && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      this._rampParam(this.masterGain.gain, next ? 1.0 : 0.0001, 0.35);
      if (next) {
        this._startLoopers();
      }
    }
    return this.enabled;
  }

  toggle() {
    return this.setEnabled(!this.enabled);
  }

  setMusicVolume(v) {
    this.musicVolume = clamp(v, 0, 1);
    if (this.musicGain) {
      this._rampParam(this.musicGain.gain, this.musicVolume, 0.14);
    }
  }

  setSfxVolume(v) {
    this.sfxVolume = clamp(v, 0, 1);
    if (this.sfxGain) {
      this._rampParam(this.sfxGain.gain, this.sfxVolume, 0.14);
    }
  }

  update(
    dt,
    {
      speed = 24,
      boostAmount = 0,
      stormIntensity = 0.35,
      windMultiplier = 1.0,
      auroraStrength = 0,
      diamondRain = 0,
      rainDensity = 0,
      rainProfile = null,
      fxMultiplier = 1.0,
      nearestVortexDist = 9999,
      vortexIntensity = 0,
      cameraCloudDensity = 0,
      altitudeY = 0,
      eclipseAmount = 0,
    } = {}
  ) {
    if (!this.ctx || !this.unlocked || !this.enabled) return;

    // Keep seamless crossfade loopers fed
    this.scoreLooper?.update();
    this.windLooper?.update();

    const now = this.ctx.currentTime;
    const normSpeed = clamp(speed / 120, 0, 1.5);
    const fxScale = clamp(fxMultiplier, 0, 2.0);
    const eclipse = clamp(eclipseAmount, 0, 1);

    // True vertical altitude acoustic shaping:
    // High Stratosphere (> +420m) thins into quiet airy stillness; Deep Abyss (< -360m) adds crushing sub-bass pressure!
    const stratThin = clamp((altitudeY - 400) / 520, 0, 1);
    const abyssPress = clamp((-altitudeY - 340) / 860, 0, 1);

    // Modulate wind BiquadFilter frequency & gain smoothly from speed, boost, storm, altitude & eclipse hush
    if (this.windFilter && this.windGain) {
      const baseFreq = 260 + normSpeed * 950 + boostAmount * 1450 + stormIntensity * 900 * windMultiplier;
      const targetFreq = clamp(
        baseFreq * (1.0 - abyssPress * 0.42 + stratThin * 0.22) * (1.0 - eclipse * 0.34),
        160,
        4200
      );
      const baseGain = 0.16 + normSpeed * 0.22 + boostAmount * 0.3 + stormIntensity * 0.26 * Math.min(1.5, windMultiplier);
      const targetGain = clamp(
        baseGain * (1.0 - stratThin * 0.74) * (1.0 + abyssPress * 0.22) * (1.0 - eclipse * 0.42),
        0.025,
        0.92
      );
      this.windFilter.frequency.setTargetAtTime(targetFreq, now, 0.14);
      this.windGain.gain.setTargetAtTime(targetGain, now, 0.16);
    }

    // Galilean Moon Eclipse ethereal low-frequency harmonic awe bed
    if (this.eclipseGain && this.eclipseFilter) {
      const targetEclipseGain = eclipse > 0.01 ? clamp(eclipse * eclipse * 0.115, 0.0001, 0.13) : 0.0001;
      const targetEclipseFreq = 210 + eclipse * 195;
      this.eclipseGain.gain.setTargetAtTime(targetEclipseGain, now, 0.45);
      this.eclipseFilter.frequency.setTargetAtTime(targetEclipseFreq, now, 0.45);
    }

    // Proximity to colossal Jovian mesocyclone tornado funnels (< 340m)
    const vortexProx =
      nearestVortexDist < 340
        ? clamp((340 - nearestVortexDist) / 260, 0, 1) * clamp(vortexIntensity || 0.75, 0.35, 1.4) * Math.min(1.5, fxScale) * (1.0 - stratThin * 0.9)
        : 0;

    // Airplane-inside-thick-cloud acoustic immersion + subtle abyssal pressure warmth
    const cloudImmersion = clamp((cameraCloudDensity - 0.16) / 0.78, 0, 1);
    if (this.cloudMuffleFilter) {
      const acousticDepth = clamp(Math.max(cloudImmersion, abyssPress * 0.42), 0, 1);
      const muffleFreq = 18000 * Math.pow(0.058, acousticDepth * acousticDepth);
      this.cloudMuffleFilter.frequency.setTargetAtTime(clamp(muffleFreq, 950, 18000), now, 0.24);
    }
    if (this.cloudWhooshGain && this.cloudWhooshFilter) {
      const whooshLevel =
        cloudImmersion > 0.01
          ? clamp(cloudImmersion * (0.14 + normSpeed * 0.14 + boostAmount * 0.1), 0.0001, 0.3)
          : 0.0001;
      const whooshFreq = clamp(240 + normSpeed * 220 + boostAmount * 180 + cloudImmersion * 120, 210, 760);
      this.cloudWhooshGain.gain.setTargetAtTime(whooshLevel, now, 0.22);
      this.cloudWhooshFilter.frequency.setTargetAtTime(whooshFreq, now, 0.2);
    }

    // Aerodynamic sub-bass rumble (boost, intense storms, dense clouds, close tornadoes & crushing abyssal pressure!)
    if (this.rumbleOsc && this.rumbleGain) {
      const rumbleLevel = clamp(
        (boostAmount * 0.16 + Math.max(0, stormIntensity - 0.45) * 0.09 + vortexProx * 0.15 + cloudImmersion * 0.075) * (1.0 - stratThin * 0.85) +
          abyssPress * 0.14,
        0.0001,
        0.34
      );
      const rumbleFreq = 42 + boostAmount * 24 + stormIntensity * 10 - vortexProx * 7 + cloudImmersion * 5 - abyssPress * 10;
      this.rumbleGain.gain.setTargetAtTime(rumbleLevel, now, 0.12);
      this.rumbleOsc.frequency.setTargetAtTime(Math.max(28, rumbleFreq), now, 0.14);
    }

    // Deep resonant storm roar + hollow mesocyclone funnel howl when near a vortex (< 340m)
    if (this.vortexGain && this.vortexSubFilter && this.vortexHowlFilter) {
      const targetVortexGain = vortexProx > 0.01 ? clamp(vortexProx * 0.32, 0.0001, 0.38) : 0.0001;
      const targetSubFreq = 86 + vortexProx * 78;
      const targetHowlFreq = 225 + vortexProx * 145 + normSpeed * 55;
      this.vortexGain.gain.setTargetAtTime(targetVortexGain, now, 0.22);
      this.vortexSubFilter.frequency.setTargetAtTime(targetSubFreq, now, 0.22);
      this.vortexHowlFilter.frequency.setTargetAtTime(targetHowlFreq, now, 0.24);
    }

    // Crystal / Aurora Harmonic Shimmer Bed (also gently blooms when soaring into High Stratosphere!)
    const shimmerAmount = clamp((auroraStrength + diamondRain + stratThin * 0.42) * fxScale * (1.0 - abyssPress * 0.7), 0, 1.8);
    if (this.shimmerGain && this.shimmerFilter) {
      const targetShimmer = shimmerAmount > 0.02 ? clamp(shimmerAmount * 0.040, 0.0001, 0.068) : 0.0001;
      const targetShimmerFreq = clamp(980 + diamondRain * 520 + auroraStrength * 280 + stratThin * 360, 820, 2400);
      this.shimmerGain.gain.setTargetAtTime(targetShimmer, now, 0.35);
      this.shimmerFilter.frequency.setTargetAtTime(targetShimmerFreq, now, 0.4);
    }

    // Occasional delicate crystalline sparkle pings in Diamond Rain / Aurora strata
    const sparkleDriver = clamp((diamondRain * 1.15 + auroraStrength * 0.55) * fxScale * (1.0 - abyssPress * 0.8), 0, 1.8);
    if (sparkleDriver > 0.18) {
      this._sparkleCooldown -= Math.min(dt || 0.016, 0.1);
      if (this._sparkleCooldown <= 0) {
        this._triggerCrystalSparkle(sparkleDriver);
        this._sparkleCooldown = clamp(1.35 / Math.max(0.35, sparkleDriver), 0.35, 1.65) * (0.65 + Math.random() * 0.7);
      }
    }

    // Ammonia Rain / Virga Hiss Texture (fades out cleanly in High Stratosphere!)
    if (this.rainGain && this.rainFilter) {
      const rainLevel = clamp(rainDensity * (0.45 + 0.55 * stormIntensity) * fxScale * (1.0 - stratThin), 0, 1.6);
      const targetRainGain = rainLevel > 0.02 ? clamp(rainLevel * 0.135, 0.0001, 0.2) : 0.0001;
      const texture = rainProfile ? -460 * rainProfile.x + 780 * rainProfile.y + 1320 * rainProfile.z : 0;
      const targetRainFreq = clamp(1450 + texture + normSpeed * 850 + boostAmount * 950 + stormIntensity * 520, 900, 4300);
      this.rainGain.gain.setTargetAtTime(targetRainGain, now, 0.25);
      this.rainFilter.frequency.setTargetAtTime(targetRainFreq, now, 0.18);
    }
  }

  _triggerCrystalSparkle(intensity = 0.6) {
    if (!this.ctx || !this.unlocked || !this.enabled) return;
    try {
      const now = this.ctx.currentTime;
      const freq = CRYSTAL_SCALE[Math.floor(Math.random() * CRYSTAL_SCALE.length)];
      const pan = (Math.random() * 2 - 1) * 0.86;

      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      const panner = this._createPanner(pan);

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      const peak = clamp(0.018 + intensity * 0.016, 0.012, 0.044);
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.035);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 1.15);

      osc.connect(env);
      env.connect(panner);
      panner.connect(this.sfxGain);
      if (this.echoSend) {
        env.connect(this.echoSend);
      }

      osc.start(now);
      osc.stop(now + 1.22);
    } catch {
      // Ignore
    }
  }

  /**
   * Plays thunder with realistic speed-of-sound delay, stereo panning, distance filtering,
   * and procedural Web Audio sub-bass pressure boom on close/intense superbolts!
   */
  playThunder({ distance = 350, pan = 0, intensity = 0.9 } = {}) {
    if (!this.ctx || !this.unlocked || !this.enabled) return;

    const d = Math.max(40, distance);
    const delaySec = clamp((d - 70) / 420, 0.05, 2.4);
    const distAtten = clamp(1.18 - d / 1350, 0.22, 1.0);
    const vol = clamp(distAtten * (0.55 + intensity * 0.65), 0.15, 1.15);
    const startAt = this.ctx.currentTime + delaySec;

    // 1. Sampled rolling thunder asset
    if (this.buffers.thunder) {
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = this.buffers.thunder;
        src.playbackRate.value = clamp(0.84 + Math.random() * 0.26 - d * 0.00012, 0.68, 1.14);

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = clamp(5600 - d * 4.2, 480, 5600);

        const gain = this.ctx.createGain();
        gain.gain.value = vol * 0.95;

        const panner = this._createPanner(pan);

        src.connect(filter);
        filter.connect(gain);
        gain.connect(panner);
        panner.connect(this.sfxGain);

        src.start(startAt);
      } catch {
        // Ignore
      }
    }

    // 2. Procedural sub-bass atmospheric shockwave boom on close/strong superbolts
    if (d < 540 || intensity > 0.72) {
      try {
        const subOsc = this.ctx.createOscillator();
        const subGain = this.ctx.createGain();
        const panner = this._createPanner(pan * 0.65);

        subOsc.type = 'sine';
        subOsc.frequency.setValueAtTime(76 + intensity * 18, startAt);
        subOsc.frequency.exponentialRampToValueAtTime(24, startAt + 1.15);

        const boomPeak = clamp(vol * 0.55, 0.12, 0.62);
        subGain.gain.setValueAtTime(0.0001, startAt);
        subGain.gain.linearRampToValueAtTime(boomPeak, startAt + 0.045);
        subGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 1.45);

        subOsc.connect(subGain);
        subGain.connect(panner);
        panner.connect(this.sfxGain);

        subOsc.start(startAt);
        subOsc.stop(startAt + 1.5);
      } catch {
        // Ignore
      }
    }
  }

  /**
   * Plays a spatially panned, gently pitch-shifted Jovian leviathan resonance.
   */
  playResonance({ pan = 0, distance = 260, sizeScale = 1.0, manual = false } = {}) {
    if (!this.ctx || !this.unlocked || !this.enabled) return;

    const now = this.ctx.currentTime;
    if (manual) {
      if (now - this._lastManualSignalTime < 0.75) return;
      this._lastManualSignalTime = now;
    } else {
      if (now - this._lastAutoSignalTime < 5.0) return;
      this._lastAutoSignalTime = now;
    }

    const d = Math.max(40, distance);
    const distAtten = clamp(1.12 - d / 1100, 0.2, 1.0);
    // Larger cells resonate at lower frequencies
    const pitch = clamp(1.16 - sizeScale * 0.24 + (Math.random() - 0.5) * 0.12, 0.64, 1.24);

    // Inharmonic, staggered resonances of a vibrating hollow pressure cell.
    const panner = this._createPanner(pan);
    panner.connect(this.sfxGain);
    if (this.echoSend) panner.connect(this.echoSend);
    const ratios = [1, 1.008, 2.38, 3.17, 5.63, 8.9];
    ratios.forEach((ratio, i) => {
      const osc = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      const start = now + 0.028 * i * i;
      const peak = distAtten * (manual ? 0.13 : 0.075) / (1 + i * 0.7);
      osc.frequency.value = 96 * pitch * ratio;
      env.gain.setValueAtTime(0, start);
      env.gain.linearRampToValueAtTime(peak, start + 0.16);
      env.gain.exponentialRampToValueAtTime(0.0001, start + 3.8);
      osc.connect(env).connect(panner);
      osc.start(start);
      osc.stop(start + 3.85);
    });
  }

  /**
   * Plays Sonar pulse asset + ethereal procedural pentatonic harmonic chime echoes
   * answering back from nearby bioluminescent flocks.
   */
  playSonar(nearbyBioCount = 6) {
    if (!this.ctx || !this.unlocked || !this.enabled) return;
    const now = this.ctx.currentTime;

    // 1. Core sonar pulse asset
    if (this.buffers.sonar) {
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = this.buffers.sonar;
        src.playbackRate.value = 0.96 + Math.random() * 0.08;

        const gain = this.ctx.createGain();
        gain.gain.value = 0.78;

        src.connect(gain);
        gain.connect(this.sfxGain);
        if (this.echoSend) {
          gain.connect(this.echoSend);
        }
        src.start(now);
      } catch {
        // Ignore
      }
    }

    // 2. Ethereal procedural pentatonic harmonic chime echoes answering back!
    const chimeCount = clamp(Math.round(3 + nearbyBioCount * 0.22), 3, 7);
    for (let i = 0; i < chimeCount; i++) {
      try {
        const delay = 0.58 + i * 0.28 + Math.random() * 0.24;
        const t0 = now + delay;
        const freq = CHIME_SCALE[Math.floor(Math.random() * CHIME_SCALE.length)] * (Math.random() > 0.7 ? 2.0 : 1.0);
        const panVal = (Math.random() * 2 - 1) * 0.82;

        const osc = this.ctx.createOscillator();
        const overtone = this.ctx.createOscillator();
        const env = this.ctx.createGain();
        const panner = this._createPanner(panVal);

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        overtone.type = 'triangle';
        overtone.frequency.setValueAtTime(freq * 1.5, t0);

        const overtoneGain = this.ctx.createGain();
        overtoneGain.gain.value = 0.18;

        const peak = clamp(0.085 * (1.0 - i * 0.08), 0.03, 0.1);
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(peak, t0 + 0.08);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.85);

        osc.connect(env);
        overtone.connect(overtoneGain);
        overtoneGain.connect(env);
        env.connect(panner);
        panner.connect(this.sfxGain);
        if (this.echoSend) {
          env.connect(this.echoSend);
        }

        osc.start(t0);
        overtone.start(t0);
        osc.stop(t0 + 1.95);
        overtone.stop(t0 + 1.95);
      } catch {
        // Ignore
      }
    }
  }

  /**
   * Plays a biome-matched sonic signature when an Atmospheric Event (Red Sprite, Blue Jet,
   * Aurora Surge, Diamond Rain Burst, or Superbolt) triggers.
   */
  playAtmosphericEvent({ type = 'sprite', distance = 360, pan = 0, intensity = 1.0 } = {}) {
    if (!this.ctx || !this.unlocked || !this.enabled) return;

    const kind = String(type || 'sprite').toLowerCase();
    const now = this.ctx.currentTime;

    if (kind.includes('bolide') || kind.includes('meteor')) {
      this.playBolideBoom({ distance, pan, intensity });
      return;
    }

    if (kind.includes('bolt') || kind.includes('squall') || kind.includes('storm')) {
      this.playThunder({ distance, pan, intensity });
    }

    if (kind.includes('aurora') || kind.includes('diamond') || kind.includes('crystal')) {
      // Radiant ascending crystal/aurora chord cascade
      const notes = [587.33, 880.0, 1046.5, 1396.91, 1760.0];
      for (let i = 0; i < notes.length; i++) {
        try {
          const t0 = now + i * 0.14;
          const osc = this.ctx.createOscillator();
          const env = this.ctx.createGain();
          const panner = this._createPanner(clamp(pan * 0.4 + (i - 2) * 0.28, -0.9, 0.9));

          osc.type = i % 2 === 0 ? 'sine' : 'triangle';
          osc.frequency.setValueAtTime(notes[i], t0);

          const peak = clamp(0.058 * intensity, 0.025, 0.085);
          env.gain.setValueAtTime(0.0001, t0);
          env.gain.linearRampToValueAtTime(peak, t0 + 0.12);
          env.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.4);

          osc.connect(env);
          env.connect(panner);
          panner.connect(this.sfxGain);
          if (this.echoSend) env.connect(this.echoSend);

          osc.start(t0);
          osc.stop(t0 + 2.5);
        } catch {
          // Ignore
        }
      }
    } else {
      // High-altitude Red Sprite / Blue Jet upward electromagnetic plasma discharge sweep
      try {
        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const env = this.ctx.createGain();
        const panner = this._createPanner(pan);

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(1180, now + 0.65);

        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(640, now);
        filter.frequency.exponentialRampToValueAtTime(2600, now + 0.65);
        filter.Q.value = 3.6;

        const peak = clamp(0.075 * intensity, 0.03, 0.11);
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(peak, now + 0.06);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 1.35);

        osc.connect(filter);
        filter.connect(env);
        env.connect(panner);
        panner.connect(this.sfxGain);
        if (this.echoSend) env.connect(this.echoSend);

        osc.start(now);
        osc.stop(now + 1.42);
      } catch {
        // Ignore
      }
    }
  }

  /**
   * Plays a subtle spatial Predator Swoop + Bio-Electric Strike + Scattering Prey Chime burst
   * when an alien hunter intercepts an Aero-Shoal nearby.
   */
  playHuntStrike({ pan = 0, distance = 260, intensity = 1.0 } = {}) {
    if (!this.ctx || !this.unlocked || !this.enabled) return;

    const now = this.ctx.currentTime;
    if (now - this._lastHuntStrikeTime < 1.35) return;
    this._lastHuntStrikeTime = now;

    const d = Math.max(40, distance);
    const atten = clamp(1.15 - d / 920, 0.16, 1.0) * clamp(intensity, 0.4, 1.4);

    // 1. Alien predator banking swoop & resonant snap
    try {
      const swoopOsc = this.ctx.createOscillator();
      const swoopFilter = this.ctx.createBiquadFilter();
      const swoopGain = this.ctx.createGain();
      const panner = this._createPanner(pan);

      swoopOsc.type = 'sawtooth';
      swoopOsc.frequency.setValueAtTime(340 + Math.random() * 60, now);
      swoopOsc.frequency.exponentialRampToValueAtTime(98, now + 0.34);

      swoopFilter.type = 'bandpass';
      swoopFilter.frequency.setValueAtTime(920, now);
      swoopFilter.frequency.exponentialRampToValueAtTime(240, now + 0.34);
      swoopFilter.Q.value = 2.8;

      swoopGain.gain.setValueAtTime(0.0001, now);
      swoopGain.gain.linearRampToValueAtTime(clamp(0.085 * atten, 0.015, 0.12), now + 0.045);
      swoopGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);

      swoopOsc.connect(swoopFilter);
      swoopFilter.connect(swoopGain);
      swoopGain.connect(panner);
      panner.connect(this.sfxGain);
      if (this.echoSend) swoopGain.connect(this.echoSend);

      swoopOsc.start(now);
      swoopOsc.stop(now + 0.46);
    } catch {
      // Ignore
    }

    // 2. Crisp bio-electric stun pulse
    try {
      const zapOsc = this.ctx.createOscillator();
      const zapGain = this.ctx.createGain();
      const panner = this._createPanner(pan);

      zapOsc.type = 'triangle';
      zapOsc.frequency.setValueAtTime(1240, now + 0.03);
      zapOsc.frequency.exponentialRampToValueAtTime(380, now + 0.21);

      zapGain.gain.setValueAtTime(0.0001, now + 0.03);
      zapGain.gain.linearRampToValueAtTime(clamp(0.055 * atten, 0.012, 0.08), now + 0.055);
      zapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

      zapOsc.connect(zapGain);
      zapGain.connect(panner);
      panner.connect(this.sfxGain);

      zapOsc.start(now + 0.03);
      zapOsc.stop(now + 0.26);
    } catch {
      // Ignore
    }

    // 3. Scattering prey starburst chime flutter across stereo field
    const scatterCount = 4;
    for (let i = 0; i < scatterCount; i++) {
      try {
        const t0 = now + 0.06 + i * 0.055 + Math.random() * 0.035;
        const freq = CRYSTAL_SCALE[Math.floor(Math.random() * CRYSTAL_SCALE.length)] * (0.85 + Math.random() * 0.25);
        const scatterPan = clamp(pan + (i - 1.5) * 0.28, -0.92, 0.92);

        const osc = this.ctx.createOscillator();
        const env = this.ctx.createGain();
        const panner = this._createPanner(scatterPan);

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t0);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.12, t0 + 0.35);

        const peak = clamp(0.032 * atten, 0.008, 0.048);
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(peak, t0 + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.48);

        osc.connect(env);
        env.connect(panner);
        panner.connect(this.sfxGain);
        if (this.echoSend) env.connect(this.echoSend);

        osc.start(t0);
        osc.stop(t0 + 0.52);
      } catch {
        // Ignore
      }
    }
  }

  /**
   * Plays an immediate aerodynamic dive swoop when manually triggering a predator hunt showcase.
   */
  playHuntLaunch({ pan = 0, distance = 200 } = {}) {
    if (!this.ctx || !this.unlocked || !this.enabled) return;
    const now = this.ctx.currentTime;
    const atten = clamp(1.1 - distance / 900, 0.25, 1.0);

    try {
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const env = this.ctx.createGain();
      const panner = this._createPanner(pan);

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(480, now);
      osc.frequency.exponentialRampToValueAtTime(145, now + 0.52);

      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1400, now);
      filter.frequency.exponentialRampToValueAtTime(320, now + 0.52);
      filter.Q.value = 3.2;

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.072 * atten, now + 0.07);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);

      osc.connect(filter);
      filter.connect(env);
      env.connect(panner);
      panner.connect(this.sfxGain);
      if (this.echoSend) env.connect(this.echoSend);

      osc.start(now);
      osc.stop(now + 0.65);
    } catch {
      // Ignore
    }
  }

  /**
   * Plays the haunting vintage NASA/Voyager derelict descent probe radio telemetry chime
   * with stereo panning, distance attenuation, analog bandpass warmth, and cavern echo on Sonar replies.
   */
  playProbeTelemetry({ pan = 0, distance = 120, isSonarReply = false } = {}) {
    if (!this.ctx || !this.unlocked || !this.enabled) return;

    const now = this.ctx.currentTime;
    const minCooldown = isSonarReply ? 1.15 : 5.5;
    if (now - this._lastProbeTelemetryTime < minCooldown) return;
    this._lastProbeTelemetryTime = now;

    const d = Math.max(20, distance);
    const distAtten = clamp(1.14 - d / 360, 0.18, 1.0);
    const vol = distAtten * (isSonarReply ? 0.86 : 0.62);
    const startAt = now + (isSonarReply ? 0.32 : 0.02);

    if (this.buffers.probeTelemetry) {
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = this.buffers.probeTelemetry;
        src.playbackRate.value = isSonarReply ? 1.04 : 0.97 + Math.random() * 0.05;

        // Analog vintage radio receiver bandpass warmth
        const radioBand = this.ctx.createBiquadFilter();
        radioBand.type = 'bandpass';
        radioBand.frequency.value = isSonarReply ? 1950 : 1580;
        radioBand.Q.value = 0.72;

        const distFilter = this.ctx.createBiquadFilter();
        distFilter.type = 'lowpass';
        distFilter.frequency.value = clamp(4800 - d * 8.5, 1100, 4800);

        const gain = this.ctx.createGain();
        gain.gain.value = vol;

        const panner = this._createPanner(pan);

        src.connect(radioBand);
        radioBand.connect(distFilter);
        distFilter.connect(gain);
        gain.connect(panner);
        panner.connect(this.sfxGain);

        if (this.echoSend) {
          const echoTap = this.ctx.createGain();
          echoTap.gain.value = isSonarReply ? 0.68 : 0.28;
          gain.connect(echoTap);
          echoTap.connect(this.echoSend);
        }

        src.start(startAt);
        return;
      } catch {
        // Fall through to procedural radio beep fallback
      }
    }

    // Subtle procedural Voyager-style telemetry chime fallback if MP3 buffer isn't decoded yet
    const tones = isSonarReply ? [1318.5, 1568.0, 1975.5] : [1046.5, 1318.5];
    for (let i = 0; i < tones.length; i++) {
      try {
        const t0 = startAt + i * 0.16;
        const osc = this.ctx.createOscillator();
        const env = this.ctx.createGain();
        const panner = this._createPanner(pan);

        osc.type = 'sine';
        osc.frequency.setValueAtTime(tones[i], t0);

        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(vol * 0.12, t0 + 0.015);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);

        osc.connect(env);
        env.connect(panner);
        panner.connect(this.sfxGain);
        if (this.echoSend) env.connect(this.echoSend);

        osc.start(t0);
        osc.stop(t0 + 0.25);
      } catch {
        // Ignore
      }
    }
  }

  /**
   * Plays a distant hypersonic meteor fireball whistling crack + deep stratospheric sonic boom
   * with physically delayed speed-of-sound arrival (0.25..0.90s) and stereo panning.
   */
  playBolideBoom({ pan = 0, distance = 500, intensity = 1.0 } = {}) {
    if (!this.ctx || !this.unlocked || !this.enabled) return;

    const now = this.ctx.currentTime;
    if (now - this._lastBolideBoomTime < 1.4) return;
    this._lastBolideBoomTime = now;

    const d = Math.max(120, distance);
    const delaySec = clamp((d - 160) / 860, 0.25, 0.90);
    const distAtten = clamp(1.16 - d / 1950, 0.24, 1.0);
    const vol = clamp(distAtten * (0.65 + intensity * 0.45), 0.18, 1.1);
    const startAt = now + delaySec;

    // 1. Sampled ElevenLabs bolide crack & rolling stratospheric boom
    if (this.buffers.bolideCrack) {
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = this.buffers.bolideCrack;
        src.playbackRate.value = clamp(0.92 + Math.random() * 0.16, 0.85, 1.12);

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = clamp(6800 - d * 2.8, 1100, 6800);

        const gain = this.ctx.createGain();
        gain.gain.value = vol * 0.95;

        const panner = this._createPanner(pan);

        src.connect(filter);
        filter.connect(gain);
        gain.connect(panner);
        panner.connect(this.sfxGain);
        if (this.echoSend) {
          const echoTap = this.ctx.createGain();
          echoTap.gain.value = 0.42;
          gain.connect(echoTap);
          echoTap.connect(this.echoSend);
        }

        src.start(startAt);
      } catch {
        // Ignore
      }
    }

    // 2. Subtle deep stratospheric pressure wave boom
    try {
      const subOsc = this.ctx.createOscillator();
      const subGain = this.ctx.createGain();
      const panner = this._createPanner(pan * 0.7);

      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(92, startAt + 0.04);
      subOsc.frequency.exponentialRampToValueAtTime(26, startAt + 0.95);

      subGain.gain.setValueAtTime(0.0001, startAt + 0.04);
      subGain.gain.linearRampToValueAtTime(clamp(vol * 0.36, 0.08, 0.42), startAt + 0.09);
      subGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 1.15);

      subOsc.connect(subGain);
      subGain.connect(panner);
      panner.connect(this.sfxGain);

      subOsc.start(startAt + 0.04);
      subOsc.stop(startAt + 1.2);
    } catch {
      // Ignore
    }
  }

  dispose() {
    for (const id of this._pendingTimers) {
      clearTimeout(id);
    }
    this._pendingTimers.clear();
    this.scoreLooper?.stop();
    this.windLooper?.stop();
    for (const node of [
      this.rumbleOsc,
      this.shimmerOscA,
      this.shimmerOscB,
      this.shimmerLfo,
      this.vortexLfo,
      this.eclipseOscA,
      this.eclipseOscB,
      this.rainSource,
    ]) {
      try {
        node?.stop();
      } catch {
        // Ignore
      }
    }
    this.ctx?.close?.().catch(() => {});
  }
}
