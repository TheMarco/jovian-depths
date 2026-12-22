import { MathUtils, Vector3, Vector4 } from 'three';

// Shared by the regional weather map, the density probe and both cloud
// passes. Local winds, airborne mist and precipitation use real time.
export const CLOUD_TIME_SCALE = 1 / 20;

// Profiles follow the eleven biome IDs. The last three columns describe the
// fraction of condensate falling as mist, hail or charged droplets. The
// remainder falls as long liquid needles. Carbon crystals use a separate mesh.
const PROFILES = [
  // shear, convection, mist, hail, charge
  [0.60, 0.70, 0.85, 0.00, 0.00], // Ammonia
  [1.55, 1.16, 0.12, 0.36, 0.06], // Great Red Cyclone
  [0.54, 0.82, 0.96, 0.00, 0.00], // Rose-gold
  [1.42, 0.32, 0.00, 1.00, 0.00], // Turquoise
  [0.86, 0.49, 0.30, 0.00, 0.70], // Sulfur
  [0.46, 1.10, 0.84, 0.00, 0.00], // Amber
  [1.21, 1.52, 0.00, 0.25, 0.00], // Obsidian
  [0.86, 0.75, 0.61, 0.00, 0.23], // Phosphine
  [1.38, 1.41, 0.00, 0.00, 1.00], // Plasma
  [0.87, 0.92, 0.00, 0.82, 0.00], // Diamond
  [0.42, 0.38, 1.00, 0.00, 0.00], // Twilight
];

const MODES = {
  dry: [0, 0, 0, 0, 0],
  mist: [0.88, 1, 0, 0, 0],
  rain: [1.32, 0, 0, 0, 0],
  hail: [1.06, 0, 1, 0, 0],
  plasma: [1.02, 0, 0, 1, 0],
  diamond: [0, 0, 0, 0, 1.55],
};

export class WeatherField {
  constructor() {
    this.phase = 0;
    this.gust = new Vector3();
    this.rain = new Vector3();
    this.flow = new Vector4();
    this.wakeBody = new Vector4(0, 0, 0, 0);
    this.wakeFlow = new Vector4(1, 0, 0, 0);
    this.wakeLight = new Vector3();
    this._source = null;
    this._drift = new Vector3();
    this._relativeFlow = new Vector3();
    // Convection, wind shear, rain deck and upper ice, in that order.
    this.cloudProfile = new Vector4(0.25, 0.25, 0, 0);
    this._nextCloudProfile = new Vector4();
    this.density = 0;
    this.diamond = 0;
    this.fallSpeed = 0;
    this.mode = 'auto';
    this.jet = 1;
    this.initialized = false;
  }

  // The wake is stored beside its animal, so it moves with a wrapped origin.
  shiftOrigin(delta) {
    this.wakeBody.x += delta.x;
    this.wakeBody.y += delta.y;
    this.wakeBody.z += delta.z;
  }

  // Only the prominent animal displaces vapour. Fade between encounters
  // without interpolating a wake across the sky or following a wrap jump.
  trackWake(dt, lead) {
    const body = this.wakeBody, flow = this.wakeFlow;
    if (!lead || lead.weight < 0.05 || lead.size < 0.033) {
      flow.w *= Math.exp(-dt * 3);
      if (flow.w < 0.005) flow.w = 0;
      this._source = null;
      return;
    }
    const p = lead.point;
    const v = this._drift.set(body.x - p.x, body.y - p.y, body.z - p.z);
    if (this._source !== lead.actor || v.lengthSq() > 80 ** 2) {
      flow.w = 0;
      v.setScalar(0);
      this._relativeFlow.setScalar(0);
      this._source = lead.actor;
    }
    body.set(p.x, p.y, p.z, Math.max(4, lead.r * 0.83));
    v.multiplyScalar(1 / Math.max(0.001, dt)).add(this.gust);
    v.x += 6 * this.jet;
    this._relativeFlow.lerp(v.clampLength(0, 52), 1 - Math.exp(-dt * 3.5));
    const speed = this._relativeFlow.length();
    const strength = lead.weight * MathUtils.smoothstep(lead.size, 0.033, 0.16)
      * MathUtils.smoothstep(speed, 0.25, 14);
    v.copy(this._relativeFlow).normalize();
    flow.set(v.x, v.y, v.z, MathUtils.damp(flow.w, strength, 3, dt));
    // Only luminous colonies shed excited condensate. The geometry follows
    // the relative wind while the tint follows the animal's pulse.
    const bio = lead.actor.uniforms;
    if (bio?.uScRhythm) {
      const beat = bio.uScRhythm.value;
      this.wakeLight.set(0.06 + 0.17 * Math.sin(lead.actor.phase ?? 0) ** 2, 0.63, 0.95)
        .multiplyScalar(0.42 + 0.42 * beat + 0.65 * bio.uScSignal.value);
    } else this.wakeLight.setScalar(0);
  }

  update(dt, position, biome, storm, settings) {
    let shear = 0, lift = 0, mist = 0, hail = 0, charge = 0;
    for (let i = 0; i < PROFILES.length; i++) {
      const w = biome.weights[i];
      if (!w) continue;
      const p = PROFILES[i];
      shear += p[0] * w;
      lift += p[1] * w;
      mist += p[2] * w;
      hail += p[3] * w;
      charge += p[4] * w;
    }
    // A moving front drives the same crosswind and updraft felt by the craft,
    // the cloud bands and the two precipitation speed bands. Integrating phase
    // prevents a change of jet speed from teleporting the whole cloud field.
    const speed = settings.windMultiplier;
    const turb = settings.turbulenceMultiplier;
    this.phase += dt * speed * (0.66 + 0.43 * shear + 0.29 * storm);
    const t = this.phase;
    const { x, y, z } = position;
    const band = x * 0.0034 + z * 0.0021 - t * 0.43;
    const roll = y * 0.009 - z * 0.0031 + t * 0.58;
    const cell = Math.sin(band + 0.82 * Math.sin(roll)) + 0.52 * Math.sin(2.4 * band - roll);
    const front = MathUtils.smoothstep(cell, -0.4, 1.22);
    const air = 1 - MathUtils.smoothstep(y, 300, 620);
    const intensity = turb * (0.21 + 0.94 * storm) * (0.32 + 0.68 * front) * air;
    this.flow.set(shear, lift, front, intensity);
    this.gust.set(
      12 * shear * Math.sin(roll) + 9 * cell,
      lift * (9 * Math.cos(band + roll) + 3 * Math.sin(band * 2.8)),
      9 * Math.cos(roll * 1.42) - 4 * Math.sin(band)
    ).multiplyScalar(speed * intensity).clampLength(0, 42);
    this.jet = Math.max(0.35, 1 + this.gust.x / 92);

    const override = MODES[this.mode];
    const localRain = biome.rainDensity + Math.max(0, storm - 0.64) * 0.72;
    // These are properties of the air mass. The front at the camera drives
    // gusts and individual drops, but must never reshape the whole sky.
    this._nextCloudProfile.set(
      MathUtils.smoothstep(0.84 * lift + 0.88 * storm + 0.08 * turb, 0.36, 1.65),
      MathUtils.smoothstep(shear * (0.58 + speed * 0.42) + 0.26 * storm, 0.32, 1.65),
      MathUtils.smoothstep(override ? override[0] : localRain + 0.44 * storm, 0.08, 1.05),
      MathUtils.smoothstep(biome.cirrusStreaks + 0.24 * shear + 0.13 * hail, 0.30, 1.50)
    );
    this.cloudProfile.lerp(this._nextCloudProfile, this.initialized ? 1 - Math.exp(-dt * 0.65) : 1);
    const density = override ? override[0] : localRain * (0.72 + 0.52 * front);
    const k = this.initialized ? 1 - Math.exp(-dt * 2.4) : 1;
    this.initialized = true;
    this.rain.x += ((override ? override[1] : mist) - this.rain.x) * k;
    this.rain.y += ((override ? override[2] : hail) - this.rain.y) * k;
    this.rain.z += ((override ? override[3] : charge) - this.rain.z) * k;
    this.density += (density - this.density) * k;
    this.diamond += ((override ? override[4] : biome.diamondRain) - this.diamond) * k;
    this.fallSpeed = Math.min(1, this.density * 2.6) * (36 - 27 * this.rain.x + 16 * this.rain.y + 8 * this.rain.z);
  }
}
