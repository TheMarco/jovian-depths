import * as THREE from 'three';
import { ParametricGeometry } from 'three/addons/geometries/ParametricGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const tau = Math.PI * 2;
const { sin, cos } = Math;
// A half-cosine supplies extra rings near the two poles of a closed lobe.
const easePole = u => 0.5 - 0.5 * cos(Math.PI * u);

// At a closed pole every longitude maps to the same point. ParametricGeometry
// cannot differentiate there. Share a normal from the adjacent ring so a
// lit dome doesn't acquire a dark wedge at its tip.
function roundedLobe(surface, slices, stacks, polesOnV = false) {
  const geometry = new ParametricGeometry(surface, slices, stacks);
  const { normal, position } = geometry.attributes;
  const step = polesOnV ? slices + 1 : 1;
  const stride = polesOnV ? 1 : slices + 1;
  const count = polesOnV ? slices : stacks;
  const end = polesOnV ? stacks : slices;
  const sum = new THREE.Vector3(), n = new THREE.Vector3();
  for (const pole of [0, end]) {
    // Interior gas cells join at a full ring, not a pole.
    sum.fromBufferAttribute(position, pole * step);
    n.fromBufferAttribute(position, pole * step + Math.floor(count / 2) * stride);
    if (sum.distanceToSquared(n) > 1e-12) continue;
    const ring = pole === 0 ? 1 : end - 1;
    sum.setScalar(0);
    for (let j = 0; j < count; j++) {
      sum.add(n.fromBufferAttribute(normal, ring * step + j * stride));
    }
    sum.normalize();
    for (let j = 0; j <= count; j++) {
      normal.setXYZ(pole * step + j * stride, sum.x, sum.y, sum.z);
    }
  }
  return geometry;
}

// Merge the parts of each organism for a single draw call per instance.
function combine(parts) {
  const geometry = mergeGeometries(parts);
  geometry.computeBoundingSphere();
  geometry.boundingSphere.radius *= 1.16;
  return geometry;
}

// The attached edge stays locked to the host's deformation. Veils flutter
// at the distal edge, cords bow in the middle and sac walls inflate together.
function tissue(geometry, thinness, phase, mobility) {
  const uv = geometry.attributes.uv;
  const data = new THREE.BufferAttribute(new Float32Array(uv.count * 3), 3);
  for (let i = 0; i < uv.count; i++) {
    data.setXYZ(i, mobility(uv.getX(i), uv.getY(i)), thinness, phase);
  }
  return geometry.setAttribute('aTissue', data);
}

export function helixCrown() {
  const parts = [];
  for (let strand = 0; strand < 3; strand++) {
    parts.push(tissue(new ParametricGeometry((u, v, p) => {
      const a = u * tau;
      const b = v * tau;
      const coil = 3 * a + strand * tau / 3 + 0.13 * sin(4 * a);
      const ridge = 0.5 + 0.5 * cos(5 * (b + coil - a) + sin(4 * a));
      const frill = 0.5 + 0.5 * cos(b + a);
      const growth = 0.5 + 0.5 * sin(4 * a + 1.3 * sin(3 * a) + 2.1 * strand);
      const r = 0.072 + 0.021 * growth + 0.006 * ridge + 0.018 * frill;
      const rad = 0.305 + 0.019 * sin(a * 4) + 0.051 * cos(coil) + r * cos(coil + b);
      p.set(rad * cos(a), rad * sin(a), 0.055 * sin(coil) + r * sin(b + coil) + 0.044 * cos(3 * a));
    }, 240, 52), 0.12, strand * tau / 3, (u, v) => 0.17 + 0.15 * cos(tau * (v + u))));
  }
  // Uneven arcs of pleated filter tissue. The longer folds carry tiny
  // gas-filled beads along the margin. Gaps leave the braided muscle visible.
  for (let i = 0; i < 11; i++) {
    const seed = i * 2.39996;
    const start = i * tau / 11 + 0.082 * sin(seed);
    const span = 0.44 + 0.17 * sin(1.7 * seed) + (i % 3) * 0.093;
    const reach = 0.136 + 0.044 * sin(seed * 3.1);
    const mantle = (latitude, v, p) => {
      const u = easePole(latitude);
      const a = start + span * u;
      const lobe = sin(Math.PI * latitude);
      const s = easePole(v * 2) * lobe;
      const pleat = tau * (u * 4 + 0.076 * sin(13 * u + seed)) + 1.4 * s;
      const r = 0.332 + 0.016 * sin(4 * a) + s * (reach + 0.009 * cos(pleat) + 0.009 * sin(15 * u));
      const theta = a + s * (0.068 + 0.045 * cos(seed));
      const z = 0.056 * cos(3 * a) + s * (0.092 * sin(seed + 2 * u) + 0.016 * sin(pleat))
        + 0.029 * sin(s * Math.PI) * cos(seed) + 0.032 * sin(tau * v) * lobe;
      p.set(r * cos(theta), r * sin(theta), z);
    };
    parts.push(tissue(roundedLobe(mantle, 54, 20), 0.92, seed, (u, v) => easePole(v * 2) * sin(Math.PI * u)));
    for (let j = 0; j < 3; j++) {
      const attach = 0.33 + j * 0.17 + 0.045 * sin(seed + j);
      const foot = new THREE.Vector3();
      mantle(attach, 0.5, foot);
      const size = 0.009 + 0.004 * cos(j * 3.7 + seed);
      const rootFlex = sin(Math.PI * attach);
      parts.push(tissue(roundedLobe((u, v, p) => {
        const r = size * sin(Math.PI * u);
        p.set(r * cos(tau * v), r * sin(tau * v), size * 1.29 * cos(Math.PI * u)).add(foot);
      }, 8, 12), 0.78, seed, () => rootFlex));
    }
  }
  for (let i = 0; i < 4; i++) {
    parts.push(tissue(new ParametricGeometry((u, v, p) => {
      const a = tau * u;
      const b = tau * v;
      const theta = a * (i % 2 ? 4 : -3) + i * 2.4;
      const width = 0.0045 + 0.0016 * sin(7 * a - i);
      const d = 0.138 + 0.016 * sin(6 * a + i) + width * cos(b);
      const rad = 0.305 + d * cos(theta) + 0.014 * sin(4 * a);
      p.set(rad * cos(a), rad * sin(a), d * sin(theta) + 0.044 * cos(3 * a) + width * sin(b));
    }, 208, 8), 0.64, i, u => 0.24 * sin(4 * tau * u + i) ** 2));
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
    // Shared boundaries stay on the original cage, but the inner edge rolls
    // back on itself in a smooth oval. No triangular corners at the opening.
    const opening = 0.258 + 0.033 * sin(i * 1.57 + center.y * 3);
    const side = corners[0].clone().addScaledVector(center, -corners[0].dot(center)).normalize();
    const up = new THREE.Vector3().crossVectors(center, side);
    const bends = corners.map((c, j) => corners[(j + 1) % 3].clone()
      .add(corners[(j + 2) % 3]).addScaledVector(c, -2));
    const lip = new THREE.Vector3();
    parts.push(tissue(new ParametricGeometry((u, t, p) => {
      const edge = Math.min(2, Math.floor(3 * u));
      const s = 3 * u - edge;
      const next = (edge + 1) % 3;
      p.lerpVectors(corners[edge], corners[next], s);
      // Quadratic corner fillets widen from zero at the shared boundary.
      const inset = 0.43 * sin(Math.PI * 0.5 * Math.min(1, t * 2));
      const cornerDistance = Math.min(s, 1 - s);
      if (cornerDistance < inset) {
        p.addScaledVector(bends[s < 0.5 ? edge : next], (inset - cornerDistance) ** 2 / (4 * inset));
      }
      p.normalize();
      const a = tau * u;
      const throat = opening + 0.016 * sin(3 * a + i) + 0.009 * cos(5 * a - i);
      const curl = Math.max(0, (t - 0.46) / 0.54) * Math.PI;
      const width = throat + 0.043 * (1 - cos(curl));
      lip.copy(center).addScaledVector(side, width * cos(a)).addScaledVector(up, width * sin(a)).normalize();
      p.lerp(lip, sin(Math.PI * 0.5 * t)).normalize();
      const pleat = 0.5 + 0.5 * cos(7 * a + sin(a * 3 + i) + 3 * t);
      // Start turning inward before the opening reaches its narrowest
      // radius, so its lip stays round even on the widest chamber.
      grow(p, sin(Math.PI * t) ** 2 * (0.017 + pleat * 0.006) - 0.084 * THREE.MathUtils.smoothstep(t, 0.3, 1));
    }, 60, 22), 0.54, i * 1.414, (u, t) => t * t));
  }
  shell.dispose();
  // An offset, pleated gas sac is suspended on curved, tapered fibres.
  const sac = new THREE.Vector3(-0.035, 0.034, 0.018);
  parts.push(tissue(roundedLobe((u, v, p) => {
    const a = tau * u + v * 2.4;
    const r = sin(Math.PI * v) * (0.094 + 0.017 * cos(5 * a - v * 9) + 0.008 * sin(3 * a));
    p.set(r * cos(a), 0.154 * cos(Math.PI * v) + 0.19 * r * sin(a), r * sin(a)).add(sac);
  }, 48, 24, true), 0.27, 0, () => 0));
  for (const a of nodes.values()) {
    const end = a.clone();
    grow(end, 0.008);
    const side = new THREE.Vector3(-a.z, 0, a.x).normalize();
    const up = new THREE.Vector3().crossVectors(a, side);
    const phase = 3 * a.x + 5 * a.y + 7 * a.z;
    parts.push(tissue(new ParametricGeometry((u, v, p) => {
      const r = 0.003 + 0.017 * u ** 5 + 0.027 * (1 - u) ** 4;
      p.lerpVectors(sac, end, u);
      p.addScaledVector(side, r * cos(tau * v) + 0.057 * sin(Math.PI * u));
      p.addScaledVector(up, r * sin(tau * v) + 0.016 * sin(tau * u));
    }, 16, 7), 0.81, phase, u => 0.38 * sin(Math.PI * u)));
    // Rounded reservoirs at the junctions of the mantle and the fibres.
    const length = 0.037 + 0.012 * sin(4 * a.x + 7 * a.y - 5 * a.z);
    parts.push(tissue(roundedLobe((u, v, p) => {
      const angle = v * tau + u * 0.52;
      const r = (0.046 + 0.004 * sin(3 * angle)) * sin(Math.PI * u);
      p.copy(end).addScaledVector(a, length * (0.12 - cos(Math.PI * u)));
      p.addScaledVector(side, cos(angle) * r - easePole(u) * length * 0.31);
      p.addScaledVector(up, sin(angle) * r);
    }, 14, 18), 0.65, phase, u => 0.22 * easePole(u)));
  }
  return combine(parts);
}

export function fluxSpire() {
  const parts = [];
  for (let layer = 0; layer < 3; layer++) {
    parts.push(tissue(roundedLobe((latitude, section, p) => {
      const u = easePole(latitude);
      const t = u * tau;
      const v = easePole(2 * section);
      const flare = sin(Math.PI * latitude);
      const fold = sin(t * 3 + 2.1 * layer + v);
      const r = (0.024 + 0.336 * v) * flare * (0.95 + 0.12 * fold + 0.056 * sin(t * 6 + v * 3));
      const theta = t * 1.24 + layer * tau / 3 + v * (0.81 + 0.16 * fold);
      const y = u - 0.5 + flare * v * 0.027 * sin(t * 4 + layer);
      const h = 0.045 * sin(tau * section) * flare;
      p.set(r * cos(theta) - h * sin(theta), y - 1.35 * h, r * sin(theta) + h * cos(theta));
    }, 138, 36), 0.82, layer * tau / 3, (u, v) => easePole(v * 2) ** 2 * sin(Math.PI * u)));
  }
  parts.push(tissue(roundedLobe((u, v, p) => {
    const r = 0.059 * sin(Math.PI * u) * (1.0 + 0.08 * sin(48 * u));
    p.set(r * cos(v * tau), easePole(u) - 0.5, r * sin(v * tau));
  }, 96, 16), 0.14, 0, () => 0));
  return combine(parts);
}

// Radial and helical locomotion for the smaller members of the ecosystem.
// Preserve the native data channels used for bioluminescence and sonar response.
export function windSpiral(attribute, channels, lobes, radius, length, turns, detail = 32) {
  const parts = [];
  for (let i = 0; i < lobes; i++) {
    // An inflated oval cross section continues around both margins. The
    // longitudinal profile closes with a rounded pole at each end.
    const g = roundedLobe((latitude, section, p) => {
      const u = easePole(latitude), b = section * tau;
      const t = tau * u;
      const a = tau * i / lobes + t * turns + 0.32 * sin(t + i * 1.47);
      const envelope = radius * sin(Math.PI * latitude) * (0.94 + 0.06 * sin(3 * t + i));
      const r = envelope * (0.48 - 0.51 * cos(b));
      const h = envelope * 0.21 * sin(b);
      p.set(cos(a) * r - h * sin(a), sin(a) * r + h * cos(a), (u - 0.5) * length);
    }, Math.max(20, detail), detail < 24 ? 10 : 18);
    const uv = g.attributes.uv;
    const data = new THREE.BufferAttribute(new Float32Array(uv.count * channels), channels);
    for (let j = 0; j < uv.count; j++) {
      const u = easePole(uv.getX(j)), v = easePole(2 * uv.getY(j));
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
    const g = roundedLobe((latitude, v, p) => {
      const u = easePole(latitude);
      const a = v * tau + 0.9 * (i + u);
      const ridge = 0.5 + 0.5 * sin(a * lobes + u * 3.8 + i);
      // A continuous waist joins neighbouring cells. Only the two ends
      // of the whole colony close at a pole.
      const cap = (i === 0 && u < 0.5) || (i === count - 1 && u > 0.5);
      const axial = (i + u) / count;
      const envelope = cap ? sin(Math.PI * latitude) : 0.54 + 0.46 * sin(Math.PI * u) ** 2;
      const r = radius * (0.68 + 0.32 * sin(Math.PI * axial))
        * (0.86 + 0.18 * ridge * sin(Math.PI * u) ** 2) * envelope;
      p.set(r * cos(a), r * sin(a), ((i + u) / count - 0.5) * length);
    }, Math.max(10, detail / 2), Math.max(20, detail));
    const uv = g.attributes.uv;
    const data = new THREE.BufferAttribute(new Float32Array(uv.count * channels), channels);
    for (let j = 0; j < uv.count; j++) {
      const u = easePole(uv.getX(j));
      data.setXY(j, (i + u) / count, (2 * u - 1) ** 2);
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
      const crest = 0.5 + 0.5 * cos(lobes * theta + 3.4 * y);
      const base = Math.hypot(x, z);
      const trail = Math.max(0, -0.72 - y);
      const foldWeight = 1 / (1 + 1.7 * trail * trail);
      const radius = base * (1.0 + (0.35 * crest - 0.16) * THREE.MathUtils.smoothstep(base, 0.1, 0.58) * foldWeight);
      const spread = trail * 0.19;
      const a = theta + 0.52 * (y + trail - Math.atan(trail));
      // A three-fold saddle carries the electric conduits back around the
      // equator. Apply exactly the same fold to the plasma segment endpoints.
      const r = radius + spread;
      const fold = charged ? 0.34 * r * sin(3 * a + y) * foldWeight + 0.36 * trail : 0;
      attr.setXYZ(i, cos(a) * r, y + trail * 0.57 + fold, sin(a) * r);
    }
  }
  if (!g.attributes.aOther) g.computeVertexNormals();
  g.computeBoundingSphere();
  g.boundingSphere.radius *= 1.38;
  return g;
}
