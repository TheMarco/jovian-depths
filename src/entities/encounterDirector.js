import { MathUtils, Quaternion, Vector3 } from 'three';
import { AIR_END, AIR_START } from './visibility.js';

const descending = (a, b) => b.score - a.score;
const HABITAT = 0.25; // how much of its home biome an animal needs around it to arrive
const NEAR_AIR = AIR_END + 200; // out of sight, but about to come into it

/**
 * Decides which animals of the three populations are out and about.
 *
 * One rule stands above the others: an animal arrives and leaves only where the
 * player cannot see it happen. That is outside the frame, beyond the reach of
 * the air, or behind solid cloud. Once here, it stays until it is out of sight
 * again, whatever changes in the meantime. Only a cut (a jump, a new vista) may
 * recast the whole scene.
 *
 * Within that rule it keeps the sky uncrowded: silhouettes get room, and a large
 * passage is followed by a quiet stretch.
 */
export class EncounterDirector {
  constructor(eco, featured, hunt) {
    this.catalog = [];
    this.candidates = [];
    this.kept = []; // the animals that are here
    this.inverse = new Quaternion();
    this.eco = eco;
    this.featured = featured;
    this.hunt = hunt;
    this.cloudAt = null; // cloud density at a point near the camera
    this.focus = null;
    this.focusTime = 0;
    this.vistaTime = 0;
    this.cast = []; // the animals staged for a vista
    this.lead = null;
    this.quietTime = 0;
    this.huntTime = 0;
    this.firstFrame = true;
    this.frame = 0;
    this.lastPos = new Vector3();
    this._ray = new Vector3();
    this._spot = new Vector3();
    this._rim = new Vector3();
    this._side = new Vector3();
    this._up = new Vector3();
    this.clearance = new Vector3(); // which way to give way to an animal ahead, 0 to 1 long
    this.probe = { point: null, dir: new Vector3(), arc: 0 };

    // `body` tells the clouds how much of it there is. Sizes are shares of its scale.
    const register = (actors, radius, role = 'giant', body = null) => {
      for (const actor of actors) {
        const root = actor.group ?? actor.mesh ?? actor.instMesh;
        const trails = [actor.trail, actor.trailL, actor.trailR].filter(Boolean);
        const objects = [root, ...trails.map(trail => trail.mesh)];
        // Glows and veils have no depth, so clouds in front cannot hide them.
        const soft = [];
        for (const object of objects) {
          object.traverse(child => {
            const u = child.material?.transparent && child.material.uniforms?.uScaleFade;
            if (u && !soft.includes(u)) soft.push(u);
          });
        }
        const trailIndex = eco.hunters.indexOf(actor);
        this.catalog.push({
          actor, root, objects, soft, role, radius, body, trailIndex,
          wake: trails.length || trailIndex >= 0 ? 70 : 0, // how far its trail may reach
          point: actor.center ?? root.position, view: new Vector3(), dir: new Vector3(),
          here: false, weight: 0, away: 0, clear: 1, clearGoal: 1,
        });
      }
    };
    register(featured.crowns, 0.6, 'giant', { size: 0.40, solid: 0.55, glow: [0.03, 0.30, 0.42] });
    register(featured.lattices, 0.59, 'giant', { size: 0.40, solid: 0.6, glow: [0.86, 0.50, 0.20] });
    register(featured.spireFormation.members, 0.57, 'giant', { size: 0.30, solid: 0.6, glow: [1.05, 0.08, 0.52] });
    register(eco.floaters, 1.32, 'giant', { size: 0.92, solid: 0.9, glow: [0.05, 0.025, 0.008] });
    register(eco.medusas, 1.61, 'giant', { size: 1.05, solid: 0.9, glow: [0.04, 0.05, 0.12] });
    register(eco.siphonophores, 0.5, 'giant', { size: 0.075, long: 0.28, solid: 0.85, glow: [0.05, 0.16, 0.20] });
    register(eco.cycloneKites, 1.08, 'giant', { size: 0.85, solid: 0.85, glow: [0.22, 0.08, 0.02] });
    register(eco.radiolarians, 1.56, 'giant', { size: 1.15, solid: 0.35, glow: [0.05, 0.22, 0.30] });
    register(eco.crownAnemones, 1.05, 'giant', { size: 0.60, solid: 0.6, glow: [0.26, 0.16, 0.10] });
    register(eco.hunters, 1.05, 'seed', { size: 0.9, solid: 0.6, glow: [0.05, 0.28, 0.36], vapour: 0.5 });
    register(hunt.combDragons, 0.57, 'chaser', { size: 0.10, long: 0.26, solid: 0.8, glow: [0.08, 0.14, 0.18], vapour: 0.7 });
    register(hunt.stormShrikes, 1.06, 'chaser', { size: 0.9, solid: 0.7, vapour: 0.5 });
    register(hunt.shoals, 42, 'shoal');
  }

  feature(actor) {
    this.focus = actor;
    this.focusTime = actor ? 10 : 0;
    this.vistaTime = 0;
    this.huntTime = 0;
    this.firstFrame = true;
  }

  // A wrap of the flight origin is not a jump to a new place.
  shiftOrigin(delta) {
    this.lastPos.add(delta);
  }

  // Authored vistas and explicit hunts can interrupt the lull after a flyby.
  vista(cast = []) {
    this.focus = null;
    this.huntTime = 0;
    this.cast = cast;
    this.vistaTime = cast.length ? 12 : 0;
    this.quietTime = 0;
    this.lead = null;
  }

  get showcaseTarget() {
    const c = this.lead;
    return c?.central && c.distance < AIR_START + 80 && c.size > 0.065 ? c.point : null;
  }

  /** Share of light that the live clouds let through between the camera and a point. */
  _light(camera, point) {
    if (!this.cloudAt) return 1;
    const ray = this._ray.subVectors(point, camera.position);
    const length = Math.min(ray.length(), AIR_END), n = Math.max(3, Math.ceil(length / 26));
    ray.setLength(length);
    let light = 1;
    for (let i = 0; i < n && light > 0.004; i++) {
      const density = this.cloudAt(this._spot.copy(camera.position).addScaledVector(ray, (i + 0.5) / n));
      light *= Math.exp(-0.058 * length / n * density);
    }
    return light;
  }

  /** True when solid cloud hides all of it: the middle and four points on its rim. */
  _covered(camera, c) {
    if (!this.cloudAt || this._light(camera, c.point) > 0.015) return false;
    const reach = (c.r + c.wake * 0.5) * 0.9;
    this._side.set(1, 0, 0).applyQuaternion(camera.quaternion);
    this._up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const rim = this._rim.copy(c.point).addScaledVector(this._side, x * reach).addScaledVector(this._up, y * reach);
      if (this._light(camera, rim) > 0.015) return false;
    }
    return true;
  }

  /** Where it stands in relation to the view. */
  _locate(c, camera, halfX, halfY) {
    const v = c.dir.subVectors(c.point, camera.position);
    c.distance = v.length();
    v.multiplyScalar(1 / Math.max(0.001, c.distance));
    c.r = c.radius * (c.role === 'shoal' ? 1 : c.root.scale.x);
    c.arc = Math.asin(Math.min(1, c.r / Math.max(c.r, c.distance)));
    const view = c.view.copy(v).multiplyScalar(c.distance).applyQuaternion(this.inverse);
    const z = -view.z, reach = c.r + c.wake;
    const depth = Math.max(1, z, c.r * 0.7);
    c.x = view.x / depth;
    c.y = view.y / depth;
    c.size = c.r / depth;
    c.central = z > 0 && Math.abs(c.x) < halfX && Math.abs(c.y) < halfY;
    // Distance to the planes at the edges of the frame, with a little to spare.
    const outside = (across, half) => (Math.abs(across) - z * half) / Math.hypot(1, half);
    c.inFrame = z > -c.r && outside(view.x, halfX) < c.r && outside(view.y, halfY) < c.r;
    const near = z > -reach * 1.05 && outside(view.x, halfX) < reach * 1.05 + 2 && outside(view.y, halfY) < reach * 1.05 + 2;
    c.gone = c.distance - c.r > AIR_END;
    c.offscreen = !near || c.gone;
    c.facing = z / Math.max(0.001, c.distance);
  }

  // An animal no longer vanishes when the flight path runs into it, so tell the
  // autopilot which way to pass.
  _giveWay(forward) {
    this.clearance.setScalar(0);
    for (const c of this.kept) {
      if (c.gone || c.role === 'shoal') continue;
      const along = c.dir.dot(forward) * c.distance;
      if (along < -c.r || along - c.r > 300) continue;
      const miss = this._side.copy(c.dir).multiplyScalar(c.distance).addScaledVector(forward, -along);
      const gap = miss.length(), safe = c.r * 1.2 + 18;
      const urgency = (1 - MathUtils.smoothstep(gap, safe * 0.8, safe * 1.4)) * (1 - MathUtils.smoothstep(along - c.r, 60, 300));
      if (urgency <= 0) continue;
      if (gap < 0.5) miss.set(-forward.z, 0, forward.x);
      this.clearance.addScaledVector(miss.normalize(), -urgency);
    }
    this.clearance.clampLength(0, 1);
  }

  _arrive(c, light = 1) {
    c.here = c.actor.here = true;
    c.away = 0;
    c.clear = c.clearGoal = light;
  }

  // The simulators show everything that could live here. Hide what is not out,
  // and dim glows by the cloud in front of them.
  _show(c) {
    c.weight = c.here ? 1 : 0;
    c.actor.here = c.here;
    c.actor.inSight = c.here && !c.offscreen;
    const seen = c.here && !c.gone;
    if (!seen) for (const o of c.objects) o.visible = false;
    else if (c.clear < 0.995) for (const u of c.soft) u.value *= c.clear;
    if (c.trailIndex >= 0 && this.eco.hunterTrails) {
      const { sporesPerHunter, meta } = this.eco.hunterTrails, light = seen ? c.clear : 0;
      if (light < 1) for (let i = 0; i < sporesPerHunter; i++) meta[(c.trailIndex * sporesPerHunter + i) * 4 + 3] *= light;
    }
  }

  /** Room for its silhouette beside the ones that are already out. */
  _hasRoom(c, margin, spare) {
    for (const other of this.kept) {
      // A hunter belongs close to its prey.
      if ((c.role === 'chaser' && other.role === 'shoal') || (c.role === 'shoal' && other.role === 'chaser')) continue;
      if (c.point.distanceToSquared(other.point) < (c.r + other.r) ** 2) return false;
      const gap = Math.acos(Math.max(-1, Math.min(1, c.dir.dot(other.dir))));
      if (gap < (c.arc + other.arc) * margin + spare) return false;
    }
    const { point, dir, arc } = this.probe;
    return !point || c.actor === this.focus || Math.acos(Math.max(-1, Math.min(1, c.dir.dot(dir)))) > c.arc + arc;
  }

  update(camera, dt, storm, eclipse = 0) {
    const instant = this.firstFrame || this.lastPos.distanceToSquared(camera.position) > 120 * 120;
    this.firstFrame = false;
    this.frame++;
    this.lastPos.copy(camera.position);
    this.inverse.copy(camera.quaternion).invert();
    this.huntTime = Math.max(0, this.huntTime - dt);
    this.vistaTime = Math.max(0, this.vistaTime - dt);
    this.focusTime = Math.max(0, this.focusTime - dt);
    if (!this.focusTime) this.focus = null;
    const halfY = Math.tan(camera.fov * Math.PI / 360) / camera.zoom;
    const halfX = halfY * camera.aspect;
    this.hunt.viewSide = Math.atan(halfX);
    this.hunt.viewCone = Math.atan(Math.hypot(halfX, halfY));
    const chase = this.huntTime > 0 || this.hunt.staged > 0;
    const vista = this.vistaTime > 0;
    const sparse = camera.aspect < 0.85 || storm > 0.72 || eclipse > 0.4;
    const { candidates, kept } = this;
    candidates.length = kept.length = 0;

    // The derelict probe drifts on its own. Keep animals from crossing it.
    const probe = this.featured.probe;
    this.probe.point = probe?.group.visible ? probe.worldPos : null;
    let featuredVisible = false;
    if (this.probe.point) {
      const d = this.probe.dir.subVectors(probe.worldPos, camera.position);
      const distance = Math.max(1, d.length());
      this.probe.arc = Math.atan(1.24 * probe.group.scale.x / distance);
      d.multiplyScalar(1 / distance);
      featuredVisible = this.focus === probe &&
        d.dot(this._ray.set(0, 0, -1).applyQuaternion(camera.quaternion)) > Math.cos(this.hunt.viewSide);
    }

    // 1. Who is here, and who has slipped away unseen?
    const previous = this.lead;
    for (const c of this.catalog) {
      const lives = c.root.visible, habitat = c.actor.presence ?? 1;
      if (!lives && !c.here) continue;
      this._locate(c, camera, halfX, halfY);
      if (instant) c.here = false;
      if (c.here) {
        c.away = c.offscreen ? c.away + dt : 0;
        const foreign = habitat < HABITAT;
        let leaves = c.distance - c.r > NEAR_AIR + 40 && !vista;
        // Someone who looks back shortly after finds it where it was.
        if (!leaves && c.offscreen) leaves = (foreign && !vista) || c.away > (c.distance < 320 ? 24 : c.gone ? 14 : 9);
        if (!leaves && foreign && (this.frame + this.catalog.indexOf(c)) % 9 === 0) leaves = this._covered(camera, c);
        if (leaves) c.here = false;
        else {
          kept.push(c);
          if (c.actor === this.focus && c.inFrame) featuredVisible = true;
        }
      }
      if (!c.here && lives && habitat >= HABITAT) candidates.push(c);
    }

    // 2. Wait for a natural exit, then leave a stretch of open sky. Larger
    //    passages leave a longer one.
    this.quietTime = Math.max(0, this.quietTime - dt);
    if (instant || vista || featuredVisible) this.quietTime = 0;
    else if (previous && (!previous.here || !previous.inFrame)) this.quietTime = 1 + Math.min(2, previous.size * 5);
    this.lead = null;

    // 3. Newcomers, best first.
    const count = { giant: 0, seed: 0, chaser: 0, shoal: 0 };
    for (const c of kept) count[c.role]++;
    for (const c of candidates) {
      c.score = (c.role === 'giant' ? 2.4 : 0) + Math.min(2, c.size * 8) + 1.6 * c.facing
        + (c.central ? (instant ? 3 : 1) : 0) + (c.actor === this.focus ? 10 : 0)
        + (chase && (c.role === 'chaser' || c.role === 'shoal') ? 14 : 0);
    }
    candidates.sort(descending);
    let looks = 2; // cloud checks per frame
    for (const c of candidates) {
      const { role } = c;
      const action = role === 'chaser' || role === 'shoal';
      let room;
      if (chase && action) room = role === 'shoal' ? count.shoal < 2 : count.chaser < 3;
      else if (vista) room = this.cast.includes(c.actor);
      else if (featuredVisible || (this.focus && instant)) room = c.actor === this.focus;
      else if (this.quietTime > 0 || eclipse > 0.62) room = false;
      else if (role === 'giant') {
        const first = kept.find(o => o.role === 'giant' && !o.offscreen);
        room = instant
          ? !first || (!sparse && count.giant < 2 && first.size < halfY * 0.30 && c.size < halfY * 0.14)
          : count.giant < (sparse ? 4 : 6);
      } else if (role === 'seed') room = count.seed < 2;
      else if (role === 'shoal') room = count.shoal < 1;
      else room = count.chaser < 2;
      // The cast of a vista is placed for its viewpoint, not for the way there.
      const cast = vista;
      if (!room || (!cast && (c.distance < c.r * 1.3 + 12 || !this._hasRoom(c, instant ? 1.32 : 1.2, 0.08)))) continue;

      let light = 1;
      if (cast && (c.offscreen || instant)) {
        light = this._light(camera, c.point);
      } else if (instant) {
        if (!c.inFrame || c.gone) continue;
        light = this._light(camera, c.point);
      } else if (c.gone) {
        // Out in the haze ahead, on a course that will bring it close enough to be seen well.
        if (c.distance - c.r > NEAR_AIR || c.facing < 0.3
          || c.distance * Math.sqrt(1 - c.facing * c.facing) > c.r + 420) continue;
      } else if (c.offscreen) {
        if (c.facing < -0.35 || c.distance > AIR_START + 160) continue;
      } else {
        if (looks <= 0) continue;
        looks--;
        if (!this._covered(camera, c)) continue;
        light = 0;
      }
      this._arrive(c, light);
      kept.push(c);
      count[role]++;
    }

    this._giveWay(this._up.set(0, 0, -1).applyQuaternion(camera.quaternion));

    // 4. The most prominent one in view leads. Hold on to it while it lasts.
    let best = -Infinity;
    for (const c of kept) {
      if (c.role !== 'giant' || !c.inFrame || c.gone) continue;
      const score = Math.min(2, c.size * 8) + (c.central ? 3 : 0) + (c === previous && !instant ? 4 : 0) + (c.actor === this.focus ? 10 : 0);
      if (score > best) { best = score; this.lead = c; }
    }
    for (const [i, c] of kept.entries()) {
      if (c.soft.length || c.trailIndex >= 0) {
        if ((this.frame + i) % 6 === 0) c.clearGoal = this._light(camera, c.point);
        c.clear += (c.clearGoal - c.clear) * Math.min(1, dt * 4);
      }
    }
    for (const c of this.catalog) this._show(c);
  }
}
