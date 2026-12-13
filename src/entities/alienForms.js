import * as THREE from 'three';
import { ParametricGeometry } from 'three/addons/geometries/ParametricGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const tau = Math.PI * 2;
const { sin, cos, pow } = Math;

// Merge the parts of each organism for a single draw call per instance.
function combine(parts) {
  const geometry = mergeGeometries(parts);
  geometry.computeBoundingSphere();
  geometry.boundingSphere.radius *= 1.16;
  return geometry;
}

export function helixCrown() {
  const parts = [];
  for (let strand = 0; strand < 3; strand++) {
    parts.push(new ParametricGeometry((u, v, p) => {
      const a = u * tau;
      const b = v * tau;
      const coil = 3 * a + strand * tau / 3 + 0.34 * sin(5 * a);
      const ridge = 0.5 + 0.5 * cos(b * 7 + 3 * a + sin(9 * a));
      const frill = pow(0.5 + 0.5 * cos(b - 2 * a), 12);
      const growth = 0.5 + 0.5 * sin(4 * a + 1.3 * sin(3 * a) + 2.1 * strand);
      const spike = pow(0.5 + 0.5 * cos(17 * a + 2 * sin(6 * a) + strand), 5);
      const r = 0.059 + 0.018 * growth + 0.016 * ridge + frill * (0.028 + (0.03 + 0.115 * growth) * spike);
      const rad = 0.305 + 0.019 * sin(a * 4) + 0.056 * cos(coil) + r * cos(coil + b);
      const twist = a + frill * (0.05 + spike * (0.08 + 0.16 * growth));
      p.set(rad * cos(twist), rad * sin(twist), 0.055 * sin(coil) + r * sin(b + coil) + 0.056 * cos(3 * a));
    }, 288, 48));
  }
  // Fine conducting loops bridge the gaps between the three swollen strands.
  for (let i = 0; i < 9; i++) {
    parts.push(new ParametricGeometry((u, v, p) => {
      const a = tau * u;
      const b = tau * v;
      const theta = a * (i % 2 ? 4 : -3) + i * 2.4;
      const d = 0.142 + 0.021 * sin(6 * a + i) + 0.0025 * cos(b);
      const rad = 0.305 + d * cos(theta) + 0.014 * sin(4 * a);
      p.set(rad * cos(a), rad * sin(a), d * sin(theta) + 0.056 * cos(3 * a) + 0.0025 * sin(b));
    }, 144, 5));
  }
  return combine(parts).rotateZ(-0.22);
}

export function ionLattice() {
  const parts = [];
  // Each face grows inwards from shared boundaries, rolling back around an
  // opening. Apply the same growth field on both sides of every junction.
  const shell = new THREE.IcosahedronGeometry(1);
  const v = shell.attributes.position;
  const nodes = new Map();
  const grow = (p, height) => {
    const { x, y, z } = p;
    const r = 0.326 + 0.046 * sin(3 * x + 2 * y) * cos(4 * z - y)
      + 0.021 * sin(6 * y + 3 * z + x) + height;
    p.set(r * (x + 0.21 * y * y), r * 1.21 * y, r * (z * 0.85 + 0.22 * x * y));
  };
  for (let i = 0; i < v.count; i += 3) {
    const corners = [0, 1, 2].map(j => new THREE.Vector3().fromBufferAttribute(v, i + j));
    for (const a of corners) nodes.set(a.toArray().join(), a);
    const center = corners[0].clone().add(corners[1]).add(corners[2]).normalize();
    const opening = 0.31 + 0.078 * sin(i * 1.57 + center.y * 3);
    parts.push(new ParametricGeometry((u, t, p) => {
      const edge = Math.min(2, Math.floor(3 * u));
      p.lerpVectors(corners[edge], corners[(edge + 1) % 3], 3 * u - edge).normalize();
      const a = tau * u;
      const throat = opening + 0.043 * sin(3 * a + i) + 0.023 * cos(5 * a - i);
      const fold = sin(t * Math.PI);
      const pleat = 0.5 + 0.5 * cos(14 * a + 2 * sin(a * 3 + i) + 3 * t);
      const width = (throat - 0.035 * fold) / p.distanceTo(center);
      p.lerp(center, t * (1 - width)).normalize();
      grow(p, fold * fold * (0.022 + pleat * 0.014) - 0.071 * t ** 4);
    }, 48, 10));
  }
  shell.dispose();
  // An offset, pleated gas sac is suspended on curved, tapered fibres.
  const sac = new THREE.Vector3(-0.035, 0.034, 0.018);
  parts.push(new ParametricGeometry((u, v, p) => {
    const a = tau * u + v * 2.4;
    const r = sin(Math.PI * v) * (0.094 + 0.017 * cos(5 * a - v * 9) + 0.008 * sin(3 * a));
    p.set(r * cos(a), 0.154 * cos(Math.PI * v) + 0.19 * r * sin(a), r * sin(a)).add(sac);
  }, 48, 24));
  for (const a of nodes.values()) {
    const end = a.clone();
    grow(end, 0.008);
    const side = new THREE.Vector3(-a.z, 0, a.x).normalize();
    const up = new THREE.Vector3().crossVectors(a, side);
    parts.push(new ParametricGeometry((u, v, p) => {
      const r = 0.003 + 0.017 * u ** 5 + 0.027 * (1 - u) ** 4;
      p.lerpVectors(sac, end, u);
      p.addScaledVector(side, r * cos(tau * v) + 0.057 * sin(Math.PI * u));
      p.addScaledVector(up, r * sin(tau * v) + 0.016 * sin(tau * u));
    }, 16, 7));
    // Continue each fibre through the mantle as a swept, fluted crest.
    const length = 0.102 + 0.058 * sin(4 * a.x + 7 * a.y - 5 * a.z);
    parts.push(new ParametricGeometry((u, v, p) => {
      const angle = v * tau + u * 1.4;
      const r = (0.042 + 0.009 * sin(3 * angle)) * pow(1 - u, 2.2);
      p.copy(end).addScaledVector(a, u * length - 0.008);
      p.addScaledVector(side, cos(angle) * r - u * u * length * 0.6);
      p.addScaledVector(up, sin(angle) * r);
    }, 10, 9));
  }
  return combine(parts);
}

export function fluxSpire() {
  const parts = [];
  for (let layer = 0; layer < 3; layer++) {
    parts.push(new ParametricGeometry((u, v, p) => {
      const t = u * tau;
      const flare = pow(sin(Math.PI * u), 0.86);
      const fold = sin(t * 3 + 2.1 * layer + v);
      const r = (0.04 + 0.32 * v) * flare * (0.95 + 0.15 * fold + 0.095 * sin(t * 7 + v * 3));
      const theta = t * 1.48 + layer * tau / 3 + v * (0.9 + 0.19 * fold);
      const y = u - 0.5 + flare * v * (0.052 * sin(t * 5 + layer) + 0.01 * sin(t * 28 + v * 2));
      p.set(r * cos(theta), y, r * sin(theta));
    }, 178, 32));
  }
  parts.push(new ParametricGeometry((u, v, p) => {
    const r = 0.052 * pow(sin(Math.PI * u), 0.52) * (1.0 + 0.12 * sin(74 * u));
    p.set(r * cos(v * tau), u - 0.5, r * sin(v * tau));
  }, 96, 16));
  return combine(parts).rotateZ(-0.38);
}

// Radial and helical locomotion for the smaller members of the ecosystem.
// Preserve the native data channels used for bioluminescence and sonar response.
export function windSpiral(attribute, channels, lobes, radius, length, turns, detail = 32) {
  const parts = [];
  for (let i = 0; i < lobes; i++) {
    const g = new ParametricGeometry((u, v, p) => {
      const t = tau * u;
      const a = tau * i / lobes + t * turns + 0.46 * sin(t + v * 2.3);
      const r = radius * (0.10 + 0.9 * v) * pow(sin(u * Math.PI), 0.74) * (0.86 + 0.14 * sin(4 * t));
      p.set(cos(a) * r, sin(a) * r, (u - 0.5) * length);
    }, detail, 6);
    const uv = g.attributes.uv;
    const data = new THREE.BufferAttribute(new Float32Array(uv.count * channels), channels);
    for (let j = 0; j < uv.count; j++) {
      const u = uv.getX(j), v = uv.getY(j);
      data.setXY(j, u, v);
      if (channels > 2) data.setZ(j, (1 - v) * sin(u * Math.PI));
      if (channels > 3) data.setW(j, i % 3);
    }
    g.setAttribute(attribute, data);
    parts.push(g);
  }
  return combine(parts);
}

// Nested, pinched gas cells with an odd number of pressure ridges. These can
// contract along the flight axis without a head, appendages or paired wings.
export function gasCells(attribute, channels, count, lobes, radius, length, detail = 24) {
  const parts = [];
  for (let i = 0; i < count; i++) {
    const g = new ParametricGeometry((u, v, p) => {
      const a = v * tau + u * 1.4 + i * 0.9;
      const ridge = 0.5 + 0.5 * sin(a * lobes + u * 3.8 + i);
      const r = radius * (0.65 + 0.35 * sin(Math.PI * (i + 0.5) / count))
        * (0.65 + 0.55 * pow(ridge, 3)) * pow(sin(Math.PI * u), 0.53);
      p.set(r * cos(a), r * sin(a), ((i + u) / count - 0.5) * length);
    }, detail / 2, detail);
    const uv = g.attributes.uv;
    const data = new THREE.BufferAttribute(new Float32Array(uv.count * channels), channels);
    for (let j = 0; j < uv.count; j++) {
      const u = uv.getX(j);
      data.setXY(j, (i + u) / count, Math.abs(2 * u - 1));
      if (channels > 2) data.setZ(j, sin(Math.PI * u));
      if (channels > 3) data.setW(j, i % 2);
    }
    g.setAttribute(attribute, data);
    parts.push(g);
  }
  return combine(parts);
}

// Deform both endpoints of the electrical arcs with their host. Keeping the
// deformation continuous down the length also keeps the filaments attached.
export function twistChambers(g, lobes, charged = false) {
  for (const attr of [g.attributes.position, g.attributes.aOther]) {
    if (!attr) continue;
    for (let i = 0; i < attr.count; i++) {
      const x = attr.getX(i), y = attr.getY(i), z = attr.getZ(i);
      const theta = Math.atan2(z, x);
      const crest = pow(0.5 + 0.5 * cos(lobes * theta + 4.7 * y), 2);
      const radius = Math.hypot(x, z) * (0.74 + 0.62 * crest);
      const trail = Math.max(0, -0.72 - y);
      const spread = trail * 0.29;
      const a = theta + 0.52 * y;
      // A three-fold saddle carries the electric conduits back around the
      // equator. Apply exactly the same fold to the plasma segment endpoints.
      const r = radius + spread;
      const fold = charged ? 0.46 * r * sin(3 * a + y) + 0.36 * trail : 0;
      attr.setXYZ(i, cos(a) * r, y + trail * 0.57 + fold, sin(a) * r);
    }
  }
  if (!g.attributes.aOther) g.computeVertexNormals();
  g.computeBoundingSphere();
  g.boundingSphere.radius *= 1.38;
  return g;
}
