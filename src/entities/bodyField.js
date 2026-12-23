import { MathUtils, Quaternion, Vector3, Vector4 } from 'three';
import { airFade } from './visibility.js';

/**
 * The animals as the clouds know them: a handful of soft spheres that throw a
 * shade, give off light and trail vapour (see bodyShade, bodyGlow and bodyVeil
 * in volumetricClouds.js). Long bodies count as three spheres in a row.
 */
export const MAX_BODIES = 6;

const _p = new Vector3(), _axis = new Vector3(), _q = new Quaternion();

export class BodyField {
  constructor() {
    const four = () => Array.from({ length: MAX_BODIES }, () => new Vector4());
    this.spheres = four(); // place from the camera, and radius
    this.glow = four();    // light it gives off, and how solid its shade is
    this.drift = four();   // where its vapour trails to, and how much there is
    this.count = 0;
    this._list = [];
  }

  /** `catalog` holds the animals of the encounter director. */
  update(catalog, camera, dt, wind = null, bio = 1) {
    const list = this._list;
    list.length = 0;
    for (const c of catalog) {
      const seen = c.root.visible && c.body;
      _p.copy(c.point);
      // One body without a proper place would spoil every cloud on screen.
      if (!seen || !Number.isFinite(_p.x + _p.y + _p.z)) { c.trailSet = false; continue; }
      // Its own path through the air, evened out over half a second.
      if (!c.trail) { c.trail = new Vector3(); c.lastPoint = new Vector3(); }
      const jump = c.trailSet ? c.lastPoint.sub(_p) : c.lastPoint.set(0, 0, 0);
      if (c.trailSet && jump.lengthSq() < 40 * 40 && dt > 0) {
        jump.multiplyScalar(1 / dt);
        if (wind) jump.add(wind);
        c.trail.lerp(jump.clampLength(0, 40), Math.min(1, dt * 2));
      }
      c.lastPoint.copy(_p);
      c.trailSet = true;
      _p.sub(camera.position);
      const size = c.body.size * c.root.scale.x, distance = _p.length();
      if (size < 1 || distance - size > 760) continue;
      list.push({ c, size, distance, weight: size / Math.max(size, distance) });
    }
    list.sort((a, b) => b.weight - a.weight);
    // The largest ones in view get a place. Whoever comes next in line marks the
    // level at which the smallest of them has faded away, so none drops out at once.
    let places = MAX_BODIES, line = 0;
    for (const b of list) {
      const n = b.c.body.long ? 3 : 1;
      b.in = n <= places;
      if (b.in) places -= n;
      else line = Math.max(line, b.weight);
    }
    this.count = 0;
    for (const { c, size, distance, weight, in: chosen } of list) {
      if (!chosen) continue;
      const { long = 0, axis = 'z', solid = 0.8, glow = null, vapour = 1 } = c.body;
      const n = long ? 3 : 1;
      const near = airFade(Math.max(0, distance - 40)) * MathUtils.smoothstep(weight, line, line * 1.4 + 1e-4);
      if (long) _axis.set(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0)
        .applyQuaternion(c.root.getWorldQuaternion(_q)).multiplyScalar(long * c.root.scale.x);
      const speed = c.trail.length();
      for (let k = 0; k < n; k++) {
        const i = this.count++;
        _p.copy(c.point).sub(camera.position);
        if (long) _p.addScaledVector(_axis, k - 1);
        this.spheres[i].set(_p.x, _p.y, _p.z, size);
        const beat = bio * near * (0.8 + 0.4 * (c.actor.uniforms?.uScRhythm?.value ?? 0.5));
        this.glow[i].set((glow?.[0] ?? 0) * beat, (glow?.[1] ?? 0) * beat, (glow?.[2] ?? 0) * beat, solid * near);
        const still = 1 / Math.max(4, speed);
        this.drift[i].set(c.trail.x * still, c.trail.y * still, c.trail.z * still, vapour * near);
      }
    }
    return this;
  }
}
