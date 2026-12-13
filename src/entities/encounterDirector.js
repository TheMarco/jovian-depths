import { Quaternion, Vector3 } from 'three';

const descending = (a, b) => b.score - a.score;

// The three population simulators still own motion, sonar and habitat affinity.
// Reserve space for silhouettes together after motion, before the depth pass.
// Work in tangent-plane units so the same spacing works at any aspect ratio.
export class EncounterDirector {
  constructor(eco, featured, hunt) {
    this.catalog = [];
    this.candidates = [];
    this.kept = [];
    this.inverse = new Quaternion();
    this.eco = eco;
    this.featured = featured;
    this.probeView = new Vector3();
    this.focus = null;
    this.focusTime = 0;
    this.vistaTime = 0;
    this.lead = null;
    this.quietTime = 0;
    this.huntTime = 0;
    this.firstFrame = true;
    this.lastPos = new Vector3();

    const register = (actors, radius, role = 'giant') => {
      for (const actor of actors) {
        const root = actor.group ?? actor.mesh ?? actor.instMesh;
        const objects = [root];
        for (const trail of [actor.trail, actor.trailL, actor.trailR]) {
          if (trail) objects.push(trail.mesh);
        }
        const uniforms = [];
        if (actor.uniforms?.uScEdgeFade) uniforms.push(actor.uniforms.uScEdgeFade);
        for (const object of objects) {
          object.traverse(child => {
            const u = child.material?.uniforms?.uScaleFade;
            if (u && !uniforms.includes(u)) uniforms.push(u);
          });
        }
        this.catalog.push({
          actor, root, objects, uniforms, role, radius,
          point: actor.center ?? root.position, view: new Vector3(),
          weight: 0, selected: false, trailIndex: eco.hunters.indexOf(actor),
        });
      }
    };
    register(featured.crowns, 0.6);
    register(featured.lattices, 0.59);
    register(featured.spireFormation.members, 0.57);
    register(eco.floaters, 1.32);
    register(eco.medusas, 1.61);
    register(eco.siphonophores, 0.5);
    register(eco.cycloneKites, 1.08);
    register(eco.radiolarians, 1.56);
    register(eco.crownAnemones, 1.05);
    register(eco.hunters, 1.05, 'seed');
    register(hunt.combDragons, 0.57, 'chaser');
    register(hunt.stormShrikes, 1.06, 'chaser');
    register(hunt.shoals, 42, 'shoal');
  }

  feature(actor) {
    this.focus = actor;
    this.focusTime = actor ? 10 : 0;
    this.vistaTime = 0;
    this.huntTime = 0;
    this.firstFrame = true;
  }

  // Authored vistas and explicit hunts can interrupt the lull after a flyby.
  vista(showColony) {
    this.focus = null;
    this.huntTime = 0;
    this.vistaTime = showColony ? 9 : 0;
    this.quietTime = 0;
    this.lead = null;
  }

  get showcaseTarget() {
    const c = this.lead;
    return c?.central && c.weight > 0.78 && c.size > 0.065 ? c.point : null;
  }

  // The simulators restore visibility, fades and spore opacity before each
  // update. Apply the same decision to each body and its detached wake.
  applyWeight(c, weight) {
    c.weight = weight;
    if (weight === 0) {
      for (const o of c.objects) o.visible = false;
    } else if (weight < 1) {
      for (const u of c.uniforms) u.value *= weight * weight;
    }
    if (c.trailIndex >= 0 && weight < 1 && this.eco.hunterTrails) {
      const { sporesPerHunter, meta } = this.eco.hunterTrails;
      for (let i = 0; i < sporesPerHunter; i++) {
        meta[(c.trailIndex * sporesPerHunter + i) * 4 + 3] *= weight;
      }
    }
  }

  update(camera, dt, storm, eclipse = 0, sonar = false) {
    const instant = this.firstFrame || this.lastPos.distanceToSquared(camera.position) > 120 * 120;
    this.firstFrame = false;
    this.lastPos.copy(camera.position);
    this.inverse.copy(camera.quaternion).invert();
    this.huntTime = Math.max(0, this.huntTime - dt);
    this.vistaTime = Math.max(0, this.vistaTime - dt);
    this.focusTime = Math.max(0, this.focusTime - dt);
    if (!this.focusTime) this.focus = null;
    const halfY = Math.tan(camera.fov * Math.PI / 360) / camera.zoom;
    const halfX = halfY * camera.aspect;
    const hunt = this.huntTime > 0;
    const vista = this.vistaTime > 0;
    const sparse = camera.aspect < 0.85 || storm > 0.72 || eclipse > 0.4;
    const { candidates, kept } = this;
    candidates.length = kept.length = 0;
    const probe = this.featured.probe;
    const probeView = this.probeView;
    let featuredVisible = false;
    if (probe?.group.visible) {
      probeView.subVectors(probe.worldPos, camera.position).applyQuaternion(this.inverse);
      featuredVisible = this.focus === probe && Math.abs(probeView.x) < -probeView.z * halfX &&
        Math.abs(probeView.y) < -probeView.z * halfY;
    }
    for (const c of this.catalog) {
      if (!c.root.visible) {
        this.applyWeight(c, 0);
        c.selected = false;
        continue;
      }
      const v = c.view.subVectors(c.point, camera.position).applyQuaternion(this.inverse);
      const z = -v.z;
      c.r = c.radius * (c.role === 'shoal' ? 1 : c.root.scale.x);
      // Prefetch outside the frustum so a turn never reveals a hard cutoff.
      if (z < -c.r || Math.abs(v.x) > z * halfX * 1.16 + 1.6 * c.r ||
          Math.abs(v.y) > z * halfY * 1.16 + 1.6 * c.r) {
        this.applyWeight(c, 0);
        c.selected = false;
        continue;
      }
      const depth = Math.max(1, z, c.r * 0.7);
      c.x = v.x / depth;
      c.y = v.y / depth;
      c.size = c.r / depth;
      c.central = z > 0 && Math.abs(c.x) < halfX && Math.abs(c.y) < halfY;
      c.inFrame = z > -c.r && Math.abs(v.x) < z * halfX + c.r && Math.abs(v.y) < z * halfY + c.r;
      if (c.actor === this.focus && c.inFrame) featuredVisible = true;
      const action = c.role === 'chaser' || c.role === 'shoal';
      // Prefer established encounters over rapidly swapping similarly sized actors.
      c.score = (c.selected && !instant ? 1.8 : 0) + (c.central ? 3 : 0)
        + (c.role === 'giant' ? 2.4 : 0) + Math.min(2, c.size * 8)
        + (c === this.lead && c.inFrame && !instant ? 4 : 0)
        + (c.actor === this.focus ? 10 : 0)
        + (action && hunt ? 14 : 0);
      candidates.push(c);
    }
    // Wait for a natural exit instead of making a visible creature disappear
    // on a timer. Larger passages leave a longer expanse of open sky.
    this.quietTime = Math.max(0, this.quietTime - dt);
    if (instant || hunt || vista || sonar || featuredVisible) {
      this.quietTime = 0;
    } else if (this.lead && (!this.lead.selected || !this.lead.inFrame)) {
      this.quietTime = 3 + Math.min(3, this.lead.size * 7);
    }
    this.lead = null;
    candidates.sort(descending);
    const limit = sparse ? 2 : 3;
    let giants = 0, seeds = 0, chasers = 0, shoals = 0;
    for (const c of candidates) {
      const { role } = c;
      const established = c.selected && !instant;
      const first = this.lead;
      let available;
      if (hunt) {
        available = role === 'shoal' ? !shoals : role === 'chaser' && chasers < 3;
      } else if (vista) {
        available = giants < 3 && (c.actor === this.featured.crowns[0] ||
          c.actor === this.featured.lattices[0] || c.actor === this.featured.spireFormation.members[0]);
      } else if (featuredVisible) {
        available = c.actor === this.focus;
      } else if (this.quietTime > 0 || (eclipse > 0.62 && !sonar)) {
        available = established && c.inFrame;
      } else if (kept.length >= limit) {
        available = false;
      } else if (role === 'giant') {
        // A distant companion needs its own patch of sky. Don't materialize
        // a previously excluded animal at arm's length in the middle of a pan.
        const companion = !sparse && first?.size < halfY * 0.30 && c.size < halfY * 0.14;
        available = (!giants || (giants === 1 && companion)) &&
          (instant || established || !c.central || c.size < halfY * 0.42);
      } else {
        const open = !first || first.size < halfY * 0.33;
        if (role === 'seed') available = open && seeds < 2 && !shoals && !chasers;
        else if (role === 'shoal') available = open && !shoals && !seeds;
        else available = open && !chasers && !seeds;
      }
      if (probe?.group.visible && probeView.z < -1 && c.actor !== this.focus) {
        const dx = c.x + probeView.x / probeView.z;
        const dy = c.y + probeView.y / probeView.z;
        const clearance = c.size + 1.24 * probe.group.scale.x / -probeView.z;
        if (dx * dx + dy * dy < clearance * clearance) available = false;
      }
      for (const other of kept) {
        if (!available) break;
        // Keep the final few metres of an actual chase unobstructed.
        if ((role === 'chaser' && other.role === 'shoal') ||
            (role === 'shoal' && other.role === 'chaser')) continue;
        const margin = established ? 1.10 : 1.32;
        const gap = (c.size + other.size) * margin + (vista ? 0.022 : 0.06);
        const dx = c.x - other.x, dy = c.y - other.y;
        if (dx * dx + dy * dy < gap * gap ||
            c.point.distanceToSquared(other.point) < (c.r + other.r) ** 2) {
          available = false;
        }
      }
      if (available) {
        kept.push(c);
        if (role === 'giant') {
          if (!this.lead && c.inFrame) this.lead = c;
          giants++;
        } else if (role === 'seed') seeds++;
        else if (role === 'chaser') chasers++;
        else shoals++;
      }
      c.selected = available;
      this.applyWeight(c, instant ? Number(available) :
        Math.max(0, Math.min(1, c.weight + (available ? (hunt ? 1.4 : 0.58) : -1.35) * dt)));
    }
  }
}
