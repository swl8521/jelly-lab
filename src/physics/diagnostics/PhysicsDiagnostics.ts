import type { Particle } from "../Particle";
import { Vector3 } from "../math/Vector3";
import { DistanceConstraint } from "../constraints/DistanceConstraint";
import type { Constraint } from "../constraints/Constraint";
import { VolumeConstraint } from "../constraints/VolumeConstraint";
import { Tetrahedron } from "../math/Tetrahedron";

export interface PhysicsSnapshot {
  particleCount: number;
  dynamicParticleCount: number;
  totalMass: number;

  centerOfMass: Vector3;
  linearMomentum: Vector3;
  angularMomentum: Vector3;

  kineticEnergy: number;

  // Distance constraint diagnostics
  distanceConstraintCount: number;
  averageConstraintError: number;
  maxConstraintError: number;

  // Volume constraint diagnostics
  volumeConstraintCount: number;
  totalRestVolume: number;
  totalCurrentSignedVolume: number;
  averageRelativeVolumeError: number;
  maxRelativeVolumeError: number;
  invertedTetrahedronCount: number;
}

export class PhysicsDiagnostics {
  static calculateVolumeConstraintErrors(
    constraints: readonly Constraint[],
  ) {
    let volumeConstraintCount = 0;
    let totalRestVolume = 0;
    let totalCurrentSignedVolume = 0;
    let totalRelativeError = 0;
    let maxRelativeVolumeError = 0;
    let invertedTetrahedronCount = 0;

    for (const constraint of constraints) {
      if (!(constraint instanceof VolumeConstraint)) {
        continue;
      }

      const restVolume = constraint.restVolume;

      const currentVolume =
        Tetrahedron.calculateSignedVolume(
          constraint.particleA.position,
          constraint.particleB.position,
          constraint.particleC.position,
          constraint.particleD.position,
        );

      const relativeError =
        Math.abs(currentVolume - restVolume) /
        Math.abs(restVolume);

      volumeConstraintCount++;

      totalRestVolume += restVolume;
      totalCurrentSignedVolume += currentVolume;
      totalRelativeError += relativeError;

      maxRelativeVolumeError = Math.max(
        maxRelativeVolumeError,
        relativeError,
      );

      if (currentVolume * restVolume < 0) {
        invertedTetrahedronCount++;
      }
    }

    return {
      volumeConstraintCount,
      totalRestVolume,
      totalCurrentSignedVolume,
      averageRelativeVolumeError:
        volumeConstraintCount > 0
          ? totalRelativeError / volumeConstraintCount
          : 0,
      maxRelativeVolumeError,
      invertedTetrahedronCount,
    };
  }

  static calculateCenterOfMass(
    particles: readonly Particle[],
  ): Vector3 {
    const center = new Vector3();
    let totalMass = 0;

    for (const particle of particles) {
      if (particle.isFixed) continue;

      const mass = 1 / particle.inverseMass;

      center.x += particle.position.x * mass;
      center.y += particle.position.y * mass;
      center.z += particle.position.z * mass;

      totalMass += mass;
    }

    if (totalMass > 0) {
      center.multiplyScalar(1 / totalMass);
    }

    return center;
  }

  static calculateLinearMomentum(
    particles: readonly Particle[],
  ): Vector3 {
    const momentum = new Vector3();

    for (const particle of particles) {
      if (particle.isFixed) continue;

      const mass = 1 / particle.inverseMass;

      momentum.x += mass * particle.velocity.x;
      momentum.y += mass * particle.velocity.y;
      momentum.z += mass * particle.velocity.z;
    }

    return momentum;
  }

  static calculateAngularMomentum(
    particles: readonly Particle[],
    centerOfMass: Vector3 =
      PhysicsDiagnostics.calculateCenterOfMass(particles),
  ): Vector3 {
    const angularMomentum = new Vector3();

    for (const particle of particles) {
      if (particle.isFixed) continue;

      const mass = 1 / particle.inverseMass;

      const rx = particle.position.x - centerOfMass.x;
      const ry = particle.position.y - centerOfMass.y;
      const rz = particle.position.z - centerOfMass.z;

      const px = mass * particle.velocity.x;
      const py = mass * particle.velocity.y;
      const pz = mass * particle.velocity.z;

      angularMomentum.x += ry * pz - rz * py;
      angularMomentum.y += rz * px - rx * pz;
      angularMomentum.z += rx * py - ry * px;
    }

    return angularMomentum;
  }

  static calculateKineticEnergy(
    particles: readonly Particle[],
  ): number {
    let energy = 0;

    for (const particle of particles) {
      if (particle.isFixed) continue;

      const mass = 1 / particle.inverseMass;

      energy +=
        0.5 * mass * particle.velocity.lengthSquared();
    }

    return energy;
  }

  static calculateConstraintErrors(
    constraints: readonly Constraint[],
  ): {
    count: number;
    average: number;
    max: number;
  } {
    let count = 0;
    let totalError = 0;
    let maxError = 0;

    const direction = new Vector3();

    for (const constraint of constraints) {
      if (!(constraint instanceof DistanceConstraint)) {
        continue;
      }

      const distance = direction
        .copy(constraint.particleB.position)
        .sub(constraint.particleA.position)
        .length();

      const error = Math.abs(
        distance - constraint.restLength,
      );

      totalError += error;
      maxError = Math.max(maxError, error);

      count++;
    }

    return {
      count,
      average: count > 0 ? totalError / count : 0,
      max: maxError,
    };
  }

  static capture(
    particles: readonly Particle[],
    constraints: readonly Constraint[],
  ): PhysicsSnapshot {
    let totalMass = 0;
    let dynamicParticleCount = 0;

    for (const particle of particles) {
      if (particle.isFixed) continue;

      totalMass += 1 / particle.inverseMass;
      dynamicParticleCount++;
    }

    const centerOfMass =
      this.calculateCenterOfMass(particles);

    const constraintErrors =
      this.calculateConstraintErrors(constraints);

    const volumeErrors =
      this.calculateVolumeConstraintErrors(constraints);

    return {
      particleCount: particles.length,
      dynamicParticleCount,
      totalMass,

      centerOfMass,

      linearMomentum:
        this.calculateLinearMomentum(particles),

      angularMomentum:
        this.calculateAngularMomentum(
          particles,
          centerOfMass,
        ),

      kineticEnergy:
        this.calculateKineticEnergy(particles),

      distanceConstraintCount: constraintErrors.count,
      averageConstraintError: constraintErrors.average,
      maxConstraintError: constraintErrors.max,
      ...volumeErrors,
    };
  }

  static calculatePredictedAngularMomentum(
    particles: readonly Particle[],
    deltaTime: number,
  ): Vector3 {
    if (
      !Number.isFinite(deltaTime) ||
      deltaTime <= 0
    ) {
      throw new Error(
        "Delta time must be a finite positive number",
      );
    }

    const centerOfMass = new Vector3();
    let totalMass = 0;

    for (const particle of particles) {
      if (particle.isFixed) continue;

      const mass = 1 / particle.inverseMass;

      centerOfMass.x +=
        particle.predictedPosition.x * mass;

      centerOfMass.y +=
        particle.predictedPosition.y * mass;

      centerOfMass.z +=
        particle.predictedPosition.z * mass;

      totalMass += mass;
    }

    if (totalMass > 0) {
      centerOfMass.multiplyScalar(1 / totalMass);
    }

    const angularMomentum = new Vector3();

    for (const particle of particles) {
      if (particle.isFixed) continue;

      const mass = 1 / particle.inverseMass;

      const rx =
        particle.predictedPosition.x - centerOfMass.x;

      const ry =
        particle.predictedPosition.y - centerOfMass.y;

      const rz =
        particle.predictedPosition.z - centerOfMass.z;

      const vx =
        (particle.predictedPosition.x -
          particle.position.x) / deltaTime;

      const vy =
        (particle.predictedPosition.y -
          particle.position.y) / deltaTime;

      const vz =
        (particle.predictedPosition.z -
          particle.position.z) / deltaTime;

      const px = mass * vx;
      const py = mass * vy;
      const pz = mass * vz;

      angularMomentum.x += ry * pz - rz * py;
      angularMomentum.y += rz * px - rx * pz;
      angularMomentum.z += rx * py - ry * px;
    }

    return angularMomentum;
  }
}