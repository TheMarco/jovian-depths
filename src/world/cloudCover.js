import { MathUtils } from 'three';

/**
 * How much of the sky the live clouds take up.
 *
 * Open air keeps a sea of cloud below the flight level, with a few solid
 * towers standing through it. Thick fronts keep the full original layers, from
 * the abyss to the anvils, and drift over the map in patches about a
 * kilometre wide. `cover` is the share of the map under a front, `height`
 * lowers the cloud tops. Both at 1 give the original, continuous cover.
 *
 * The shader and the density probe must agree, so both versions live here.
 */
const FRONT_FREQUENCY = 0.0022;
const FRONT_DRIFT = 5; // metres per second

export const DEFAULT_CLOUD_COVER = 0.3;
export const DEFAULT_CLOUD_HEIGHT = 0.3;

/** Uniform values: front threshold, top of the sea, top of a front, drift in metres. */
export function cloudCoverUniform(cover, height, phase, out) {
  const c = MathUtils.clamp(cover, 0, 1), h = MathUtils.clamp(height, 0, 1);
  // Inverse of the pattern's own distribution: `cover` is a true share of the area.
  const u = 2 * c - 1;
  const threshold = c >= 0.995 ? -9 : c <= 0.005 ? 9 : -(0.775 * u + 0.565 * u ** 7);
  const full = 900 * MathUtils.smoothstep(h, 0.86, 1);
  return out.set(threshold, -250 + 580 * h + full, 150 + 760 * h + full, phase * FRONT_DRIFT);
}

/** Stormy biomes stay closed in for longer. The ends of the range do not move. */
export function biomeCover(cover, biome, storm) {
  return Math.max(0, cover) ** (1 / (0.72 + 0.62 * storm + 0.2 * (biome?.hazeAmount ?? 0)));
}

export function frontAt(x, z, params) {
  const a = (x - params.w) * FRONT_FREQUENCY, b = (z - params.w * 0.4) * FRONT_FREQUENCY;
  const f = Math.sin(a + 1.3 * Math.sin(b * 0.71 + 0.4)) * Math.cos(b * 1.07 - 0.8 * Math.sin(a * 0.63))
    + 0.34 * Math.sin(a * 2.3 - b * 1.7 + 2.1);
  return MathUtils.smoothstep(f, params.x - 0.10, params.x + 0.20);
}

/**
 * Factor on the cloud mask at this point. `w` is the weather sample there.
 * Above 1 inside a tower, which fills the gaps between its billows.
 */
export function coverKeep(x, y, z, w, params) {
  const level = y + (w.a - 0.5) * 110 + (w.g - 0.5) * 60;
  // Walls lean downwind and wander with height. A cut that followed the flat
  // weather map would leave them standing like planks.
  const wander = Math.sin(y * 0.019 + x * 0.0061) + 0.6 * Math.sin(y * 0.043 - z * 0.0087 + 1.3);
  const front = frontAt(x + y * 0.55 + wander * 24, z - y * 0.2, params);
  const sea = 1 - MathUtils.smoothstep(level, params.y - 80, params.y + 80);
  const rise = MathUtils.clamp((level - params.y) / 460, 0, 1);
  const waist = 0.60 + 0.115 * rise + wander * 0.022;
  const tower = MathUtils.smoothstep(w.r, waist, waist + 0.20)
    * (1 - MathUtils.smoothstep(level, params.y + 290, params.y + 480));
  const thick = 1 - MathUtils.smoothstep(level, params.z - 160, params.z + 130);
  return MathUtils.lerp(Math.max(sea, tower * 1.32), thick, front);
}

export const CLOUD_COVER_GLSL = /* glsl */ `
uniform vec4 uCloudCover; // front threshold, top of the sea, top of a front, drift

// Drifting fronts of continuous cloud. Zero in open air.
float cloudFront(vec2 xz) {
  vec2 q = (xz - uCloudCover.w * vec2(1.0, 0.4)) * ${FRONT_FREQUENCY};
  float f = sin(q.x + 1.3 * sin(q.y * 0.71 + 0.4)) * cos(q.y * 1.07 - 0.8 * sin(q.x * 0.63))
          + 0.34 * sin(q.x * 2.3 - q.y * 1.7 + 2.1);
  return smoothstep(uCloudCover.x - 0.10, uCloudCover.x + 0.20, f);
}

// Factor on the cloud mask. Above 1 inside a tower, which fills the gaps
// between its billows.
float coverKeep(vec3 wp, vec4 weather) {
  float level = wp.y + (weather.a - 0.5) * 110.0 + (weather.g - 0.5) * 60.0;
  // Walls lean downwind and wander with height. A cut that followed the flat
  // weather map would leave them standing like planks.
  float wander = sin(wp.y * 0.019 + wp.x * 0.0061) + 0.6 * sin(wp.y * 0.043 - wp.z * 0.0087 + 1.3);
  float front = cloudFront(wp.xz + vec2(wp.y * 0.55 + wander * 24.0, -wp.y * 0.2));
  float sea = 1.0 - smoothstep(uCloudCover.y - 80.0, uCloudCover.y + 80.0, level);
  float rise = clamp((level - uCloudCover.y) / 460.0, 0.0, 1.0);
  float waist = 0.60 + 0.115 * rise + wander * 0.022;
  float tower = smoothstep(waist, waist + 0.20, weather.r)
              * (1.0 - smoothstep(uCloudCover.y + 290.0, uCloudCover.y + 480.0, level));
  float thick = 1.0 - smoothstep(uCloudCover.z - 160.0, uCloudCover.z + 130.0, level);
  return mix(max(sea, tower * 1.32), thick, front);
}
`;
