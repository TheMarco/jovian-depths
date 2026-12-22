import { MathUtils, Vector3 } from 'three';

// Responses offset the current pose, never the orbit or the wrap anchor.
// The three groups have at most eight members. Keep all scratch state here.
export class ColonyResponse {
  constructor() {
    this.members = [];
    this.direction = new Vector3();
    this.delta = new Vector3();
  }

  add(actor) {
    const phase = actor.uniforms.uScPhase?.value ?? this.members.length * 2.4;
    this.members.push({
      actor, motion: new Vector3(), start: -Infinity,
      arrival: Infinity, recovery: 0,
      phase, rate: 1.54 + 0.15 * Math.sin(phase * 2.31), coupling: 0,
    });
  }

  // A single hop prevents an echo from re-triggering the original sender.
  signal(source, time) {
    for (const state of this.members) {
      const other = state.actor;
      if (!other.group.visible) continue;
      const distance = source.worldPos.distanceTo(other.worldPos);
      if (distance > 285) continue;
      const delay = source === other ? 0 : 0.32 + distance / 190;
      state.arrival = Math.min(state.arrival, time + delay);
    }
  }

  update(dt, time, probe, bolts) {
    // Coupled oscillators gently entrain within a colony. Evaluate each
    // pair once before advancing any phase.
    for (const member of this.members) member.coupling = 0;
    for (let i = 0; i < this.members.length; ++i) {
      const a = this.members[i];
      if (!a.actor.group.visible) continue;
      for (let j = 0; j < i; ++j) {
        const b = this.members[j];
        if (!b.actor.group.visible) continue;
        const d = a.actor.worldPos.distanceToSquared(b.actor.worldPos);
        if (d >= 285 * 285) continue;
        const pull = (1 - MathUtils.smoothstep(d, 60 * 60, 285 * 285))
          * Math.sin(b.phase - a.phase);
        a.coupling += pull;
        b.coupling -= pull;
      }
    }
    for (const state of this.members) {
      const a = state.actor;
      state.phase = (state.phase + dt * (state.rate + 0.55 * Math.tanh(state.coupling))) % (2 * Math.PI);
      if (a.uniforms.uScRhythm) a.uniforms.uScRhythm.value = (0.5 + 0.5 * Math.cos(state.phase)) ** 3;
      if (!a.group.visible) {
        state.arrival = Infinity;
        state.motion.setScalar(0);
        state.recovery = 0;
        continue;
      }
      if (time >= state.arrival) {
        state.start = time;
        state.arrival = Infinity;
      }
      const age = time - state.start;
      a.uniforms.uScSignal.value = MathUtils.smoothstep(age, 0, 0.38)
        * (1 - MathUtils.smoothstep(age, 0.4, 2.4));

      // A distant beacon draws attention, but leave a clear corridor around
      // the probe. A close discharge overrides curiosity and takes time to fade.
      const target = this.direction.setScalar(0);
      if (probe) {
        this.delta.subVectors(probe, a.worldPos);
        const d = this.delta.length();
        const clearance = 0.68 * a.baseScale + 10;
        const attention = (MathUtils.smoothstep(d, clearance, clearance + 32) - 0.64)
          * (1 - MathUtils.smoothstep(d, 120, 295));
        target.addScaledVector(this.delta, attention / Math.max(1, d));
      }
      let threat = 0;
      if (bolts) for (const bolt of bolts) {
        this.delta.subVectors(a.worldPos, bolt.pos);
        const d = this.delta.length();
        const strength = Math.min(1, bolt.intensity) * (1 - MathUtils.smoothstep(d, 60, 330));
        if (strength > threat) {
          threat = strength;
          target.copy(this.delta).multiplyScalar(strength / Math.max(1, d));
        }
      }
      state.recovery = Math.max(threat, state.recovery * Math.exp(-dt * 1.28));
      state.motion.lerp(target, 1 - Math.exp(-dt * (threat > 0 ? 6 : 0.78)));
      const v = state.motion;
      const impulse = a.uniforms.uScImpulse.value;
      impulse.set(v.x, v.y, v.z, MathUtils.damp(impulse.w, state.recovery, 6, dt));
      a.worldPos.addScaledVector(v, a.baseScale * 0.16);
      a.group.position.copy(a.worldPos);
    }
  }
}
