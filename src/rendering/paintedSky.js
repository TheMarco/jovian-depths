import * as THREE from 'three';

/**
 * A 360° painting behind the live clouds, one for each biome (same order as
 * BIOMES). Every picture is equirectangular with its horizon at mid-height.
 * `sunU` is where the sun sits across it, so it can be turned to face the
 * biome's own light. `aurora` sets how strongly painted curtains shimmer.
 * `space` marks a view from the edge of space, which stays higher up.
 */
export const PAINTED_SKIES = [
  { file: 'ammonia-citadels', sunU: 0.5006 },
  { file: 'great-red-cyclone', sunU: 0.5193 },
  { file: 'rose-gold-alpenglow', sunU: 0.5 },
  { file: 'turquoise-ice', sunU: 0.5039 },
  { file: 'sulfur-aurora', sunU: 0.5006, aurora: 0.8 },
  { file: 'amber-abyssal', sunU: 0.5055 },
  { file: 'obsidian-supercell', sunU: 0.503 },
  { file: 'emerald-phosphine', sunU: 0.5374 },
  { file: 'crimson-plasma', sunU: 0.5099 },
  { file: 'crystal-diamond', sunU: 0.5098 },
  { file: 'cosmos-twilight', sunU: 0.502, space: true },
];

const KEEP = 3; // A 4096 x 2048 picture takes 32 MB of video memory.
const FADE_SECONDS = 1.4;

/**
 * Choose the two pictures to show and how to mix them. Both are measured
 * against the third-heaviest biome, so one can replace another without a jump.
 * `cover` is the share of the sky whose picture has arrived.
 */
export function pickSkies(weights, ready, out = {}) {
  let a = -1, b = -1, wa = 0, wb = 0, wc = 0;
  for (let i = 0; i < weights.length; i++) {
    const w = weights[i];
    if (w > wa) { wc = wb; b = a; wb = wa; a = i; wa = w; }
    else if (w > wb) { wc = wb; b = i; wb = w; }
    else if (w > wc) wc = w;
  }
  const shareA = wa - wc, shareB = wb - wc, sum = shareA + shareB;
  const mix = sum > 1e-6 ? shareB / sum : 0;
  const readyA = a < 0 ? 0 : ready[a], readyB = b < 0 ? 0 : ready[b];
  out.a = a;
  out.b = mix > 0.001 ? b : -1;
  out.cover = readyA * (1 - mix) + readyB * mix;
  // Until both have arrived, show only what is there.
  out.mix = out.cover > 0 ? readyB * mix / out.cover : 0;
  return out;
}

export class PaintedSky {
  constructor(renderer, skies = PAINTED_SKIES) {
    this.renderer = renderer;
    this.skies = skies;
    this.enabled = typeof createImageBitmap === 'function' && typeof location !== 'undefined'
      && !/[?&]sky=live\b/.test(location.search);
    this.ready = new Float32Array(skies.length);
    this.slots = skies.map(() => null); // { texture, seen, failed }
    this.blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this.blank.needsUpdate = true;
    this.pick = { a: -1, b: -1, mix: 0, cover: 0 };
    this._clock = 0;
  }

  /** True once every picture that the current biomes need is on screen. */
  get settled() {
    return !this.enabled || this.pick.cover > 0.999
      || [this.pick.a, this.pick.b].every(i => i < 0 || this.slots[i]?.failed || this.ready[i] === 1);
  }

  _load(i) {
    const slot = this.slots[i] = { texture: null, seen: this._clock, failed: false };
    // Decodes off the main thread, so a biome change does not drop frames.
    new THREE.ImageBitmapLoader()
      .setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
      .load(`/assets/sky/${this.skies[i].file}.webp`, bitmap => {
        if (this.slots[i] !== slot) { bitmap.close(); return; }
        const texture = new THREE.Texture(bitmap);
        texture.flipY = false;
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.wrapS = THREE.RepeatWrapping;
        texture.minFilter = THREE.LinearFilter;
        texture.generateMipmaps = false;
        texture.needsUpdate = true;
        this.renderer.initTexture?.(texture);
        slot.texture = texture;
      }, undefined, () => { slot.failed = true; });
  }

  _release(i) {
    const texture = this.slots[i]?.texture;
    texture?.image?.close?.();
    texture?.dispose();
    this.slots[i] = null;
    this.ready[i] = 0;
  }

  update(weights, dt, instant = false) {
    if (!this.enabled || !weights) return this.pick;
    this._clock += 1;
    for (let i = 0; i < this.slots.length; i++) {
      const wanted = weights[i] > 0.02;
      if (wanted && !this.slots[i]) this._load(i);
      const slot = this.slots[i];
      if (!slot) continue;
      if (wanted) slot.seen = this._clock;
      else if (slot.failed) this.slots[i] = null; // Try again on the next visit.
      if (slot.texture) this.ready[i] = instant ? 1 : Math.min(1, this.ready[i] + dt / FADE_SECONDS);
    }
    // Drop the pictures that have been out of sight the longest.
    let held = this.slots.filter(s => s?.texture).length;
    while (held > KEEP) {
      let oldest = -1;
      this.slots.forEach((s, i) => {
        if (s?.texture && s.seen < this._clock && (oldest < 0 || s.seen < this.slots[oldest].seen)) oldest = i;
      });
      if (oldest < 0) break;
      this._release(oldest);
      held--;
    }
    return pickSkies(weights, this.ready, this.pick);
  }

  textureOf(i) {
    return this.slots[i]?.texture ?? this.blank;
  }
}
