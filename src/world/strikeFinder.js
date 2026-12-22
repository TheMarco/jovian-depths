import { MathUtils, Vector3 } from 'three';

const DENSE = 0.2;   // solid cloud, well inside its edge
const CLEAR = 0.04;
const STEP = 32;
const REACH = 820;

/**
 * Finds places where the live clouds can throw lightning.
 *
 * A strike leaves dense cloud, crosses open air and ends in dense cloud again,
 * be it another tower or the sea below. When every cloud nearby is one closed
 * mass, it stays inside that mass. With no cloud in range there is no strike.
 *
 * `cloudAt(position)` returns the density, 0 to 1, at a point near the camera.
 */
export class StrikeFinder {
  constructor(random = Math.random) {
    this.cloudAt = null;
    this.random = random;
    this.start = new Vector3();
    this.end = new Vector3();
    this.top = new Vector3();
    this.right = new Vector3();
    this.inside = false; // the whole channel is hidden in one cloud
    this.fork = 0;       // spacing of a double trunk that fits in both clouds
    this._ahead = new Vector3();
    this._p = new Vector3();
    this._q = new Vector3();
    this._dir = new Vector3();
    this._last = new Vector3();
    this._dir2 = new Vector3();
    this._middle = new Vector3();
  }

  _range(a, b) { return a + (b - a) * this.random(); }

  _aim(forward) {
    this._ahead.set(forward.x, 0, forward.z);
    if (this._ahead.lengthSq() < 1e-4) this._ahead.set(0, 0, -1);
    this._ahead.normalize();
    this.right.set(-this._ahead.z, 0, this._ahead.x);
  }

  // Walk down a column to its highest solid cloud, or the highest below eye level. Leaves the point in `_p`.
  _drop(camera, angle, distance, below = false) {
    const s = Math.sin(angle) * distance, c = Math.cos(angle) * distance;
    this._p.copy(camera).addScaledVector(this._ahead, c).addScaledVector(this.right, s);
    const floor = Math.min(camera.y - 460, -340);
    for (let y = below ? camera.y - 10 : Math.min(camera.y + 430, 900); y > floor; y -= 40) {
      this._p.y = y;
      if (this.cloudAt(this._p) >= DENSE) return true;
    }
    return false;
  }

  // Follow a direction out of the cloud, through the gap and into the next one.
  // Returns the width of the gap, or 0. Leaves the way out in `_last`.
  _cross(from, direction, landing) {
    let gap = -1;
    this._last.copy(from);
    for (let d = STEP; d <= REACH; d += STEP) {
      this._q.copy(from).addScaledVector(direction, d);
      const density = this.cloudAt(this._q);
      if (gap < 0) {
        if (density >= DENSE) this._last.copy(this._q);
        else if (density < CLEAR) gap = d;
      } else if (density >= DENSE) {
        landing.copy(this._q);
        this._q.addScaledVector(direction, STEP);
        if (this.cloudAt(this._q) >= DENSE) landing.copy(this._q);
        return this._last.distanceTo(landing);
      }
    }
    return 0;
  }

  // How well a point can be seen from the camera: inside the view, with little cloud before it.
  _seen(camera, forward, point) {
    this._q.subVectors(point, camera);
    const distance = this._q.length();
    this._q.divideScalar(distance);
    const facing = MathUtils.smoothstep(this._q.dot(forward), 0.68, 0.9);
    if (!facing) return 0;
    const step = distance / 14;
    let depth = 0;
    this._dir2.copy(this._q);
    for (let i = 1; i < 14; i++) {
      this._q.copy(camera).addScaledVector(this._dir2, i * step);
      depth += this.cloudAt(this._q) * step;
    }
    return facing * Math.exp(-0.05 * depth);
  }

  /** `below` keeps the whole channel under eye level, in the sea of cloud, and out of the sky. */
  findStrike(camera, forward, { superbolt = false, crawler = false, tries = 14, below = false } = {}) {
    this._aim(forward);
    this.inside = false;
    this.fork = 0;
    let best = 0;
    let hidden = 0;
    const from = this._from ??= new Vector3(), landing = this._landing ??= new Vector3();
    const start = this.start, end = this.end;
    for (let i = 0; i < tries && best < 1; i++) {
      const reach = 1 + 0.7 * i / tries;
      const angle = this._range(-1, 1) * (superbolt ? 0.36 : 0.72);
      if (!this._drop(camera, angle, (superbolt ? this._range(220, 500) : this._range(260, 860)) * reach, below)) continue;
      from.copy(this._p);
      // Set off from somewhat below the crown, still in solid cloud.
      for (let n = this._range(0, 4) | 0; n > 0; n--) {
        this._p.y -= 30;
        if (this.cloudAt(this._p) < DENSE) break;
        from.copy(this._p);
      }
      const side = this.random() < 0.5 ? -1 : 1;
      for (let k = 0; k < 4 && best < 1; k++) {
        const s = k & 1 ? -side : side;
        if (crawler) this._dir.copy(this.right).multiplyScalar(s).addScaledVector(this._ahead, this._range(-0.4, 0.4)).setY(this._range(-0.42, below ? 0 : 0.16));
        else this._dir.copy(this.right).multiplyScalar(s * (k < 2 ? this._range(0.05, 0.4) : this._range(0.6, 1.3)))
          .addScaledVector(this._ahead, this._range(-0.2, 0.2)).setY(-1);
        this._dir.normalize();
        const length = this._cross(from, this._dir, landing);
        if (length > 90) {
          // A long channel in plain view reads best. Settle for less when there is none.
          this._middle.addVectors(this._last, landing).multiplyScalar(0.5);
          const score = Math.min(1, length / 240) * Math.min(1, 0.25 + 0.95 * this._seen(camera, forward, this._middle));
          if (score > best) { best = score; start.copy(this._last); end.copy(landing); }
        } else if (!best && !length) {
          const depth = this._last.distanceTo(from);
          if (depth > hidden && depth > 110) { hidden = depth; start.copy(from); end.copy(this._last); }
        }
      }
    }
    if (!best && !hidden) return false;
    this.inside = !best;
    const width = this._range(82, 152);
    const fits = (point, sign) => this.cloudAt(this._q.copy(point).addScaledVector(this.right, sign * width * 0.5)) >= DENSE * 0.6;
    if (fits(start, -1) && fits(start, 1) && fits(end, -1) && fits(end, 1)) this.fork = width;
    return true;
  }

  /** A cloud top with clear air over it. `tall` asks for one that stands up into view. */
  findTop(camera, forward, { tall = false, tries = 14 } = {}) {
    this._aim(forward);
    let best = -Infinity;
    for (let i = 0; i < tries; i++) {
      if (!this._drop(camera, this._range(-0.5, 0.5), this._range(340, 760))) continue;
      const y = this._p.y;
      if (tall && y < camera.y - 60) continue;
      this._q.copy(this._p).setY(y + 90);
      if (this.cloudAt(this._q) > CLEAR) continue;
      this._q.setY(y - 60);
      if (this.cloudAt(this._q) < DENSE) continue;
      const score = MathUtils.clamp(y - camera.y, -400, 200) + this._range(0, 120);
      if (score > best) { best = score; this.top.copy(this._p); }
    }
    return best > -Infinity;
  }
}
