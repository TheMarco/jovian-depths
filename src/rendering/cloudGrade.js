/**
 * Tone curves that give the live clouds the colours of each painting.
 *
 * A curve is a list of colour gains, in stops, at six brightness levels of the
 * finished cloud (GRADE_LEVELS, log2 of its luminance). They were fitted so the
 * shadows, midtones and sunlit edges of the live clouds land near those of the
 * painted ones. Same order as BIOMES.
 */
export const GRADE_LEVELS = [-6.5, -5, -3.5, -2, -0.5, 1];

export const CLOUD_GRADES = [
  [[-1.87, -1.02, -0.87], [-1.87, -1.02, -0.87], [-1.08, -0.6, -0.27], [0.82, -0.58, -1.63], [0.41, -0.78, -2.2], [0.41, -0.78, -2.2]], // Ammonia Citadels
  [[-0.56, -0.62, -0.91], [1.24, 0.91, 0.7], [1.18, 0.37, -0.92], [1.55, 0.95, -0.56], [1.63, 1.27, 0.55], [1.63, 1.27, 0.55]], // Great Red Cyclone
  [[0.2, 0.27, 0.75], [0.2, 0.27, 0.75], [0.27, 0.28, 0.69], [0.92, 0.2, 0.24], [0.6, -0.18, -0.42], [0.59, -0.19, -0.43]], // Rose-Gold Alpenglow
  [[-0.05, 0.27, 0.26], [-0.05, 0.27, 0.26], [-0.05, 0.27, 0.26], [0.08, 0.34, 0.15], [0.41, 0.31, 0.02], [0.36, 0.14, -0.19]], // Turquoise Ice Stratosphere
  [[-0.45, -0.4, -0.37], [1.3, 1.5, 1.35], [1.31, 1.25, 1.35], [1.4, 0.72, 0.83], [1.4, 0.72, 0.83], [1.4, 0.72, 0.83]], // Sulfur Aurora Belt
  [[0.26, 0.14, -1.05], [0.26, 0.14, -1.05], [0.93, 0.42, -1.13], [0.86, 0.52, -0.85], [0.38, 0.07, -0.72], [0.38, 0.07, -0.72]], // Amber Abyssal Soup
  [[-0.21, -0.07, 0.03], [0.87, 1.01, 1.11], [0.96, 1.1, 1.2], [0.72, 0.86, 0.96], [0.72, 0.86, 0.96], [0.72, 0.86, 0.96]], // Obsidian Supercell
  [[0.96, 0.72, 0.46], [0.96, 0.72, 0.46], [0.97, 0.92, 0.52], [0.22, 0.69, 0.51], [0.22, 0.69, 0.51], [0.22, 0.69, 0.51]], // Emerald Phosphine Depths
  [[-0.05, 0.49, 0.54], [1.62, 1.26, 1.1], [1.47, 0.25, -0.54], [0.55, -0.38, -0.48], [0.04, -0.69, -0.34], [0.04, -0.69, -0.34]], // Crimson Plasma Squall
  [[1.43, 1.12, 0.9], [1.43, 1.12, 0.9], [1.23, 0.83, 0.42], [1.36, 1.1, 0.76], [0.96, 0.72, 0.45], [0.96, 0.72, 0.45]], // Crystal Diamond Rain
  [[-0.89, -0.5, 0.35], [-0.89, -0.5, 0.35], [-0.89, -0.5, 0.35], [0.34, 0.3, -0.11], [0.62, 0.48, -1.06], [0.6, 0.46, -1.18]], // Cosmos Twilight Canyon
];

// How strongly far banks sink into the painting's haze. The two night skies are
// so dark that a trace of grey in it would read as brown.
export const CLOUD_HAZE = [1, 1, 1, 1, 0.22, 1, 0.45, 1, 1, 1, 1];

/** The haze strength for a mix of biomes. */
export function blendHaze(weights, haze = CLOUD_HAZE) {
  let sum = 0, total = 0;
  haze.forEach((h, i) => { const w = weights?.[i] ?? 0; sum += h * w; total += w; });
  return total > 0 ? sum / total : 0;
}

/** Mix the curves of all biomes in play into `out`, an array of vectors. */
export function blendGrades(weights, out, grades = CLOUD_GRADES) {
  let sum = 0;
  for (const v of out) v.set(0, 0, 0);
  for (let i = 0; i < grades.length; i++) {
    const w = weights?.[i] ?? 0;
    if (w <= 0) continue;
    sum += w;
    grades[i].forEach(([r, g, b], k) => { out[k].x += r * w; out[k].y += g * w; out[k].z += b * w; });
  }
  if (sum > 0) for (const v of out) v.multiplyScalar(1 / sum);
  return out;
}

export const CLOUD_GRADE_GLSL = /* glsl */ `
uniform vec3 uCloudGrade[${GRADE_LEVELS.length}];

vec3 gradeCloud(vec3 c, float amount) {
  float level = log2(max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 1e-5));
  float x = clamp((level - (${GRADE_LEVELS[0].toFixed(1)})) / 1.5, 0.0, ${(GRADE_LEVELS.length - 1.001).toFixed(3)});
  int k = int(x);
  vec3 stops = mix(uCloudGrade[k], uCloudGrade[k + 1], fract(x));
  // Lightning is brighter than any painted cloud and keeps its own colour.
  return c * exp2(stops * amount * (1.0 - smoothstep(1.6, 4.0, level)));
}
`;
