import { Particle } from "../Particle";
import {
  Tetrahedron,
  type VolumeGradients,
} from "../math/Tetrahedron";
import { XPBDConstraint } from "./XPBDConstraint";
import { Vector3 } from "../math/Vector3";

export class VolumeConstraint extends XPBDConstraint {
  public readonly particleA: Particle;
  public readonly particleB: Particle;
  public readonly particleC: Particle;
  public readonly particleD: Particle;

  private _restVolume: number;
  private lambda = 0;

  private static readonly EPSILON = 1e-12;
  private readonly tempVector = new Vector3();

  private readonly gradients: VolumeGradients = {
    a: new Vector3(),
    b: new Vector3(),
    c: new Vector3(),
    d: new Vector3(),
  };

  constructor(
    particleA: Particle,
    particleB: Particle,
    particleC: Particle,
    particleD: Particle,
    compliance: number = 0,
  ) {
    super(compliance);
    const particles = [
      particleA,
      particleB,
      particleC,
      particleD,
    ];

    if (new Set(particles).size !== 4) {
      throw new Error(
        "Volume constraint requires four different particles",
      );
    }

    this.particleA = particleA;
    this.particleB = particleB;
    this.particleC = particleC;
    this.particleD = particleD;

    this._restVolume = Tetrahedron.calculateSignedVolume(
      particleA.position,
      particleB.position,
      particleC.position,
      particleD.position,
    );

    if (
      !Number.isFinite(this._restVolume) ||
      this._restVolume === 0
    ) {
      throw new Error(
        "Rest volume must be finite and non-zero",
      );
    }
  }

  /**
   * Settable because a jelly that absorbs something grows: the shape it is
   * trying to hold gets bigger. Zero has no sign, so the solver would not
   * know which way to push the tetrahedron.
   */
  get restVolume(): number {
    return this._restVolume;
  }

  set restVolume(value: number) {
    if (!Number.isFinite(value) || value === 0) {
      throw new Error("Rest volume must be finite and non-zero");
    }
    this._restVolume = value;
  }

  containsParticle(particle: Particle): boolean {
    return (
      this.particleA === particle ||
      this.particleB === particle ||
      this.particleC === particle ||
      this.particleD === particle
    );
  }

  beginStep(): void {
    this.lambda = 0;
  }

  solve(deltaTime: number): void {
    const alpha = this.scaledCompliance(deltaTime);

    const wA = this.particleA.inverseMass;
    const wB = this.particleB.inverseMass;
    const wC = this.particleC.inverseMass;
    const wD = this.particleD.inverseMass;

    if (wA + wB + wC + wD === 0) return;

    const a = this.particleA.predictedPosition;
    const b = this.particleB.predictedPosition;
    const c = this.particleC.predictedPosition;
    const d = this.particleD.predictedPosition;

    const gradients = this.gradients;

    const volume = Tetrahedron.calculateVolumeAndGradients(
      a, b, c, d, gradients,
    );

    const error = volume - this.restVolume;

    const denominator =
      wA * gradients.a.lengthSquared() +
      wB * gradients.b.lengthSquared() +
      wC * gradients.c.lengthSquared() +
      wD * gradients.d.lengthSquared();

    if (
      !Number.isFinite(denominator) ||
      denominator <= VolumeConstraint.EPSILON
    ) {
      return;
    }

    const lambda = (-error - alpha * this.lambda) / (denominator + alpha);

    if (!Number.isFinite(lambda)) return;
    this.lambda += lambda;

    a.add(
      this.tempVector.copy(gradients.a)
        .multiplyScalar(lambda * wA),
    );

    b.add(
      this.tempVector.copy(gradients.b)
        .multiplyScalar(lambda * wB),
    );

    c.add(
      this.tempVector.copy(gradients.c)
        .multiplyScalar(lambda * wC),
    );

    d.add(
      this.tempVector.copy(gradients.d)
        .multiplyScalar(lambda * wD),
    );
  }
}
