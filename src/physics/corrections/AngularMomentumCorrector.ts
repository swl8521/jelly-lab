import type { Particle } from "../Particle";
import { Vector3 } from "../math/Vector3";
import { PhysicsDiagnostics } from "../diagnostics/PhysicsDiagnostics";

export class AngularMomentumCorrector {
  private static readonly EPSILON = 1e-12;

  /** The axis the flat world corrects about. */
  private static readonly UP = new Vector3(0, 1, 0);

  /**
   * The moment of inertia about an axis through the centre of mass.
   *
   * The distance that counts is the one from the axis, not from the centre:
   * the part of `r` along the axis contributes nothing to turning about it.
   */
  static calculateMomentOfInertiaAbout(
    particles: readonly Particle[],
    axis: Vector3,
    centerOfMass: Vector3 =
      PhysicsDiagnostics.calculateCenterOfMass(particles),
  ): number {
    const n = axis.clone().normalize();
    let inertia = 0;

    for (const particle of particles) {
      if (particle.isFixed) continue;

      const mass = 1 / particle.inverseMass;

      const rx = particle.position.x - centerOfMass.x;
      const ry = particle.position.y - centerOfMass.y;
      const rz = particle.position.z - centerOfMass.z;

      // |r|² minus the part along the axis is the squared distance from it.
      const along = rx * n.x + ry * n.y + rz * n.z;

      inertia += mass * (rx * rx + ry * ry + rz * rz - along * along);
    }

    return inertia;
  }

  static calculateMomentOfInertiaY(
    particles: readonly Particle[],
    centerOfMass: Vector3 =
      PhysicsDiagnostics.calculateCenterOfMass(particles),
  ): number {
    return this.calculateMomentOfInertiaAbout(
      particles,
      AngularMomentumCorrector.UP,
      centerOfMass,
    );
  }

  /**
   * Turns the body back to the angular momentum it had about `axis`, by adding
   * the rigid rotation that makes up the difference.
   *
   * On a sphere the axis a body is corrected about is its own up - the
   * direction from the planet's centre to the body - so it is not the same
   * axis from one place to another. The caller passes the axis in, and must
   * pass the same one it measured the target with: a target about one axis
   * compared against the momentum about another is comparing two different
   * numbers.
   */
  static correctAbout(
    particles: readonly Particle[],
    axis: Vector3,
    targetAngularMomentum: number,
  ): void {
    if (!Number.isFinite(targetAngularMomentum)) {
      throw new Error(
        "Target angular momentum must be finite",
      );
    }

    // 고정 입자가 포함된 시스템은 아직 지원하지 않음
    if (particles.some((particle) => particle.isFixed)) {
      return;
    }

    const n = axis.clone();
    if (n.lengthSquared() <= this.EPSILON) return;
    n.normalize();

    const centerOfMass =
      PhysicsDiagnostics.calculateCenterOfMass(particles);

    const current =
      PhysicsDiagnostics.calculateAngularMomentum(
        particles,
        centerOfMass,
      );

    const difference =
      targetAngularMomentum - current.dot(n);

    if (Math.abs(difference) <= this.EPSILON) {
      return;
    }

    const inertia =
      this.calculateMomentOfInertiaAbout(particles, n, centerOfMass);

    if (inertia <= this.EPSILON) {
      return;
    }

    const deltaOmega = difference / inertia;

    for (const particle of particles) {
      const rx = particle.position.x - centerOfMass.x;
      const ry = particle.position.y - centerOfMass.y;
      const rz = particle.position.z - centerOfMass.z;

      // The velocity of a rigid rotation at deltaOmega about n is
      // deltaOmega * (n x r). With n = +y that is (rz, 0, -rx), which is what
      // the flat world has always added.
      particle.velocity.x += deltaOmega * (n.y * rz - n.z * ry);
      particle.velocity.y += deltaOmega * (n.z * rx - n.x * rz);
      particle.velocity.z += deltaOmega * (n.x * ry - n.y * rx);
    }
  }

  static correctY(
    particles: readonly Particle[],
    targetAngularMomentumY: number,
  ): void {
    this.correctAbout(
      particles,
      AngularMomentumCorrector.UP,
      targetAngularMomentumY,
    );
  }
}
