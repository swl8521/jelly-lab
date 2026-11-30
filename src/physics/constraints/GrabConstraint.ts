import type { Particle } from "../Particle";
import { Vector3 } from "../math/Vector3";
import type { Constraint } from "./Constraint";

export class GrabConstraint implements Constraint {
  public readonly particle: Particle;

  public readonly stiffness: number;

  private readonly target: Vector3;

  constructor(
    particle: Particle,
    target: Vector3,
    stiffness: number = 0.5,
  ) {
    if (
      !Number.isFinite(stiffness) ||
      stiffness < 0 ||
      stiffness > 1
    ) {
      throw new Error(
        "Stiffness must be between 0 and 1",
      );
    }

    this.particle = particle;
    this.target = target.clone();
    this.stiffness = stiffness;
  }

  setTarget(target: Vector3): void {
    this.target.copy(target);
  }

  containsParticle(particle: Particle): boolean {
    return this.particle === particle;
  }

  solve(): void {
    if (this.particle.isFixed) return;

    this.particle.predictedPosition.lerp(
      this.target,
      this.stiffness,
    );
  }
}