import { Particle } from "../Particle";
import {
  Tetrahedron,
  type VolumeGradients,
} from "../math/Tetrahedron";
import type { Constraint } from "./Constraint";
import { Vector3 } from "../math/Vector3";

export class VolumeConstraint implements Constraint {
  public readonly particleA: Particle;
  public readonly particleB: Particle;
  public readonly particleC: Particle;
  public readonly particleD: Particle;

  public readonly restVolume: number;
  public readonly stiffness: number;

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
    stiffness: number = 1,
  ) {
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
    this.particleC = particleC;
    this.particleD = particleD;
    this.stiffness = stiffness;

    this.restVolume = Tetrahedron.calculateSignedVolume(
      particleA.position,
      particleB.position,
      particleC.position,
      particleD.position,
    );

    if (
      !Number.isFinite(this.restVolume) ||
      this.restVolume === 0
    ) {
      throw new Error(
        "Rest volume must be finite and non-zero",
      );
    }
  }

  containsParticle(particle: Particle): boolean {
    return (
      this.particleA === particle ||
      this.particleB === particle ||
      this.particleC === particle ||
      this.particleD === particle
    );
  }

  solve(): void {
    if (this.stiffness === 0) return;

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

    if (error === 0) return;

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

    const lambda =
      (-error * this.stiffness) / denominator;

    if (!Number.isFinite(lambda)) return;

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