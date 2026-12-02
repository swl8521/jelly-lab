import { Particle } from "../Particle";
import { Vector3 } from "../math/Vector3";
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

  private readonly direction = new Vector3();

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

    this._restLength = this.direction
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

    this.direction
      .copy(positionB)
      .sub(positionA);

    const distance = this.direction.length();

    if (distance < 1e-8) {
      return;
    }

    const error = distance - this.restLength;

    this.direction.multiplyScalar(1 / distance);

    const deltaLambda = (-error - alpha * this.lambda) / (totalInverseMass + alpha);
    this.lambda += deltaLambda;
    const correction = -deltaLambda;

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
