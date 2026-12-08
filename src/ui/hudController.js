/**
 * Modern Web HUD & Director Controller for JOVIAN DEPTHS
 * - Conditional polyfills loaded ONLY when native Popover or Invoker Commands are missing
 * - Syncs --attr-min, --attr-max, and --control-value CSS custom properties on every range slider
 * - Top-layer popover exit animation fallback via data-closing + getAnimations()
 * - Wires every control, telemetry metric, reticle pulse, entry overlay, and keyboard shortcut
 */

// Load Invoker Commands & Popover polyfills strictly conditionally
if (typeof HTMLButtonElement !== 'undefined' && !('commandForElement' in HTMLButtonElement.prototype)) {
  import('invokers-polyfill').catch(() => {});
}
if (typeof HTMLElement !== 'undefined' && !Object.hasOwn(HTMLElement.prototype, 'popover')) {
  import('@oddbird/popover-polyfill').catch(() => {});
}

function syncRangeSlider(input) {
  const min = input.min !== '' ? input.min : '0';
  const max = input.max !== '' ? input.max : '100';
  input.style.setProperty('--attr-min', min);
  input.style.setProperty('--attr-max', max);
  input.style.setProperty('--control-value', input.value);
}

export class HudController {
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.hudVisible = true;
    this.entryDismissed = false;
    this._sonarPulseTimer = null;
    this._fxPulseTimer = null;
    this._huntPulseTimer = null;
    this._vistaBannerTimer = null;
    this._vistaBannerText = '';
    this._lastTelemetryUpdate = 0;
    this._lastBiomeName = '';
    this._lastBiomeSubtitle = '';
    this._lastTransitionLabel = '';
    this._lastFlightLabel = '';
    this._fpsFrames = 0;
    this._fpsAccum = 0;
    this.currentFps = 60;

    this._cacheElements();
    this._initRangeSliders();
    this._initPopoverExitFallback();
    this._bindControls();
    this._bindKeyboardShortcuts();

    // Initial audio button visual state (muted until user unlocks audio)
    this.setAudioState(false);
    this.setAutopilotState(true);
    this.setHudVisible(true);
  }

  _cacheElements() {
    this.el = {
      reticle: document.getElementById('reticle'),
      stormBeacon: document.getElementById('storm-beacon'),
      telemetryKicker: document.getElementById('telemetry-kicker'),
      biomeName: document.getElementById('biome-name'),
      biomeSubtitle: document.getElementById('biome-subtitle'),
      biomeTransition: document.getElementById('biome-transition'),
      biomeTransitionText: document.getElementById('biome-transition-text'),
      biomeTransitionFill: document.getElementById('biome-transition-fill'),
      metricPressure: document.getElementById('metric-pressure'),
      metricWind: document.getElementById('metric-wind'),
      metricTemp: document.getElementById('metric-temp'),
      metricBio: document.getElementById('metric-bio'),
      flightModeChip: document.getElementById('flight-mode-chip'),
      fpsChip: document.getElementById('fps-chip'),

      btnSonar: document.getElementById('btn-sonar'),
      btnAutopilot: document.getElementById('btn-autopilot'),
      autopilotLabel: document.getElementById('autopilot-label'),
      btnAudio: document.getElementById('btn-audio'),
      iconAudioOn: document.getElementById('icon-audio-on'),
      iconAudioOff: document.getElementById('icon-audio-off'),
      audioLabel: document.getElementById('audio-label'),
      btnHud: document.getElementById('btn-hud'),
      btnDirector: document.getElementById('btn-director'),

      directorPanel: document.getElementById('director-panel'),
      btnCloseDirector: document.getElementById('btn-close-director'),
      biomeModeHint: document.getElementById('biome-mode-hint'),
      biomeChips: Array.from(document.querySelectorAll('.biome-chip')),
      qualityChips: Array.from(document.querySelectorAll('.quality-chip')),
      btnTriggerLightning: document.getElementById('btn-trigger-lightning'),
      btnTriggerWhale: document.getElementById('btn-trigger-whale'),
      btnTriggerFx: document.getElementById('btn-trigger-fx'),
      btnTriggerHunt: document.getElementById('btn-trigger-hunt'),

      sliders: {
        storm: { input: document.getElementById('slider-storm'), out: document.getElementById('out-storm') },
        density: { input: document.getElementById('slider-density'), out: document.getElementById('out-density') },
        turbulence: { input: document.getElementById('slider-turbulence'), out: document.getElementById('out-turbulence') },
        fx: { input: document.getElementById('slider-fx'), out: document.getElementById('out-fx') },
        wind: { input: document.getElementById('slider-wind'), out: document.getElementById('out-wind') },
        exposure: { input: document.getElementById('slider-exposure'), out: document.getElementById('out-exposure') },
        bloom: { input: document.getElementById('slider-bloom'), out: document.getElementById('out-bloom') },
        biolum: { input: document.getElementById('slider-biolum'), out: document.getElementById('out-biolum') },
        music: { input: document.getElementById('slider-music'), out: document.getElementById('out-music') },
        sfx: { input: document.getElementById('slider-sfx'), out: document.getElementById('out-sfx') },
      },

      entryOverlay: document.getElementById('entry-overlay'),
      btnEnter: document.getElementById('btn-enter'),
      btnEnterCruise: document.getElementById('btn-enter-cruise'),
    };
  }

  _initRangeSliders() {
    const wire = (pair, formatFn, onChange) => {
      if (!pair?.input) return;
      const update = () => {
        syncRangeSlider(pair.input);
        const raw = Number(pair.input.value);
        if (pair.out) pair.out.textContent = formatFn(raw);
        onChange?.(raw);
      };
      syncRangeSlider(pair.input);
      if (pair.out) pair.out.textContent = formatFn(Number(pair.input.value));
      pair.input.addEventListener('input', update);
    };

    wire(this.el.sliders.storm, (v) => `${Math.round(v)}%`, (v) => this.cb.onStormChange?.(v / 100));
    wire(this.el.sliders.density, (v) => `${Math.round(v)}%`, (v) => this.cb.onDensityChange?.(v / 100));
    wire(this.el.sliders.turbulence, (v) => `${Math.round(v)}%`, (v) => this.cb.onTurbulenceChange?.(v / 100));
    wire(this.el.sliders.fx, (v) => `${Math.round(v)}%`, (v) => this.cb.onFxChange?.(v / 100));
    wire(this.el.sliders.wind, (v) => `${Math.round(v)}%`, (v) => this.cb.onWindChange?.(v / 100));
    wire(this.el.sliders.exposure, (v) => (v / 100).toFixed(2), (v) => this.cb.onExposureChange?.(v / 100));
    wire(this.el.sliders.bloom, (v) => `${Math.round(v)}%`, (v) => this.cb.onBloomChange?.(v / 100));
    wire(this.el.sliders.biolum, (v) => `${Math.round(v)}%`, (v) => this.cb.onBiolumChange?.(v / 100));
    wire(this.el.sliders.music, (v) => `${Math.round(v)}%`, (v) => this.cb.onMusicVolumeChange?.(v / 100));
    wire(this.el.sliders.sfx, (v) => `${Math.round(v)}%`, (v) => this.cb.onSfxVolumeChange?.(v / 100));
  }

  _initPopoverExitFallback() {
    const panel = this.el.directorPanel;
    if (!panel) return;

    const supportsDiscretePopover =
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('transition-behavior', 'allow-discrete') &&
      CSS.supports('transition-property', 'overlay');

    if (supportsDiscretePopover) return;

    // Graceful exit animation fallback for browsers lacking discrete display/overlay transitions
    let isClosing = false;
    const animateHidePopover = async () => {
      if (isClosing) return;
      const isOpen = panel.matches(':popover-open') || panel.classList.contains(':popover-open');
      if (!isOpen) return;

      isClosing = true;
      panel.dataset.closing = '';
      try {
        const anims = typeof panel.getAnimations === 'function' ? panel.getAnimations() : [];
        if (anims.length > 0) {
          await Promise.allSettled(anims.map((a) => a.finished));
        }
      } catch {
        // Ignore
      }
      try {
        panel.hidePopover?.();
      } catch {
        panel.classList.remove(':popover-open');
      }
      delete panel.dataset.closing;
      isClosing = false;
    };

    this.el.btnCloseDirector?.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      animateHidePopover();
    }, true);

    this.el.btnDirector?.addEventListener('click', (e) => {
      const isOpen = panel.matches(':popover-open') || panel.classList.contains(':popover-open');
      if (isOpen) {
        e.preventDefault();
        e.stopImmediatePropagation();
        animateHidePopover();
      }
    }, true);
  }

  _bindControls() {
    // Entry overlay buttons
    this.el.btnEnter?.addEventListener('click', () => {
      this.dismissEntry();
      this.cb.onEnterManual?.();
    });

    this.el.btnEnterCruise?.addEventListener('click', () => {
      this.dismissEntry();
      this.cb.onEnterCruise?.();
    });

    // Quick toolbar pills
    this.el.btnSonar?.addEventListener('click', () => {
      this.cb.onTriggerSonar?.();
    });

    this.el.btnAutopilot?.addEventListener('click', () => {
      this.cb.onToggleAutopilot?.();
    });

    this.el.btnAudio?.addEventListener('click', () => {
      this.cb.onToggleAudio?.();
    });

    this.el.btnHud?.addEventListener('click', () => {
      this.toggleHud();
    });

    // Biome selection chips
    for (const chip of this.el.biomeChips) {
      chip.addEventListener('click', () => {
        const raw = chip.dataset.biome;
        const idxOrNull = raw === 'auto' ? null : Number(raw);
        this.setActiveBiomeChip(idxOrNull);
        this.cb.onSelectBiome?.(idxOrNull);
      });
    }

    // Quality selection chips
    for (const chip of this.el.qualityChips) {
      chip.addEventListener('click', () => {
        const quality = chip.dataset.quality;
        if (!quality) return;
        this.setActiveQualityChip(quality);
        this.cb.onSelectQuality?.(quality);
      });
    }

    // Weather & Event buttons
    this.el.btnTriggerLightning?.addEventListener('click', () => {
      this.cb.onTriggerLightning?.();
    });

    this.el.btnTriggerWhale?.addEventListener('click', () => {
      this.cb.onTriggerWhale?.();
    });

    this.el.btnTriggerFx?.addEventListener('click', () => {
      this.cb.onTriggerAtmosphericEvent?.();
    });

    this.el.btnTriggerHunt?.addEventListener('click', () => {
      this.cb.onTriggerHunt?.();
    });
  }

  _bindKeyboardShortcuts() {
    this._onKeyDown = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const target = e.target;
      if (target instanceof Element) {
        const tag = target.tagName;
        if (tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return;
        if (tag === 'INPUT' && target.getAttribute('type') !== 'range') return;
      }

      // Let focused buttons inside Director popover respond naturally to Space
      if (
        e.code === 'Space' &&
        target instanceof HTMLButtonElement &&
        this.el.directorPanel?.contains(target)
      ) {
        return;
      }

      switch (e.code) {
        case 'Space':
          e.preventDefault();
          this.cb.onTriggerSonar?.();
          break;
        case 'KeyP':
          this.cb.onToggleAutopilot?.();
          break;
        case 'KeyM':
          this.cb.onToggleAudio?.();
          break;
        case 'KeyH':
          this.toggleHud();
          break;
        case 'KeyL':
          this.cb.onTriggerLightning?.();
          break;
        case 'KeyK':
          this.cb.onTriggerHunt?.();
          break;
        case 'KeyV':
          this.cb.onNextVista?.();
          break;
        case 'Digit0':
          if (e.shiftKey) {
            this.setActiveBiomeChip(10);
            this.cb.onSelectBiome?.(10);
          } else {
            this.setActiveBiomeChip(null);
            this.cb.onSelectBiome?.(null);
          }
          break;
        case 'Minus':
          this.setActiveBiomeChip(10);
          this.cb.onSelectBiome?.(10);
          break;
        case 'Equal':
          this.setActiveBiomeChip(9);
          this.cb.onSelectBiome?.(9);
          break;
        case 'Digit1':
        case 'Digit2':
        case 'Digit3':
        case 'Digit4':
        case 'Digit5':
        case 'Digit6':
        case 'Digit7':
        case 'Digit8':
        case 'Digit9': {
          const idx = Number(e.code.slice(5)) - 1;
          this.setActiveBiomeChip(idx);
          this.cb.onSelectBiome?.(idx);
          break;
        }
        case 'BracketLeft':
          this.cb.onStepBiome?.(-1);
          break;
        case 'BracketRight':
          this.cb.onStepBiome?.(1);
          break;
        case 'Escape':
          if (!this.entryDismissed) {
            this.dismissEntry();
            this.cb.onEnterCruise?.();
          }
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', this._onKeyDown);
  }

  dismissEntry() {
    if (this.entryDismissed) return;
    this.entryDismissed = true;
    this.el.entryOverlay?.classList.add('is-hidden');
  }

  setHudVisible(visible) {
    this.hudVisible = Boolean(visible);
    document.body.classList.toggle('hud-hidden', !this.hudVisible);
    this.el.btnHud?.setAttribute('aria-pressed', String(this.hudVisible));
  }

  toggleHud() {
    this.setHudVisible(!this.hudVisible);
    return this.hudVisible;
  }

  setAutopilotState(isAutopilot) {
    this.el.btnAutopilot?.setAttribute('aria-pressed', String(Boolean(isAutopilot)));
    if (this.el.autopilotLabel) {
      this.el.autopilotLabel.textContent = isAutopilot ? 'Cruise' : 'Manual';
    }
  }

  setAudioState(enabled) {
    const on = Boolean(enabled);
    this.el.btnAudio?.setAttribute('aria-pressed', String(on));
    if (this.el.iconAudioOn) {
      this.el.iconAudioOn.style.display = on ? '' : 'none';
      this.el.iconAudioOn.toggleAttribute('hidden', !on);
    }
    if (this.el.iconAudioOff) {
      this.el.iconAudioOff.style.display = on ? 'none' : '';
      this.el.iconAudioOff.toggleAttribute('hidden', on);
    }
    if (this.el.audioLabel) {
      this.el.audioLabel.textContent = on ? 'Audio' : 'Muted';
    }
  }

  setActiveBiomeChip(idxOrNull, biomeName = '') {
    const targetKey = idxOrNull === null || idxOrNull === undefined ? 'auto' : String(idxOrNull);
    let activeChip = null;
    for (const chip of this.el.biomeChips) {
      const match = chip.dataset.biome === targetKey;
      chip.classList.toggle('is-active', match);
      if (match) activeChip = chip;
    }
    if (this.el.biomeModeHint) {
      if (targetKey === 'auto') {
        this.el.biomeModeHint.textContent = 'Procedural 3D Drift';
      } else {
        this.el.biomeModeHint.textContent = `Locked · ${biomeName || activeChip?.textContent || 'Strata'}`;
      }
    }
    if (activeChip && this.el.directorPanel?.matches(':popover-open')) {
      activeChip.scrollIntoView({ block: 'nearest' });
    }
  }

  setSliderValue(sliderKey, normalizedValue) {
    const pair = this.el.sliders[sliderKey];
    if (!pair?.input) return;
    const min = Number(pair.input.min || 0);
    const max = Number(pair.input.max || 100);
    const scaled = Math.round(Math.max(min, Math.min(max, normalizedValue * 100)));
    pair.input.value = String(scaled);
    syncRangeSlider(pair.input);
    if (pair.out) {
      pair.out.textContent = sliderKey === 'exposure' ? (scaled / 100).toFixed(2) : `${scaled}%`;
    }
  }

  pulseFxIndicator() {
    this.el.btnTriggerFx?.classList.remove('is-fx-firing');
    void this.el.btnTriggerFx?.offsetWidth;
    this.el.btnTriggerFx?.classList.add('is-fx-firing');
    if (this._fxPulseTimer) clearTimeout(this._fxPulseTimer);
    this._fxPulseTimer = setTimeout(() => {
      this.el.btnTriggerFx?.classList.remove('is-fx-firing');
    }, 950);
  }

  pulseHuntIndicator() {
    this.el.btnTriggerHunt?.classList.remove('is-hunt-firing');
    void this.el.btnTriggerHunt?.offsetWidth;
    this.el.btnTriggerHunt?.classList.add('is-hunt-firing');
    if (this._huntPulseTimer) clearTimeout(this._huntPulseTimer);
    this._huntPulseTimer = setTimeout(() => {
      this.el.btnTriggerHunt?.classList.remove('is-hunt-firing');
    }, 1050);
  }

  announceVista(vistaName) {
    if (!vistaName) return;
    this._vistaBannerText = `VISTA · ${String(vistaName).toUpperCase()}`;
    if (this.el.flightModeChip) {
      this._lastFlightLabel = this._vistaBannerText;
      this.el.flightModeChip.textContent = this._vistaBannerText;
    }
    if (this._vistaBannerTimer) clearTimeout(this._vistaBannerTimer);
    this._vistaBannerTimer = setTimeout(() => {
      this._vistaBannerText = '';
    }, 4200);
  }

  setActiveQualityChip(quality) {
    for (const chip of this.el.qualityChips) {
      chip.classList.toggle('is-active', chip.dataset.quality === quality);
    }
  }

  pulseSonarIndicator() {
    this.el.reticle?.classList.remove('is-pulsing');
    this.el.btnSonar?.classList.remove('is-sonar-firing');
    // Force reflow so rapid re-trigger restarts the ring ripple smoothly
    void this.el.reticle?.offsetWidth;
    this.el.reticle?.classList.add('is-pulsing');
    this.el.btnSonar?.classList.add('is-sonar-firing');

    if (this._sonarPulseTimer) clearTimeout(this._sonarPulseTimer);
    this._sonarPulseTimer = setTimeout(() => {
      this.el.reticle?.classList.remove('is-pulsing');
      this.el.btnSonar?.classList.remove('is-sonar-firing');
    }, 850);
  }

  updateTelemetry(dt, nowMs, data) {
    // Smoothed FPS counter
    this._fpsFrames++;
    this._fpsAccum += dt;
    if (this._fpsAccum >= 0.45) {
      this.currentFps = Math.round(this._fpsFrames / this._fpsAccum);
      this._fpsFrames = 0;
      this._fpsAccum = 0;
      if (this.el.fpsChip) {
        const tag = data.autoScaled ? 'AUTO HDR' : 'HDR';
        this.el.fpsChip.textContent = `${this.currentFps} FPS · ${tag}`;
      }
    }

    // Immediate biome title & mode updates
    const dom = data.biome?.dominant;
    if (dom) {
      if (dom.name !== this._lastBiomeName && this.el.biomeName) {
        this._lastBiomeName = dom.name;
        this.el.biomeName.textContent = dom.name;
      }
      if (dom.subtitle !== this._lastBiomeSubtitle && this.el.biomeSubtitle) {
        this._lastBiomeSubtitle = dom.subtitle;
        this.el.biomeSubtitle.textContent = dom.subtitle;
      }
    }

    // Delicate gradual biome front transition indicator
    if (this.el.biomeTransition) {
      const targetName = data.biome?.transitioningTo;
      const progress = Math.max(0, Math.min(1, Number(data.biome?.transitionProgress ?? 0)));
      const active = Boolean(targetName && progress < 0.995);
      this.el.biomeTransition.hidden = !active;
      if (active) {
        const label = `DRIFTING \u2192 ${String(targetName).toUpperCase()}`;
        if (label !== this._lastTransitionLabel && this.el.biomeTransitionText) {
          this._lastTransitionLabel = label;
          this.el.biomeTransitionText.textContent = label;
        }
        if (this.el.biomeTransitionFill) {
          this.el.biomeTransitionFill.style.setProperty('--transition-progress', `${Math.round(progress * 100)}%`);
        }
      } else {
        this._lastTransitionLabel = '';
      }
    }

    const modeLabel = this._vistaBannerText
      ? this._vistaBannerText
      : data.eclipseAmount > 0.35
        ? 'GALILEAN ECLIPSE'
        : data.boostAmount > 0.35
          ? 'AFTERBURNER BOOST'
          : data.autopilot
            ? 'AUTOPILOT CRUISE'
            : 'MANUAL FLIGHT';
    if (modeLabel !== this._lastFlightLabel && this.el.flightModeChip) {
      this._lastFlightLabel = modeLabel;
      this.el.flightModeChip.textContent = modeLabel;
    }

    // Storm beacon indicator
    if (this.el.stormBeacon) {
      const stormy = data.effectiveStorm > 0.56 || data.lightningFlash > 0.15;
      this.el.stormBeacon.classList.toggle('is-storm', stormy);
    }

    // Throttle numeric telemetry DOM updates (~8 Hz) to avoid unnecessary reflows
    if (nowMs - this._lastTelemetryUpdate < 120) return;
    this._lastTelemetryUpdate = nowMs;

    if (data.biome) {
      const altY = Number.isFinite(data.altitudeY) ? data.altitudeY : 0;
      const stratumLabel =
        altY >= 600
          ? 'EXOSPHERE · CLOUD TOPS'
          : altY >= 140
            ? 'UPPER AMMONIA DECK'
            : altY >= -420
              ? 'HYDROSULFIDE CANYON'
              : 'ABYSSAL WATER SUPERCELL';
      if (this.el.telemetryKicker && stratumLabel !== this._lastStratumLabel) {
        this._lastStratumLabel = stratumLabel;
        this.el.telemetryKicker.textContent = `JOVIAN PROBE · ${stratumLabel}`;
      }

      // Exponential Jovian barometric scale height coupled seamlessly to continuous vertical altitude
      const altPressureMult = Math.exp(-altY / 420.0);
      const realPressure = Math.max(0.08, Math.min(180, data.biome.pressure * altPressureMult));
      if (this.el.metricPressure) {
        const fmtP = realPressure < 10 ? realPressure.toFixed(2) : realPressure.toFixed(1);
        this.el.metricPressure.innerHTML = `${fmtP} <span>BAR</span>`;
      }
      if (this.el.metricWind) {
        const stratWindScale = altY > 420 ? Math.max(0.18, 1.0 - (altY - 420) / 700) : 1.0;
        const displayWind = Math.max(12, Math.round(data.biome.wind * data.windMultiplier * stratWindScale));
        this.el.metricWind.innerHTML = `${displayWind} <span>KM/H</span>`;
      }
      if (this.el.metricTemp) {
        const altTempDelta = Math.max(-78, Math.min(190, -altY * 0.14));
        this.el.metricTemp.innerHTML = `${Math.max(92, Math.round(data.biome.temp + altTempDelta))} <span>K</span>`;
      }
    }

    if (this.el.metricBio) {
      this.el.metricBio.innerHTML = `${Math.max(0, Math.round(data.nearbyBioCount || 0))} <span>NEAR</span>`;
    }
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    if (this._sonarPulseTimer) clearTimeout(this._sonarPulseTimer);
    if (this._fxPulseTimer) clearTimeout(this._fxPulseTimer);
    if (this._huntPulseTimer) clearTimeout(this._huntPulseTimer);
    if (this._vistaBannerTimer) clearTimeout(this._vistaBannerTimer);
  }
}
