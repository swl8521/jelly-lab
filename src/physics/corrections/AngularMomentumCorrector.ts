import type { Particle } from "../Particle";
import { Vector3 } from "../math/Vector3";
import { PhysicsDiagnostics } from "../diagnostics/PhysicsDiagnostics";

export class AngularMomentumCorrector {
  private static readonly EPSILON = 1e-12;

  static calculateMomentOfInertiaY(
    particles: readonly Particle[],
    centerOfMass: Vector3 =
      PhysicsDiagnostics.calculateCenterOfMass(particles),
  ): number {
    let inertia = 0;

    for (const particle of particles) {
      if (particle.isFixed) continue;

      const mass = 1 / particle.inverseMass;

      const rx =
        particle.position.x - centerOfMass.x;

      const rz =
        particle.position.z - centerOfMass.z;

      inertia += mass * (rx * rx + rz * rz);
    }

    return inertia;
  }

  static correctY(
    particles: readonly Particle[],
    targetAngularMomentumY: number,
  ): void {
    if (!Number.isFinite(targetAngularMomentumY)) {
      throw new Error(
        "Target angular momentum must be finite",
      );
    }

    // 고정 입자가 포함된 시스템은 아직 지원하지 않음
    if (particles.some((particle) => particle.isFixed)) {
      return;
    }

    const centerOfMass =
      PhysicsDiagnostics.calculateCenterOfMass(particles);

    const currentAngularMomentum =
      PhysicsDiagnostics.calculateAngularMomentum(
        particles,
        centerOfMass,
      );

    const difference =
      targetAngularMomentumY -
      currentAngularMomentum.y;

    if (Math.abs(difference) <= this.EPSILON) {
      return;
    }

    const inertia =
      this.calculateMomentOfInertiaY(
        particles,
        centerOfMass,
      );

    if (inertia <= this.EPSILON) {
      return;
    }

    const deltaOmega = difference / inertia;

    for (const particle of particles) {
      const rx =
        particle.position.x - centerOfMass.x;

      const rz =
        particle.position.z - centerOfMass.z;

      particle.velocity.x += deltaOmega * rz;
      particle.velocity.z -= deltaOmega * rx;
    }
  }
}