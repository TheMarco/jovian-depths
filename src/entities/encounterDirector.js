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
    register(eco.radiolarians, 1.42);
    register(eco.crownAnemones, 1.05);
    register(eco.hunters, 1.05, 'seed');
    register(hunt.combDragons, 0.57, 'chaser');
    register(hunt.stormShrikes, 1.06, 'chaser');
    register(hunt.shoals, 42, 'shoal');
  }

  feature(actor) {
    this.focus = actor;
    this.firstFrame = true;
  }

  update(camera, dt, storm) {
    const instant = this.firstFrame || this.lastPos.distanceToSquared(camera.position) > 120 * 120;
    this.firstFrame = false;
    this.lastPos.copy(camera.position);
    this.inverse.copy(camera.quaternion).invert();
    this.huntTime = Math.max(0, this.huntTime - dt);
    const halfY = Math.tan(camera.fov * Math.PI / 360) / camera.zoom;
    const halfX = halfY * camera.aspect;
    const maxGiants = camera.aspect < 0.85 || storm > 0.72 ? 2 : 3;
    const { candidates, kept } = this;
    candidates.length = kept.length = 0;
    const probe = this.featured.probe;
    const probeView = this.probeView;
    if (probe?.group.visible) {
      probeView.subVectors(probe.worldPos, camera.position).applyQuaternion(this.inverse);
    }
    for (const c of this.catalog) {
      if (!c.root.visible) {
        c.weight = 0;
        c.selected = false;
        continue;
      }
      const v = c.view.subVectors(c.point, camera.position).applyQuaternion(this.inverse);
      const z = -v.z;
      c.r = c.radius * (c.role === 'shoal' ? 1 : c.root.scale.x);
      // Prefetch outside the frustum so a turn never reveals a hard cutoff.
      if (z < -c.r || Math.abs(v.x) > z * halfX * 1.16 + 1.6 * c.r ||
          Math.abs(v.y) > z * halfY * 1.16 + 1.6 * c.r) {
        c.weight = 0;
        c.selected = false;
        continue;
      }
      const depth = Math.max(1, z, c.r * 0.7);
      c.x = v.x / depth;
      c.y = v.y / depth;
      c.size = c.r / depth;
      const central = Math.abs(c.x) < halfX && Math.abs(c.y) < halfY;
      const action = c.role === 'chaser' || c.role === 'shoal';
      // Prefer established encounters over rapidly swapping similarly sized actors.
      c.score = (c.selected ? 2 : 0) + (central ? 2.6 : 0)
        + (c.role === 'giant' ? 1.2 : 0) + Math.min(2, c.size * 8)
        + (c.actor === this.focus ? 10 : 0)
        + (action && this.huntTime > 0 ? 14 : 0);
      candidates.push(c);
    }
    candidates.sort(descending);
    let giants = 0, seeds = 0, chasers = 0, shoals = 0;
    for (const c of candidates) {
      const { role } = c;
      let available = role === 'giant' ? giants < maxGiants :
        role === 'seed' ? seeds < (shoals ? 1 : 4) :
        role === 'shoal' ? shoals === 0 && seeds < 2 : chasers < (this.huntTime > 0 ? 3 : 1);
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
        const margin = c.selected ? 1.03 : 1.21;
        const gap = (c.size + other.size) * margin + 0.022;
        const dx = c.x - other.x, dy = c.y - other.y;
        if (dx * dx + dy * dy < gap * gap ||
            c.point.distanceToSquared(other.point) < (c.r + other.r) ** 2) {
          available = false;
        }
      }
      if (available) {
        kept.push(c);
        if (role === 'giant') giants++;
        else if (role === 'seed') seeds++;
        else if (role === 'chaser') chasers++;
        else shoals++;
      }
      c.selected = available;
      // Reuse each species' native mist dissolve, including its electrical arcs
      // and wake. The simulators restore their unmodified uniforms every frame.
      c.weight = instant ? Number(available) :
        Math.max(0, Math.min(1, c.weight + (available ? 0.82 : -1.5) * dt));
      if (c.weight === 0) {
        for (const o of c.objects) o.visible = false;
      } else if (c.weight < 1) {
        for (const u of c.uniforms) u.value *= c.weight * c.weight;
      }
      if (c.trailIndex >= 0 && c.weight < 1 && this.eco.hunterTrails) {
        const { sporesPerHunter, meta } = this.eco.hunterTrails;
        for (let i = 0; i < sporesPerHunter; i++) {
          meta[(c.trailIndex * sporesPerHunter + i) * 4 + 3] *= c.weight;
        }
      }
    }
  }
}
