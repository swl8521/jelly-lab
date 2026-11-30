import { Particle } from "../Particle";
import { Vector3 } from "../math/Vector3";
import type { Constraint } from "./Constraint";

export class DistanceConstraint implements Constraint {
  public readonly particleA: Particle;
  public readonly particleB: Particle;

  public readonly restLength: number;
  public readonly stiffness: number;

  private readonly direction = new Vector3();

  constructor(
    particleA: Particle,
    particleB: Particle,
    stiffness: number = 1,
  ) {
    if (particleA === particleB) {
      throw new Error(
        "Constraint requires two different particles",
      );
    }

    if (
      !Number.isFinite(stiffness) ||
      stiffness < 0 ||
      stiffness > 1
    ) {
      throw new Error(
        "Stiffness must be between 0 and 1",
      );
    }

    this.particleA = particleA;
    this.particleB = particleB;
    this.stiffness = stiffness;

    this.restLength = this.direction
      .copy(particleB.position)
      .sub(particleA.position)
      .length();
  }

  containsParticle(particle: Particle): boolean {
    return (
      this.particleA === particle ||
      this.particleB === particle
    );
  }

  solve(): void {
    const wA = this.particleA.inverseMass;
    const wB = this.particleB.inverseMass;

    const totalInverseMass = wA + wB;

    if (totalInverseMass === 0) {
      return;
    }

    const positionA =
      this.particleA.predictedPosition;

    const positionB =
      this.particleB.predictedPosition;

    this.direction
      .copy(positionB)
      .sub(positionA);

    const distance = this.direction.length();

    if (distance < 1e-8) {
      return;
    }

    const error = distance - this.restLength;

    this.direction.multiplyScalar(1 / distance);

    const correction =
      (error * this.stiffness) / totalInverseMass;

    const correctionA = correction * wA;
    const correctionB = correction * wB;

    positionA.x += this.direction.x * correctionA;
    positionA.y += this.direction.y * correctionA;
    positionA.z += this.direction.z * correctionA;

    positionB.x -= this.direction.x * correctionB;
    positionB.y -= this.direction.y * correctionB;
    positionB.z -= this.direction.z * correctionB;
  }
}