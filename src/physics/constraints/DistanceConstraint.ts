import { Particle } from "../Particle";
import { XPBDConstraint } from "./XPBDConstraint";

export class DistanceConstraint extends XPBDConstraint {
  public readonly particleA: Particle;
  public readonly particleB: Particle;

  private _restLength: number;
  private lambda = 0;

  /**
   * Settable because a bond shortens as it matures, pulling the two surfaces
   * flush. Constraints built from the lattice keep the length they were made
   * with.
   */
  get restLength(): number {
    return this._restLength;
  }

  set restLength(value: number) {
    if (!Number.isFinite(value) || value < 0) {
      throw new Error("Rest length must be finite and non-negative");
    }
    this._restLength = value;
  }

  constructor(
    particleA: Particle,
    particleB: Particle,
    compliance: number = 0,
  ) {
    super(compliance);
    if (particleA === particleB) {
      throw new Error(
        "Constraint requires two different particles",
      );
    }

    this.particleA = particleA;
    this.particleB = particleB;

    const deltaX = particleB.position.x - particleA.position.x;
    const deltaY = particleB.position.y - particleA.position.y;
    const deltaZ = particleB.position.z - particleA.position.z;
    this._restLength = Math.sqrt(
      deltaX * deltaX + deltaY * deltaY + deltaZ * deltaZ,
    );
  }

  containsParticle(particle: Particle): boolean {
    return (
      this.particleA === particle ||
      this.particleB === particle
    );
  }

  beginStep(): void {
    this.lambda = 0;
  }

  solve(deltaTime: number): void {
    const alpha = this.scaledCompliance(deltaTime);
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

    // Scalar, not vector calls: the same arithmetic in the same order, but
    // this runs 726 times a jelly in every solver iteration.
    const deltaX = positionB.x - positionA.x;
    const deltaY = positionB.y - positionA.y;
    const deltaZ = positionB.z - positionA.z;

    const distance = Math.sqrt(
      deltaX * deltaX + deltaY * deltaY + deltaZ * deltaZ,
    );

    if (distance < 1e-8) {
      return;
    }

    const error = distance - this._restLength;

    const inverseDistance = 1 / distance;
    const directionX = deltaX * inverseDistance;
    const directionY = deltaY * inverseDistance;
    const directionZ = deltaZ * inverseDistance;

    const deltaLambda = (-error - alpha * this.lambda) / (totalInverseMass + alpha);
    this.lambda += deltaLambda;
    const correction = -deltaLambda;

    const correctionA = correction * wA;
    const correctionB = correction * wB;

    positionA.x += directionX * correctionA;
    positionA.y += directionY * correctionA;
    positionA.z += directionZ * correctionA;

    positionB.x -= directionX * correctionB;
    positionB.y -= directionY * correctionB;
    positionB.z -= directionZ * correctionB;

  }
}
