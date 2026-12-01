import { Particle } from "../Particle";
import { Vector3 } from "../math/Vector3";
import type { VertexBinding } from "../deformation/LatticeDeformer";
import { XPBDConstraint } from "./XPBDConstraint";

/** Constrains one weighted material point, rather than independently pinning its particles. */
export class GrabConstraint extends XPBDConstraint {
  readonly binding: VertexBinding;
  private readonly lambda = new Vector3();
  private readonly target: Vector3;

  constructor(source: Particle | VertexBinding, target: Vector3, compliance: number = 0.0001) {
    super(compliance);
    const binding = source instanceof Particle ? { particles: [source], weights: [1] } : source;
    if (binding.particles.length === 0 || binding.particles.length !== binding.weights.length) {
      throw new Error("Grab binding must have matching, non-empty particles and weights");
    }
    const combined = new Map<Particle, number>();
    binding.particles.forEach((particle, index) => {
      const weight = binding.weights[index];
      if (!Number.isFinite(weight) || weight < 0) throw new Error("Grab weights must be finite and non-negative");
      if (weight > 0) combined.set(particle, (combined.get(particle) ?? 0) + weight);
    });
    const sum = [...combined.values()].reduce((total, weight) => total + weight, 0);
    if (!Number.isFinite(sum) || sum <= 0) throw new Error("Grab weights must have a positive finite sum");
    this.binding = { particles: [...combined.keys()], weights: [...combined.values()].map((weight) => weight / sum) };
    this.target = target.clone();
  }

  setTarget(target: Vector3): void { this.target.copy(target); }
  containsParticle(particle: Particle): boolean { return this.binding.particles.includes(particle); }
  beginStep(): void { this.lambda.set(0, 0, 0); }

  solve(deltaTime: number): void {
    const alpha = this.scaledCompliance(deltaTime);
    const { particles, weights } = this.binding;
    let x = 0, y = 0, z = 0, inverseMass = 0;
    for (let i = 0; i < particles.length; i++) {
      const particle = particles[i];
      const weight = weights[i];
      x += weight * particle.predictedPosition.x;
      y += weight * particle.predictedPosition.y;
      z += weight * particle.predictedPosition.z;
      inverseMass += weight * weight * particle.inverseMass;
    }
    if (inverseMass === 0) return;
    const denominator = inverseMass + alpha;
    const dx = (this.target.x - x - alpha * this.lambda.x) / denominator;
    const dy = (this.target.y - y - alpha * this.lambda.y) / denominator;
    const dz = (this.target.z - z - alpha * this.lambda.z) / denominator;
    this.lambda.x += dx;
    this.lambda.y += dy;
    this.lambda.z += dz;
    for (let i = 0; i < particles.length; i++) {
      const factor = weights[i] * particles[i].inverseMass;
      const position = particles[i].predictedPosition;
      position.x += factor * dx;
      position.y += factor * dy;
      position.z += factor * dz;
    }
  }
}
