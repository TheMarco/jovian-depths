import * as THREE from 'three';

const WRAP_THRESHOLD = 8000;
const WRAP_PERIOD = 4096;

const BASE_FOV = 62;
const BOOST_FOV = 74;

const _qPitch = new THREE.Quaternion();
const _qYaw = new THREE.Quaternion();
const _qRoll = new THREE.Quaternion();
const _qTarget = new THREE.Quaternion();
const _axisX = new THREE.Vector3(1, 0, 0);
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);

const _localRight = new THREE.Vector3();
const _localUp = new THREE.Vector3();
const _localForward = new THREE.Vector3();
const _desiredVel = new THREE.Vector3();
const _accel = new THREE.Vector3();
const _windDrift = new THREE.Vector3();
const _vortexClamped = new THREE.Vector3();
const _toTarget = new THREE.Vector3();
const _tangent = new THREE.Vector3();
const _steerDir = new THREE.Vector3();
const _orbitDir = new THREE.Vector3();
const _sunTiltDir = new THREE.Vector3();
const _vistaLookTarget = new THREE.Vector3();
const _vistaDir = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _lookMat = new THREE.Matrix4();
const _upRef = new THREE.Vector3();
const _zeroVec = new THREE.Vector3(0, 0, 0);

/**
 * Full 6DoF Quaternion Free-Flight Controller with Cinematic Autopilot Cruise.
 * - Zero gimbal lock, zero vertical pitch clamp (fly straight up, straight down, inverted, or barrel roll).
 * - Subtle Jovian wind drift & storm turbulence buffeting.
 * - Floating-origin precision management at 8000m in seamless 4096m steps.
 */
export class FlightController {
  constructor(camera, canvas, options = {}) {
    this.camera = camera;
    this.canvas = canvas;
    this.onModeChange = options.onModeChange || null;
    this.canSteer = options.canSteer || (() => true);

    // Ensure starting camera is at origin looking along -Z so initial showcase herd is framed on frame 1
    this.camera.position.set(0, 0, 0);
    this.camera.quaternion.identity();

    this.velocity = new THREE.Vector3(0, 0, -18);
    this.angularVel = new THREE.Vector3(0, 0, 0); // x = pitch, y = yaw, z = roll (camera-local rad/s)
    this.forward = new THREE.Vector3(0, 0, -1);
    this.worldOffset = new THREE.Vector3(0, 0, 0);
    this.worldPosition = new THREE.Vector3(0, 0, 0);
    this.lastOriginShift = new THREE.Vector3(0, 0, 0);

    this.autopilot = true;
    this.cruiseThrottle = 42; // Adjustable via mouse wheel (18..140 m/s)
    this.manualBaseSpeed = 58;
    this.boostAmount = 0;
    this.isBoosting = false;
    this.speed = 18;
    this.currentFov = BASE_FOV;

    // Input state
    this.keys = new Set();
    this.isDragging = false;
    this.activePointerId = null;
    this.lastPointerX = 0;
    this.lastPointerY = 0;
    this.isPointerLocked = false;

    // Subtle cruise look-override timer (lets user drag-look during Autopilot before smoothly resuming curves)
    this.userLookTimer = 0;
    this.vistaHoldTimer = 0;
    this.linger = 0;
    this.cruisePhase = 0;
    this.orbitSign = 1;

    // Smooth cinematic Scenic Vista glide state (V key / nextVista)
    this._vistaGlide = {
      active: false,
      elapsed: 0,
      duration: 1.85,
      startPos: new THREE.Vector3(),
      endPos: new THREE.Vector3(),
      startQuat: new THREE.Quaternion(),
      endQuat: new THREE.Quaternion(),
    };

    this._bindEvents();
  }

  _isTextInputTarget(target) {
    if (!target || !(target instanceof Element)) return false;
    const tag = target.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (tag === 'INPUT' && target.getAttribute('type') !== 'range') return true;
    return target.isContentEditable === true;
  }

  _bindEvents() {
    this._onKeyDown = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || !this.canSteer()) return;
      if (this._isTextInputTarget(e.target)) return;

      const code = e.code;
      this.keys.add(code);

      // Touching flight movement keys smoothly hands control to manual flight
      if (
        code === 'KeyW' ||
        code === 'KeyA' ||
        code === 'KeyS' ||
        code === 'KeyD' ||
        code === 'KeyR' ||
        code === 'KeyF' ||
        code === 'KeyQ' ||
        code === 'KeyE'
      ) {
        this._vistaGlide.active = false;
        if (this.autopilot) {
          this.setAutopilot(false);
        }
      }
    };

    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
    };

    this._onWindowBlur = () => {
      this.keys.clear();
      this._endDrag();
    };

    this._onPointerDown = (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (this.isPointerLocked) return;

      this.isDragging = true;
      this.activePointerId = e.pointerId;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.canvas.classList.add('is-dragging');
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unsupported in synthetic test events
      }
    };

    this._onPointerMove = (e) => {
      if (this.isPointerLocked) {
        const dx = Math.max(-140, Math.min(140, e.movementX || 0));
        const dy = Math.max(-140, Math.min(140, e.movementY || 0));
        this._applyLookDelta(dx, dy, 0.0022);
        return;
      }

      if (!this.isDragging || (this.activePointerId !== null && e.pointerId !== this.activePointerId)) {
        return;
      }
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;

      // Dragging canvas rotates view intuitively
      this._applyLookDelta(dx, dy, 0.0031);
    };

    this._onPointerUp = (e) => {
      if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
      this._endDrag();
    };

    this._onDblClick = () => {
      if (document.pointerLockElement === this.canvas) {
        document.exitPointerLock?.();
      } else {
        try {
          const p = this.canvas.requestPointerLock?.();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch {
          // Pointer lock optional
        }
      }
    };

    this._onPointerLockChange = () => {
      this.isPointerLocked = document.pointerLockElement === this.canvas;
      this.canvas.classList.toggle('is-locked', this.isPointerLocked);
      if (this.isPointerLocked) {
        this._endDrag();
      }
    };

    this._onWheel = (e) => {
      e.preventDefault();
      const delta = -Math.sign(e.deltaY) * Math.min(16, Math.abs(e.deltaY) * 0.14);
      this.cruiseThrottle = THREE.MathUtils.clamp(this.cruiseThrottle + delta, 16, 140);
      this.manualBaseSpeed = THREE.MathUtils.clamp(this.cruiseThrottle * 1.32, 24, 185);
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onWindowBlur);
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
    this.canvas.addEventListener('dblclick', this._onDblClick);
    document.addEventListener('pointerlockchange', this._onPointerLockChange);
    this.canvas.addEventListener('wheel', this._onWheel, { passive: false });
  }

  _endDrag() {
    if (!this.isDragging) return;
    if (this.activePointerId !== null) {
      try {
        this.canvas.releasePointerCapture(this.activePointerId);
      } catch {
        // Ignore
      }
    }
    this.isDragging = false;
    this.activePointerId = null;
    this.canvas.classList.remove('is-dragging');
  }

  _applyLookDelta(dx, dy, sensitivity) {
    // Yaw around local Y, pitch around local X (true 6DoF, zero gimbal lock)
    this._vistaGlide.active = false;
    this.angularVel.y = THREE.MathUtils.clamp(this.angularVel.y - dx * sensitivity * 16.0, -3.4, 3.4);
    this.angularVel.x = THREE.MathUtils.clamp(this.angularVel.x - dy * sensitivity * 16.0, -3.4, 3.4);
    if (this.autopilot) {
      this.userLookTimer = 2.6;
    }
  }

  setAutopilot(enabled) {
    const next = Boolean(enabled);
    if (this.autopilot === next) return;
    this.autopilot = next;
    if (!next) {
      // Keep a gentle forward glide so transition into manual flight feels weightless
      this.forward.set(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
      if (this.velocity.length() < 12) {
        this.velocity.copy(this.forward).multiplyScalar(18);
      }
    }
    this.onModeChange?.(this.autopilot);
  }

  toggleAutopilot() {
    this.setAutopilot(!this.autopilot);
    return this.autopilot;
  }

  teleport(x, y, z) {
    this._vistaGlide.active = false;
    this.camera.position.set(x, y, z);
    this.velocity.set(0, 0, 0);
    this.angularVel.set(0, 0, 0);
    this.boostAmount = 0;
    this.worldPosition.copy(this.camera.position).add(this.worldOffset);
    this.camera.updateMatrixWorld();
  }

  /**
   * Smoothly glides (or snaps if instant=true) to a curated IMAX Scenic Vista framing.
   */
  glideToVista(pos, lookTarget, { duration = 1.85, instant = false } = {}) {
    const px = Array.isArray(pos) ? pos[0] : pos.x;
    const py = Array.isArray(pos) ? pos[1] : pos.y;
    const pz = Array.isArray(pos) ? pos[2] : pos.z;
    const lx = Array.isArray(lookTarget) ? lookTarget[0] : lookTarget.x;
    const ly = Array.isArray(lookTarget) ? lookTarget[1] : lookTarget.y;
    const lz = Array.isArray(lookTarget) ? lookTarget[2] : lookTarget.z;

    if (instant || duration <= 0.01) {
      this.teleport(px, py, pz);
      this.lookAt(lx, ly, lz);
      this.vistaHoldTimer = 5.5;
      return;
    }

    const g = this._vistaGlide;
    g.startPos.copy(this.camera.position);
    g.endPos.set(px, py, pz);
    g.startQuat.copy(this.camera.quaternion).normalize();

    _vistaLookTarget.set(lx, ly, lz);
    _vistaDir.subVectors(_vistaLookTarget, g.endPos);
    if (_vistaDir.lengthSq() < 1e-6) {
      g.endQuat.copy(g.startQuat);
    } else {
      _vistaDir.normalize();
      if (Math.abs(_vistaDir.dot(_worldUp)) > 0.992) {
        _upRef.set(0, 0, _vistaDir.y > 0 ? 1 : -1);
      } else {
        _upRef.copy(_worldUp);
      }
      _lookMat.lookAt(g.endPos, _vistaLookTarget, _upRef);
      g.endQuat.setFromRotationMatrix(_lookMat).normalize();
    }

    g.elapsed = 0;
    g.duration = Math.max(0.35, duration);
    g.active = true;
    this.angularVel.set(0, 0, 0);
    this.boostAmount = 0;
    this.vistaHoldTimer = 5.5;
    this.linger = 0;
  }

  lookAt(x, y, z) {
    const target = new THREE.Vector3(x, y, z);
    const dir = target.clone().sub(this.camera.position);
    if (dir.lengthSq() < 1e-6) return;
    dir.normalize();

    // Pick a stable up vector even when looking straight up (0, 1, 0) or straight down (0, -1, 0)!
    const upDot = Math.abs(dir.dot(_worldUp));
    if (upDot > 0.992) {
      // Keep horizon-consistent Z axis as reference when staring straight into zenith/abyss
      _upRef.set(0, 0, dir.y > 0 ? 1 : -1);
    } else {
      _upRef.copy(_worldUp);
    }

    _lookMat.lookAt(this.camera.position, target, _upRef);
    this.camera.quaternion.setFromRotationMatrix(_lookMat).normalize();
    this.angularVel.set(0, 0, 0);
    this.forward.set(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    this.camera.updateMatrixWorld();
  }

  update(dt, elapsed, env = {}) {
    this.lastOriginShift.setScalar(0);
    const safeDt = Math.min(Math.max(dt, 0.0001), 0.08);
    const stormIntensity = env.stormIntensity ?? 0.35;
    const windMultiplier = env.windMultiplier ?? 1.0;
    const showcaseTarget = env.showcaseTarget ?? null;
    const sunDir = env.sunDir ?? null;
    const vortexForce = env.vortexForce ?? null;
    const cameraCloudDensity = env.cameraCloudDensity ?? 0;
    this.clearance = env.clearance ?? null;

    // Active silky Scenic Vista glide overrides flight physics cleanly until settled
    if (this._vistaGlide.active) {
      const g = this._vistaGlide;
      g.elapsed += safeDt;
      const u = THREE.MathUtils.clamp(g.elapsed / g.duration, 0, 1);
      // Quintic S-curve ease-in-out for weightless IMAX documentary camera glide
      const s = u * u * u * (u * (u * 6 - 15) + 10);

      this.camera.position.lerpVectors(g.startPos, g.endPos, s);
      this.camera.quaternion.slerpQuaternions(g.startQuat, g.endQuat, s).normalize();

      this.forward.set(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
      this.velocity.copy(this.forward).multiplyScalar(this.autopilot ? this.cruiseThrottle * 0.55 : 14);
      this.worldPosition.copy(this.camera.position).add(this.worldOffset);
      this.speed = this.velocity.length();

      if (u >= 1.0) {
        g.active = false;
      }
      return;
    }

    // Extract current camera-local basis vectors
    _localRight.set(1, 0, 0).applyQuaternion(this.camera.quaternion).normalize();
    _localUp.set(0, 1, 0).applyQuaternion(this.camera.quaternion).normalize();
    _localForward.set(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();

    const shiftHeld = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const targetBoost = shiftHeld ? 1.0 : 0.0;
    this.isBoosting = shiftHeld;
    this.boostAmount += (targetBoost - this.boostAmount) * (1.0 - Math.exp(-safeDt * 4.5));

    // Roll via Q/E (always smooth camera-local Z rotation)
    const rollInput = (this.keys.has('KeyQ') ? 1 : 0) - (this.keys.has('KeyE') ? 1 : 0);
    if (rollInput !== 0) {
      this.angularVel.z += rollInput * 4.2 * safeDt;
      this.angularVel.z = THREE.MathUtils.clamp(this.angularVel.z, -2.4, 2.4);
    }

    // Apply local 6DoF angular velocity (pitch X, yaw Y, roll Z) -> zero gimbal lock!
    if (this.angularVel.lengthSq() > 1e-8) {
      _qPitch.setFromAxisAngle(_axisX, this.angularVel.x * safeDt);
      _qYaw.setFromAxisAngle(_axisY, this.angularVel.y * safeDt);
      _qRoll.setFromAxisAngle(_axisZ, this.angularVel.z * safeDt);

      this.camera.quaternion.multiply(_qYaw).multiply(_qPitch).multiply(_qRoll).normalize();
    }

    // Smooth inertial angular damping
    const angDamp = Math.exp(-safeDt * (this.isDragging || this.isPointerLocked ? 10.5 : 6.2));
    this.angularVel.x *= angDamp;
    this.angularVel.y *= angDamp;
    this.angularVel.z *= Math.exp(-safeDt * (rollInput !== 0 ? 2.4 : 5.4));

    // Recompute basis after user rotation
    _localRight.set(1, 0, 0).applyQuaternion(this.camera.quaternion).normalize();
    _localUp.set(0, 1, 0).applyQuaternion(this.camera.quaternion).normalize();
    _localForward.set(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();

    if (this.autopilot) {
      this._updateAutopilot(safeDt, elapsed, stormIntensity, showcaseTarget, sunDir, cameraCloudDensity);
    } else {
      this._updateManualFlight(safeDt, elapsed, stormIntensity, windMultiplier);
    }

    // Subtle atmospheric Jovian wind drift & storm turbulence buffeting
    const turbScale = (0.18 + stormIntensity * 0.95 + this.boostAmount * 0.35) * windMultiplier;
    const beltShear = Math.sin(this.worldPosition.y * 0.0065 + elapsed * 0.08);
    _windDrift.set(
      (3.6 + 2.8 * beltShear) * windMultiplier + Math.sin(elapsed * 1.7 + this.camera.position.z * 0.01) * 2.4 * turbScale,
      Math.sin(elapsed * 1.15 + this.camera.position.x * 0.008) * 1.65 * turbScale,
      Math.cos(elapsed * 1.38 + this.camera.position.y * 0.009) * 2.1 * turbScale
    );

    // Limit how far a rolling front can push the probe off its course.
    if (env.gust) _windDrift.addScaledVector(env.gust, this.autopilot ? 0.28 : 0.46);

    // Keep first 3 seconds silky stable when scene first loads
    const introCalm = THREE.MathUtils.smoothstep(elapsed, 0.5, 4.0);
    const appliedWindScale = this.autopilot ? 0.25 * introCalm : 0.45 * introCalm;

    this.camera.position.addScaledVector(this.velocity, safeDt);
    this.camera.position.addScaledVector(_windDrift, safeDt * appliedWindScale);

    // Real tangential cyclonic swirl + vertical updraft turbulence near Jovian tornado funnels
    let vortexBuffet = 0;
    if (vortexForce && introCalm > 0.05) {
      const vfSq = vortexForce.lengthSq();
      if (vfSq > 1e-4) {
        const vfMag = Math.sqrt(vfSq);
        const clampedMag = Math.min(vfMag, 72.0);
        _vortexClamped.copy(vortexForce).multiplyScalar(clampedMag / vfMag);
        const vScale = (this.autopilot ? 0.34 : 0.72) * introCalm;
        this.camera.position.addScaledVector(_vortexClamped, safeDt * vScale);
        vortexBuffet = Math.min(1.0, clampedMag / 34.0);
      }
    }

    // Subtle rotational storm, in-cloud airplane turbulence & cyclonic vortex buffet
    const cloudChop = THREE.MathUtils.smoothstep(cameraCloudDensity, 0.22, 0.88) * Math.sqrt(env.turbulence ?? 1);
    if (introCalm > 0.05 && cloudChop > 0.01) {
      // Gentle physical airframe thermal lift/drop chop while punching through dense billowing clouds
      const speedFactor = 0.45 + Math.min(1.4, this.velocity.length() / 58.0);
      const chopY =
        (Math.sin(elapsed * 7.4) * 0.65 + Math.cos(elapsed * 12.1 + 0.9) * 0.35) *
        cloudChop *
        speedFactor *
        3.2;
      const chopX = Math.sin(elapsed * 6.2 + 2.1) * cloudChop * speedFactor * 2.1;
      this.camera.position.x += chopX * safeDt * introCalm;
      this.camera.position.y += chopY * safeDt * introCalm;
    }

    if (
      introCalm > 0.05 &&
      (stormIntensity > 0.35 || this.boostAmount > 0.1 || vortexBuffet > 0.02 || cloudChop > 0.02)
    ) {
      const speedNorm = Math.min(1.5, this.velocity.length() / 55.0);
      const cloudVib = cloudChop * (0.042 + 0.036 * speedNorm);
      const buffet =
        (Math.max(0, stormIntensity - 0.3) * 0.055 + this.boostAmount * 0.022 + vortexBuffet * 0.14) *
        introCalm;
      const bPitch =
        (Math.sin(elapsed * 5.3) * Math.cos(elapsed * 2.1) * buffet +
          Math.sin(elapsed * 11.7) * Math.cos(elapsed * 6.9) * cloudVib * introCalm) *
        safeDt;
      const bRoll =
        ((Math.sin(elapsed * 4.1 + 1.3) * 1.45 + vortexBuffet * 0.65) * buffet +
          Math.sin(elapsed * 9.3 + 0.7) * cloudVib * 1.55 * introCalm) *
        safeDt;
      const bYaw = Math.cos(elapsed * 8.1 + 1.9) * cloudVib * 0.55 * introCalm * safeDt;
      _qPitch.setFromAxisAngle(_axisX, bPitch);
      _qYaw.setFromAxisAngle(_axisY, bYaw);
      _qRoll.setFromAxisAngle(_axisZ, bRoll);
      this.camera.quaternion.multiply(_qYaw).multiply(_qPitch).multiply(_qRoll).normalize();
    }

    // Floating-origin precision wrap (> 8000m wrapped in exact 4096m multiples)
    const pos = this.camera.position;
    if (Math.abs(pos.x) > WRAP_THRESHOLD) {
      const sx = Math.sign(pos.x) * WRAP_PERIOD;
      pos.x -= sx;
      this.worldOffset.x += sx;
      this.lastOriginShift.x = -sx;
    }
    if (Math.abs(pos.y) > WRAP_THRESHOLD) {
      const sy = Math.sign(pos.y) * WRAP_PERIOD;
      pos.y -= sy;
      this.worldOffset.y += sy;
      this.lastOriginShift.y = -sy;
    }
    if (Math.abs(pos.z) > WRAP_THRESHOLD) {
      const sz = Math.sign(pos.z) * WRAP_PERIOD;
      pos.z -= sz;
      this.worldOffset.z += sz;
      this.lastOriginShift.z = -sz;
    }

    // Dynamic FOV widening during afterburner boost
    const targetFov = THREE.MathUtils.lerp(BASE_FOV, BOOST_FOV, this.boostAmount);
    if (Math.abs(targetFov - this.currentFov) > 0.02) {
      this.currentFov += (targetFov - this.currentFov) * (1.0 - Math.exp(-safeDt * 6.0));
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    this.forward.set(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    this.worldPosition.copy(this.camera.position).add(this.worldOffset);
    this.speed = this.velocity.length();
  }

  _updateAutopilot(dt, elapsed, stormIntensity, showcaseTarget, sunDir, cameraCloudDensity = 0) {
    this.cruisePhase += dt;
    if (this.userLookTimer > 0) {
      this.userLookTimer = Math.max(0, this.userLookTimer - dt);
    }
    if (this.vistaHoldTimer > 0) {
      this.vistaHoldTimer = Math.max(0, this.vistaHoldTimer - dt);
    }

    // V7 4-Layer Vertical IMAX Documentary Tour (120s cycle = 4 acts x 30s):
    //   Act 0: Sunlit Canyon Overlook Glide (y ~ +55m)
    //   Act 1: Stratospheric Ascent & Space Skim (climbs to y ~ +790m over Jupiter's cloud tops & glowing limb!)
    //   Act 2: Sweeping Terracotta Canyon Descent (banks down through sunlit ammonia & canyons to y ~ -110m)
    //   Act 3: Abyssal Water-Cloud Supercell Dive & Return (plunges to y ~ -690m among superbolts, then lifts!)
    const giveWay = this.clearance?.length() ?? 0;
    const actElapsed = Math.max(0, this.cruisePhase - 6.0);
    const actCycle = (actElapsed % 120.0) / 30.0;
    const actIdx = Math.floor(actCycle);
    const actT = actCycle - actIdx;

    const actSpeedScale = actIdx === 1 ? 1.18 : actIdx === 3 ? 1.14 : 0.90;
    // Ease out of the opening encounter before accelerating into the cloud deck.
    const departure = 0.24 + 0.76 * THREE.MathUtils.smoothstep(elapsed, 3.0, 9.0);
    // Hover where something is about to happen.
    this.linger = Math.max(0, this.linger - dt);
    const hover = 1.0 - 0.9 * THREE.MathUtils.smoothstep(this.linger, 0.0, 2.5);
    const cruiseSpeed = this.cruiseThrottle * actSpeedScale * (1.0 + this.boostAmount * 1.65) * departure * hover;

    // Hold curated scenic vista framing serenely for ~5s after pressing V before resuming documentary sweeps
    if (!this.isDragging && this.userLookTimer <= 0.01 && this.vistaHoldTimer <= 0.01) {
      const openingBlend = THREE.MathUtils.smoothstep(elapsed, 4.5, 13.0);
      const curAltY = this.camera.position.y + this.worldOffset.y;

      let yawSweep = Math.sin(this.cruisePhase * 0.072) * 0.48 * openingBlend;
      let targetAltY = 45.0;
      let pitchOverlay = 0.0;

      if (actIdx === 0) {
        // Act 0 — Sunlit Ammonia Canyon Glide: sweeping gently alongside colossal banded cloud cliffs
        yawSweep = (0.34 * Math.sin(this.cruisePhase * 0.062) + 0.14) * openingBlend;
        targetAltY = 40.0 + actT * 140.0;
        pitchOverlay = 0.05 * Math.sin(actT * Math.PI);
      } else if (actIdx === 1) {
        // Act 1 — Stratospheric Ascent & Cloud-Top Space Skim (reaches +790m within ~45-55s!)
        yawSweep = (-0.28 * Math.sin(this.cruisePhase * 0.050) - 0.10) * openingBlend;
        const climbCurve = THREE.MathUtils.smoothstep(actT, 0.0, 0.62);
        targetAltY = 180.0 + climbCurve * 630.0;
        // Once skimming above the cloud tops, tilt gaze slightly down toward Jupiter's glowing curved horizon
        pitchOverlay = actT > 0.65 ? -0.10 * THREE.MathUtils.smoothstep(actT, 0.65, 0.95) : 0.08;
      } else if (actIdx === 2) {
        // Act 2 — Sweeping Canyon Descent & Leviathan Panorama (majestic glide from cloud tops into ochre canyons)
        yawSweep = Math.sin(this.cruisePhase * 0.076 + 0.8) * 0.50 * openingBlend;
        const descendCurve = THREE.MathUtils.smoothstep(actT, 0.0, 0.85);
        targetAltY = 760.0 - descendCurve * 920.0;
        pitchOverlay = -0.04;
      } else {
        // Act 3 — Abyssal Supercell Plunge & Return Ascent (dives to -700m, then rises back toward sunlit canyons!)
        yawSweep = Math.sin(this.cruisePhase * 0.082) * 0.44 * openingBlend;
        const diveArc = Math.sin(actT * Math.PI); // peaks at mid-act (~-700m), climbs back cleanly by act end
        targetAltY = -140.0 - diveArc * 580.0 + (cameraCloudDensity > 0.72 ? 60.0 : 0.0);
        pitchOverlay = actT > 0.68 ? 0.12 : -0.05;
      }

      const altErr = targetAltY - curAltY;
      const altPitch = THREE.MathUtils.clamp(altErr * 0.00088, -0.34, 0.34);
      const pitchSweep = THREE.MathUtils.clamp((altPitch + pitchOverlay) * openingBlend, -0.38, 0.38);

      _steerDir.set(
        Math.sin(yawSweep),
        pitchSweep,
        -Math.cos(yawSweep)
      ).normalize();

      // Gently incline sightline toward sunlit sky breaks during Acts 0 & 2 for dramatic backlit rims
      if (sunDir && openingBlend > 0.25 && (actIdx === 0 || actIdx === 2)) {
        _sunTiltDir.set(sunDir.x * 0.65, Math.min(0.28, sunDir.y * 0.45), sunDir.z * 0.65 - 0.35).normalize();
        const sunPull = (actIdx === 2 ? 0.16 : 0.10) * openingBlend;
        _steerDir.lerp(_sunTiltDir, sunPull).normalize();
      }

      // Frame distant mega-fauna at grand IMAX standoff when cruising mid-canyons (skip while climbing into space!)
      if (showcaseTarget && openingBlend > 0.2 && actIdx !== 1 && curAltY < 480.0) {
        _toTarget.copy(showcaseTarget).sub(this.camera.position);
        const dist = _toTarget.length();
        if (dist > 20 && dist < 960) {
          _toTarget.multiplyScalar(1.0 / dist);

          _tangent.crossVectors(_worldUp, _toTarget);
          if (_tangent.lengthSq() < 0.01) _tangent.set(1, 0, 0);
          _tangent.normalize().multiplyScalar(this.orbitSign);

          const standoff = actIdx === 2 ? 285 : 330;
          const approachWeight = THREE.MathUtils.clamp((dist - standoff) / 210, -0.55, 0.58);
          // Pass alongside the colony, then let the horizon take over. Ease
          // out at both ends instead of banking abruptly at the range limit.
          const actAffinity = actIdx === 2 ? 0.34 : 0.22;
          const approach = 1 - THREE.MathUtils.smoothstep(dist, 380, 820);
          const release = THREE.MathUtils.smoothstep(dist, 50, 175);
          const targetInfluence = approach * release * actAffinity * openingBlend;

          _orbitDir
            .copy(_tangent)
            .multiplyScalar(0.84)
            .addScaledVector(_toTarget, approachWeight)
            .addScaledVector(_worldUp, THREE.MathUtils.clamp(altPitch * 0.65, -0.22, 0.22))
            .normalize();

          _steerDir.lerp(_orbitDir, targetInfluence).normalize();
        }
      }

      // Swing wide of an animal ahead.
      if (giveWay > 0) _steerDir.addScaledVector(this.clearance, 0.8).normalize();

      // Compute stately IMAX banked horizon orientation (gentle <= 16° bank for serene planetary scale)
      const bankAngle = THREE.MathUtils.clamp(
        _localRight.dot(_steerDir) * -0.34 + Math.sin(this.cruisePhase * 0.095) * 0.045,
        -0.28,
        0.28
      );
      _upRef.copy(_worldUp).addScaledVector(_localRight, Math.sin(bankAngle)).normalize();

      _lookMat.lookAt(_zeroVec, _steerDir, _upRef);
      _qTarget.setFromRotationMatrix(_lookMat);

      const slerpRate = 1.0 - Math.exp(-dt * (0.36 + stormIntensity * 0.06 + 0.5 * giveWay));
      this.camera.quaternion.slerp(_qTarget, slerpRate).normalize();
    }

    // Propel smoothly along camera forward vector
    _localForward.set(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    _desiredVel.copy(_localForward).multiplyScalar(cruiseSpeed);
    if (giveWay > 0) _desiredVel.addScaledVector(this.clearance, 24);
    const velLerp = 1.0 - Math.exp(-dt * 2.1);
    this.velocity.lerp(_desiredVel, velLerp);
  }

  _updateManualFlight(dt, _elapsed, _stormIntensity, _windMultiplier) {
    const moveFwd = (this.keys.has('KeyW') ? 1 : 0) - (this.keys.has('KeyS') ? 1 : 0);
    const moveRight = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
    const moveUp = (this.keys.has('KeyR') ? 1 : 0) - (this.keys.has('KeyF') ? 1 : 0);

    _accel.set(0, 0, 0);
    if (moveFwd !== 0) _accel.addScaledVector(_localForward, moveFwd);
    if (moveRight !== 0) _accel.addScaledVector(_localRight, moveRight);
    if (moveUp !== 0) _accel.addScaledVector(_localUp, moveUp);

    const speedMult = 1.0 + this.boostAmount * 1.85;
    const maxSpeed = this.manualBaseSpeed * speedMult;

    if (_accel.lengthSq() > 0.001) {
      _accel.normalize().multiplyScalar(maxSpeed);
      const accelLerp = 1.0 - Math.exp(-dt * (3.6 + this.boostAmount * 2.2));
      this.velocity.lerp(_accel, accelLerp);
    } else {
      // Smooth aerodynamic drag when coasting (retains gentle floating momentum)
      const drag = Math.exp(-dt * 1.85);
      this.velocity.multiplyScalar(drag);
    }
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onWindowBlur);
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
    this.canvas.removeEventListener('dblclick', this._onDblClick);
    document.removeEventListener('pointerlockchange', this._onPointerLockChange);
    this.canvas.removeEventListener('wheel', this._onWheel);
  }
}
