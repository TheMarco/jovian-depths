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
      const spike = pow(0.5 + 0.5 * cos(19 * a + 2 * sin(6 * a)), 6);
      const r = 0.069 + 0.016 * ridge + frill * (0.036 + 0.073 * spike);
      const rad = 0.305 + 0.019 * sin(a * 4) + 0.056 * cos(coil) + r * cos(coil + b);
      const twist = a + frill * (0.05 + spike * 0.13);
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
  const parts = [new THREE.SphereGeometry(0.074, 24, 16)];
  const shell = new THREE.IcosahedronGeometry(0.345);
  const edges = new THREE.EdgesGeometry(shell);
  const v = edges.attributes.position;
  const nodes = new Map();
  const up = new THREE.Vector3(0, 1, 0);
  function strut(from, to, thickness, spike = false) {
    const axis = to.clone().sub(from).normalize();
    const normal = new THREE.Vector3().crossVectors(axis, Math.abs(axis.y) < 0.95 ? up : new THREE.Vector3(1, 0, 0)).normalize();
    const tangent = new THREE.Vector3().crossVectors(axis, normal);
    return new ParametricGeometry((u, v, p) => {
      const theta = tau * v + u * 2.6;
      const flare = spike ? pow(1 - u, 2.4) : 0.26 + pow(2 * u - 1, 4);
      const r = thickness * (0.02 + flare) * (1 + 0.145 * sin(5 * theta + u * 3));
      p.lerpVectors(from, to, u);
      if (!spike) p.setLength(0.345 - 0.02 * sin(u * Math.PI));
      p.addScaledVector(normal, cos(theta) * r).addScaledVector(tangent, sin(theta) * r);
    }, 22, 12);
  }
  for (let i = 0; i < v.count; i += 2) {
    const a = new THREE.Vector3().fromBufferAttribute(v, i);
    const b = new THREE.Vector3().fromBufferAttribute(v, i + 1);
    nodes.set(a.toArray().join(), a);
    nodes.set(b.toArray().join(), b);
    parts.push(strut(a, b, 0.05));
  }
  let index = 0;
  for (const a of nodes.values()) {
    const end = a.clone().multiplyScalar(1.46 + 0.12 * sin(++index * 3.5));
    end.x += 0.045 * sin(index);
    parts.push(strut(a, end, 0.054, true));
    parts.push(strut(a, new THREE.Vector3(), 0.01, true));
  }
  return combine(parts);
}

export function fluxSpire() {
  const parts = [];
  for (let layer = 0; layer < 3; layer++) {
    parts.push(new ParametricGeometry((u, v, p) => {
      const t = u * tau;
      const flare = pow(sin(Math.PI * u), 0.86);
      const r = (0.04 + 0.32 * v) * flare * (1 + 0.135 * sin(t * 7 + v * 3));
      const theta = t * 1.48 + layer * tau / 3 + v * 0.9;
      const y = u - 0.5 + flare * v * (0.045 * sin(t * 5) + 0.01 * sin(t * 28 + v * 2));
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
