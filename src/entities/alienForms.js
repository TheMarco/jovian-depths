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

// Surface coordinates and tissue type for the fragment shader. Lace is measured
// in cells, so its holes keep one size however far the sheet is stretched.
export const TISSUE = { body: 0, lace: 1, horn: 2, plasma: 3 };
function surface(geometry, kind, seed, along = 1, across = 1) {
  const { uv, normal } = geometry.attributes;
  const data = new Float32Array(uv.count * 4);
  for (let i = 0; i < uv.count; i++) {
    data.set([uv.getX(i) * along, uv.getY(i) * across, kind, seed], i * 4);
  }
  // A sheet or horn that tapers to nothing has no tangent plane at its tip.
  const n = new THREE.Vector3(0, 0, 1), next = new THREE.Vector3();
  for (let i = 0; i < normal.count; i++) {
    next.fromBufferAttribute(normal, i);
    if (next.lengthSq() > 0.5) n.copy(next).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return geometry.setAttribute('aSurf', new THREE.BufferAttribute(data, 4));
}

const hash = n => {
  const x = sin(n * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};

// A round section swept along a path, for horns, cords and filaments.
function sweep(path, radius, segments, sides) {
  const p0 = new THREE.Vector3(), p1 = new THREE.Vector3();
  const side = new THREE.Vector3(), up = new THREE.Vector3();
  return new ParametricGeometry((u, v, p) => {
    path(Math.max(0, u - 0.004), p0);
    path(Math.min(1, u + 0.004), p1);
    p1.sub(p0).normalize();
    side.set(-p1.y, p1.x, 0.31).cross(p1).normalize();
    up.crossVectors(p1, side);
    const r = radius(u), b = v * tau;
    path(u, p);
    p.addScaledVector(side, r * cos(b)).addScaledVector(up, r * sin(b));
  }, segments, sides);
}

// A twisted wreath of overlapping blades. The free edge of each blade tears
// into swept, lace-thin flames wherever the twist carries it to the outside.
export function helixCrown() {
  const parts = [];
  const blades = 7, major = 0.292;
  const frame = (a, k) => {
    const phi = 2 * a + k * tau / blades + 0.17 * sin(3 * a + k);
    const d = 0.062 + 0.012 * sin(3 * a + 1.3 * k);
    const c = cos(phi), s = sin(phi);
    // The long axis leans out of the tube, so each blade shingles the next.
    const lean = 0.62 + 0.13 * sin(2 * a + 2.1 * k);
    const lx = -s * cos(lean) + c * sin(lean), lz = c * cos(lean) + s * sin(lean);
    return { c, s, d, lx, lz, width: 0.073 + 0.013 * sin(4 * a + 2.4 * k), warp: 0.034 * cos(3 * a) };
  };
  const place = (a, radial, z, p) => p.set((major + radial) * cos(a), (major + radial) * sin(a), z);
  for (let k = 0; k < blades; k++) {
    parts.push(surface(tissue(new ParametricGeometry((u, v, p) => {
      const a = u * tau, b = v * tau;
      const f = frame(a, k);
      const along = f.width * cos(b);
      const thick = (0.020 + 0.0035 * cos(9 * b + 5 * a)) * sin(b) * (1.15 - 0.55 * cos(b));
      place(a, f.c * f.d + f.lx * along + f.lz * thick, f.s * f.d + f.lz * along - f.lx * thick + f.warp, p);
    }, 210, 26), 0.2, k * tau / blades, (u, v) => 0.10 + 0.13 * (0.5 + 0.5 * cos(tau * v))),
    TISSUE.body, k, 1, 1));

    const teeth = 23 + (k % 3) * 4;
    const flame = (u, v, p) => {
      const a = u * tau;
      const f = frame(a, k);
      const n = u * teeth + 0.37 * k;
      const cell = Math.floor(n) % teeth, t = n - Math.floor(n);
      const outside = THREE.MathUtils.smoothstep(f.c * f.d + f.lx * f.width, 0.018, 0.092);
      const long = hash(cell * 3.7 + k * 19.3);
      const rise = Math.pow(t, 1.35) * (1 - THREE.MathUtils.smoothstep(t, 0.80, 1));
      const h = 0.005 + outside * (0.012 + rise * (0.048 + 0.175 * long ** 3));
      // The tips lean downstream and curl a little out of the plane.
      const lean = v * v * h * (0.95 + 0.7 * long);
      const edge = f.width * 0.97 + h * v;
      place(a + lean, f.c * f.d + f.lx * edge + 0.36 * h * v * v, f.s * f.d + f.lz * edge * (1 - 0.35 * v * outside)
        + f.warp + 0.24 * h * v * v * sin(cell * 2.4 + k), p);
    };
    parts.push(surface(tissue(new ParametricGeometry(flame, 460, 7), 0.94, k * tau / blades,
      (u, v) => 0.23 + 0.62 * v * v), TISSUE.lace, k, 72, 5));
  }
  // Loose strings of light stream off the trailing side.
  for (let i = 0; i < 18; i++) {
    const group = i % 3, r = hash(i * 7.7);
    const start = -0.10 + group * 0.34 + 0.13 * r;
    const reach = 0.15 + 0.17 * hash(i * 3.1), spread = (hash(i * 5.9) - 0.5) * 0.36;
    parts.push(surface(tissue(sweep((u, p) => {
      const a = start + spread * u * u + 0.018 * sin(9 * u + i);
      place(a, 0.045 + reach * u, 0.05 * sin(i * 2.2) + 0.09 * u * u * (hash(i * 2.3) - 0.5), p);
    }, u => 0.0021 * (1 - u) + 0.0005, 26, 4), 1, i, u => 0.1 + 0.8 * u * u), TISSUE.plasma, i, 1, 1));
  }
  return combine(parts).rotateZ(-0.22);
}

// An open cage: twelve round windows in a web of fused struts, long curved
// spines at the twenty joints and a sun of trapped plasma at the centre.
export function ionLattice() {
  const parts = [];
  const shell = new THREE.IcosahedronGeometry(1);
  const v = shell.attributes.position;
  const centers = new Map(), nodes = [];
  for (let i = 0; i < v.count; i += 3) {
    const face = [0, 1, 2].map(j => new THREE.Vector3().fromBufferAttribute(v, i + j));
    for (const c of face) centers.set(c.toArray().map(x => x.toFixed(4)).join(), c);
    nodes.push(face[0].clone().add(face[1]).add(face[2]).normalize());
  }
  shell.dispose();
  const grow = (p, height) => {
    const { x, y, z } = p;
    const r = 0.312 + 0.022 * sin(3 * x + 2 * y) * cos(4 * z - y) + height;
    return p.set(r * (x + 0.10 * y * y), r * 1.10 * y, r * (z * 0.95 + 0.10 * x * y));
  };
  const plasma = new THREE.Vector3(-0.035, 0.034, 0.018);
  let index = 0;
  for (const c of centers.values()) {
    const i = index++;
    const side = new THREE.Vector3(-c.z, 0.23, c.x).cross(c).normalize();
    const up = new THREE.Vector3().crossVectors(c, side);
    const angle = p => Math.atan2(p.dot(up), p.dot(side));
    const corners = nodes.slice().sort((a, b) => b.dot(c) - a.dot(c)).slice(0, 5).sort((a, b) => angle(a) - angle(b));
    const hole = 0.525 + 0.022 * sin(i * 2.7);
    const lip = new THREE.Vector3(), rim = new THREE.Vector3();
    parts.push(surface(tissue(new ParametricGeometry((u, t, p) => {
      const s = Math.min(4.99999, u * 5), edge = Math.floor(s);
      rim.lerpVectors(corners[edge], corners[(edge + 1) % 5], s - edge).normalize();
      const a = angle(rim), joint = Math.abs(2 * (s - edge) - 1) ** 3;
      const width = hole * (1 + 0.035 * sin(3 * a + i));
      lip.copy(c).addScaledVector(side, width * cos(a)).addScaledVector(up, width * sin(a)).normalize();
      p.lerpVectors(rim, lip, sin(Math.PI * t) ** 0.8).normalize();
      grow(p, (0.019 + 0.019 * joint) * cos(Math.PI * t) + 0.0022 * cos(11 * a + 5 * t));
    }, 80, 16), 0.3, i * 1.414, (u, t) => 0.35 * sin(Math.PI * t) ** 2), TISSUE.body, i, 1, 1));
    // Some windows are part closed by an older, torn web.
    if (i % 2 === 0) {
      parts.push(surface(tissue(new ParametricGeometry((u, t, p) => {
        const a = u * tau;
        const inner = hole * (1.02 - t * (0.40 + 0.13 * sin(2 * a + i) + 0.07 * sin(7 * a)));
        p.copy(c).addScaledVector(side, inner * cos(a)).addScaledVector(up, inner * sin(a)).normalize();
        grow(p, -0.022 - 0.035 * t * t);
      }, 64, 6), 0.95, i * 1.414, (u, t) => 0.3 + 0.5 * t), TISSUE.lace, i, 21, 4.2));
    }
  }
  nodes.forEach((a, i) => {
    const base = grow(a.clone(), 0.018);
    const out = base.clone().normalize();
    const bend = new THREE.Vector3(-a.y, a.x + 0.4, a.z * 0.3).cross(a).normalize();
    const main = i % 5 < 3;
    const length = main ? 0.15 + 0.13 * hash(i * 4.1) : 0.06 + 0.03 * hash(i);
    const horn = (from, dir, curl, len, r) => surface(tissue(sweep((u, p) => {
      p.copy(from).addScaledVector(dir, len * (u - 0.08)).addScaledVector(curl, len * 0.36 * u * u);
    }, u => r * ((1 - u) ** 1.25 + 0.9 * (1 - u) ** 7) + 0.0003, 18, 9), 0.42, i, u => 0.75 * u * u),
    TISSUE.horn, i, 1, 1);
    parts.push(horn(base, out, bend, length, main ? 0.0165 : 0.012));
    for (let j = 0; j < 3; j++) {
      const near = nodes.filter(b => b !== a && b.dot(a) > 0.7)[j];
      if (!near || nodes.indexOf(near) < i) continue;
      const mid = a.clone().lerp(near, 0.36 + 0.3 * hash(i + j * 7)).normalize();
      const foot = grow(mid.clone(), 0.012);
      parts.push(horn(foot, foot.clone().normalize(), bend, 0.03 + 0.035 * hash(i * 2 + j), 0.0065));
    }
  });
  parts.push(surface(tissue(roundedLobe((u, t, p) => {
    const a = tau * u;
    const r = 0.074 + 0.006 * sin(5 * a + 7 * t) * sin(Math.PI * t);
    p.set(r * sin(Math.PI * t) * cos(a), r * cos(Math.PI * t), r * sin(Math.PI * t) * sin(a)).add(plasma);
  }, 40, 22, true), 0.3, 0, () => 0), TISSUE.plasma, 99, 1, 1));
  // Forked arcs jump from the core to the cage.
  for (let i = 0; i < 26; i++) {
    const node = nodes[i % 20], end = grow(node.clone().lerp(nodes[(i * 7 + 3) % 20], 0.22 * hash(i)).normalize(), -0.012);
    const kink = [1, 2, 3, 4, 5, 6, 7].map(j => new THREE.Vector3(hash(i * 9 + j) - 0.5, hash(i * 5 + j * 3) - 0.5, hash(i * 3 + j * 7) - 0.5));
    parts.push(surface(tissue(sweep((u, p) => {
      p.lerpVectors(plasma, end, 0.16 + 0.84 * u);
      const x = u * 6, k = Math.min(5, Math.floor(x));
      const s = x - k;
      p.addScaledVector(kink[k], 0.075 * (1 - s) * sin(Math.PI * u)).addScaledVector(kink[k + 1], 0.075 * s * sin(Math.PI * u));
    }, u => 0.0034 - 0.0022 * u, 24, 4), 1, i, u => 0.2 * sin(Math.PI * u)), TISSUE.plasma, i, 1, 1));
  }
  return combine(parts);
}

// A pagoda of upswept lace sails around a lightning-bright spindle.
export function fluxSpire() {
  const parts = [];
  const sails = [
    [-0.355, 0.125, 0.4], [-0.215, 0.225, 2.9], [-0.045, 0.325, 5.0],
    [0.135, 0.250, 7.6], [0.290, 0.150, 9.9],
  ];
  sails.forEach(([height, reach, turn], i) => {
    const span = tau * (1.08 + 0.06 * sin(i * 1.9));
    const corners = 3 + (i % 2);
    const sheet = (u, v, p) => {
      const theta = turn + (u - 0.5) * span;
      // Sails are cut to points, and both ends of a turn taper into the mast.
      const point = Math.abs(cos(0.5 * corners * (theta + i))) ** 5;
      const taper = Math.min(1, 5.5 * u, 5.5 * (1 - u)) ** 0.7;
      const r = 0.016 + v * taper * reach * (0.68 + 0.42 * point);
      const lift = v * v * (0.018 + 0.085 * point) * taper - 0.036 * v * (1 - v) * 2;
      p.set(r * cos(theta), height + 0.115 * (u - 0.5) + lift * (0.6 + reach) + 0.010 * v * sin(6 * theta + i), r * sin(theta));
    };
    const loose = v => 0.72 * v * v;
    parts.push(surface(tissue(new ParametricGeometry(sheet, 132, 14), 0.88, turn, (u, v) => loose(v)),
      TISSUE.lace, i, span * reach / 0.026, reach / 0.026));
    parts.push(surface(tissue(sweep((u, p) => sheet(0.02 + 0.96 * u, 1, p),
      u => 0.0042 + 0.0024 * sin(Math.PI * u), 150, 6), 0.5, turn, () => loose(1)), TISSUE.horn, i, 1, 1));
    for (let c = 0; c < corners; c++) {
      // Continue each point of the sail into a curled barb.
      const theta = -i + c * tau / corners;
      const u = 0.5 + (((theta - turn) % tau + 1.5 * tau) % tau - 0.5 * tau) / span;
      if (u < 0.14 || u > 0.86) continue;
      const tip = new THREE.Vector3(), inner = new THREE.Vector3();
      sheet(u, 1, tip);
      sheet(u, 0.86, inner);
      const out = tip.clone().sub(inner).normalize();
      const length = 0.32 * reach;
      parts.push(surface(tissue(sweep((t, p) => {
        p.copy(tip).addScaledVector(out, length * (t - 0.06) * (1 - 0.35 * t));
        p.y += length * 0.55 * t * t;
      }, t => 0.0058 * (1 - t) + 0.0004, 14, 6), 0.45, turn, () => loose(1)), TISSUE.horn, i, 1, 1));
    }
  });
  // Mast: a braided spindle with needle ends, wrapped in discharge.
  parts.push(surface(tissue(roundedLobe((u, v, p) => {
    const y = easePole(u) - 0.5;
    const body = sin(Math.PI * u) ** 1.6;
    const r = 0.036 * body * (1 + 0.24 * sin(3 * v * tau + 26 * y) + 0.12 * sin(41 * y));
    p.set(r * cos(v * tau), 1.18 * y, r * sin(v * tau));
  }, 120, 14), 0.14, 0, () => 0), TISSUE.body, 7, 1, 1));
  for (let i = 0; i < 9; i++) {
    const kink = Array.from({ length: 20 }, (_, j) => [hash(i * 31 + j) - 0.5, hash(i * 17 + j * 3) - 0.5]);
    parts.push(surface(tissue(sweep((u, p) => {
      const x = u * 18, k = Math.min(17, Math.floor(x)), s = x - k;
      const body = sin(Math.PI * u) ** 0.8;
      const jx = kink[k][0] * (1 - s) + kink[k + 1][0] * s, jz = kink[k][1] * (1 - s) + kink[k + 1][1] * s;
      const theta = i * tau / 9 + u * (4 + 3 * hash(i));
      p.set((0.034 * cos(theta) + 0.062 * jx) * body, 1.0 * (u - 0.5), (0.034 * sin(theta) + 0.062 * jz) * body);
    }, () => 0.0032, 74, 4), 0.9, i, () => 0.02), TISSUE.plasma, i, 1, 1));
  }
  return combine(parts);
}

// Radial and helical locomotion for the smaller members of the ecosystem.
// Preserve the native data channels used for bioluminescence.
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
