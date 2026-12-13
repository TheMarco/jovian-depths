import * as THREE from 'three';

// A local grid per discharge, packed into the four channels of one texture.
// Bake once when the path changes. Restrikes reuse it at their own intensity.
const SIZE = 48;
const PITCH = 26;
export const BOLT_VOLUME_SPAN = SIZE * PITCH;

export function createBoltLightVolume() {
  const tex = new THREE.Data3DTexture(new Uint8Array(SIZE ** 3 * 4), SIZE, SIZE, SIZE);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// The ribbon has two vertices at each end. Its segments are much shorter
// than a voxel, so splatting their midpoints traces even the smallest forks.
export function bakeBoltLight(volume, channel, center, buffers, segmentCount) {
  const data = volume.image.data;
  const { posArr, ribbonArr } = buffers;
  for (let i = channel; i < data.length; i += 4) data[i] = 0;

  const origin = (SIZE - 1) * 0.5;
  for (let i = 0; i < segmentCount; i++) {
    const p = i * 12;
    const cx = origin + (0.5 * (posArr[p] + posArr[p + 6]) - center.x) / PITCH;
    const cy = origin + (0.5 * (posArr[p + 1] + posArr[p + 7]) - center.y) / PITCH;
    const cz = origin + (0.5 * (posArr[p + 2] + posArr[p + 8]) - center.z) / PITCH;
    const tier = ribbonArr[i * 16 + 3];
    const power = tier === 0 ? 255 : 100 - tier * 72;
    const radius = (tier === 0 ? 146 : 94 - tier * 32) / PITCH;
    const r2 = radius * radius;
    // Leave a dark border for clamp-to-edge sampling. Use the strongest
    // contribution so joints don't brighten with the tessellation level.
    for (let z = Math.max(1, Math.ceil(cz - radius)); z <= Math.min(SIZE - 2, cz + radius); z++) {
      const dz2 = (z - cz) ** 2;
      for (let y = Math.max(1, Math.ceil(cy - radius)); y <= Math.min(SIZE - 2, cy + radius); y++) {
        const yz2 = dz2 + (y - cy) ** 2;
        if (yz2 >= r2) continue;
        const row = (z * SIZE + y) * SIZE;
        for (let x = Math.max(1, Math.ceil(cx - radius)); x <= Math.min(SIZE - 2, cx + radius); x++) {
          const d2 = (yz2 + (x - cx) ** 2) / r2;
          if (d2 >= 1) continue;
          const index = (row + x) * 4 + channel;
          const light = power * (1 - d2) ** 2 / (1 + 4 * d2);
          if (light > data[index]) data[index] = light;
        }
      }
    }
  }
  volume.needsUpdate = true;
}
