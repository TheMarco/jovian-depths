/**
 * How far a living thing can be seen.
 *
 * From AIR_START metres on, a body thins out into the air: the cloud march
 * lets what lies behind it shine through (see volumetricClouds.js). At AIR_END
 * nothing is left of it. Every population wraps around the camera beyond that,
 * so an animal never jumps, shrinks or blinks where it could be seen.
 */
export const AIR_START = 420;
export const AIR_END = 700;

/** 1 close by, 0 at AIR_END. Glows and veils without depth use this directly. */
export function airFade(distance) {
  const t = Math.min(1, Math.max(0, (distance - AIR_START) / (AIR_END - AIR_START)));
  return 1 - t * t * (3 - 2 * t);
}
