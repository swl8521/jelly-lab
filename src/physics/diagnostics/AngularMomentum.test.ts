import { describe, expect, it } from "vitest";
import { PhysicsWorld } from "../PhysicsWorld";
import { ParticleLattice } from "../ParticleLattice";
import { Vector3 } from "../math/Vector3";
import { LatticeConstraintBuilder } from "../constraints/LatticeConstraintBuilder";
import { PhysicsDiagnostics } from "./PhysicsDiagnostics";

const DELTA_TIME = 1 / 60;
const ANGULAR_TOLERANCE = 1e-6;

function createWorld(
  floorCollisionEnabled: boolean = true,
  angularMomentumCorrectionEnabled: boolean = true,
  bendingEnabled: boolean = false,
): PhysicsWorld {
  const world = new PhysicsWorld();

  world.floorCollisionEnabled = floorCollisionEnabled;
  world.floorHeight = 0;
  world.solverIterations = 5;

  world.angularMomentumCorrectionEnabled =
    angularMomentumCorrectionEnabled;

  const lattice = new ParticleLattice(
    4,
    1,
    new Vector3(2, 3, 0),
  );

  for (const particle of lattice.getParticles()) {
    world.addParticle(particle);
  }

  const structuralConstraints =
    LatticeConstraintBuilder.createStructuralConstraints(
      lattice,
      0,
    );

  const shearConstraints =
    LatticeConstraintBuilder.createShearConstraints(
      lattice,
      0,
    );

  for (const constraint of [
    ...structuralConstraints,
    ...shearConstraints,
  ]) {
    world.addConstraint(constraint);
  }

  if (bendingEnabled) {
    const bendingConstraints =
      LatticeConstraintBuilder.createBendingConstraints(
        lattice,
        0,
      );

    for (const constraint of bendingConstraints) {
      world.addConstraint(constraint);
    }
  }

  return world;
}


function simulate(
  world: PhysicsWorld,
  steps: number,
): void {
  for (let i = 0; i < steps; i++) {
    world.step(DELTA_TIME);
  }
}

function capture(world: PhysicsWorld) {
  return PhysicsDiagnostics.capture(
    world.getParticles(),
    world.getConstraints(),
  );
}

describe("Angular Momentum Conservation", () => {
  it("should initialize the expected simulation", () => {
    const world = createWorld();
    const snapshot = capture(world);

    expect(world.particleCount).toBe(64);
    expect(world.constraintCount).toBe(468);

    expect(snapshot.centerOfMass.x).toBeCloseTo(2);
    expect(snapshot.centerOfMass.y).toBeCloseTo(3);
    expect(snapshot.centerOfMass.z).toBeCloseTo(0);

    expect(snapshot.angularMomentum.x).toBeCloseTo(0);
    expect(snapshot.angularMomentum.y).toBeCloseTo(0);
    expect(snapshot.angularMomentum.z).toBeCloseTo(0);

    expect(snapshot.kineticEnergy).toBe(0);
  }, 15000);

  it("should preserve Y angular momentum during free fall", () => {
    const world = createWorld(false);

    simulate(world, 120);

    const snapshot = capture(world);

    expect(
      Math.abs(snapshot.angularMomentum.y),
    ).toBeLessThan(ANGULAR_TOLERANCE);
  }, 15000);

  it("should preserve Y angular momentum before floor contact", () => {
    const world = createWorld();

    simulate(world, 42);

    const snapshot = capture(world);

    expect(
      Math.abs(snapshot.angularMomentum.y),
    ).toBeLessThan(ANGULAR_TOLERANCE);
  }, 15000);

  it("should preserve Y angular momentum during floor impact", () => {
    const world = createWorld();

    simulate(world, 42);

    const before = capture(world);

    simulate(world, 1);

    const after = capture(world);

    const difference =
      after.angularMomentum.y -
      before.angularMomentum.y;

    expect(
      Math.abs(difference),
    ).toBeLessThan(ANGULAR_TOLERANCE);
  }, 15000);

  it("should preserve Y angular momentum over 30 seconds", () => {
    const world = createWorld();

    const before = capture(world);

    simulate(world, 1800);

    const after = capture(world);

    expect(
      Math.abs(
        after.angularMomentum.y -
        before.angularMomentum.y,
      ),
    ).toBeLessThan(ANGULAR_TOLERANCE);
  }, 15000);

  it("should not accumulate Y angular momentum after settling", () => {
    const world = createWorld();

    // 초기 낙하 및 충돌 구간
    simulate(world, 120);

    const before = capture(world);

    // 나머지 28초
    simulate(world, 1680);

    const after = capture(world);

    const difference =
      after.angularMomentum.y -
      before.angularMomentum.y;

    expect(
      Math.abs(difference),
    ).toBeLessThan(ANGULAR_TOLERANCE);
  }, 15000);

  it("should settle to negligible kinetic energy", () => {
    const world = createWorld();

    simulate(world, 1800);

    const snapshot = capture(world);

    expect(snapshot.kineticEnergy).toBeLessThan(1e-10);
  }, 15000);

  it("should maintain stable particle positions after settling", () => {
    const world = createWorld();

    simulate(world, 120);

    const particles = world.getParticles();

    const initialPositions = particles.map(
      (particle) => particle.position.clone(),
    );

    let maxDisplacement = 0;

    for (let step = 0; step < 1680; step++) {
      world.step(DELTA_TIME);

      for (let i = 0; i < particles.length; i++) {
        const displacement = particles[i].position
          .clone()
          .sub(initialPositions[i])
          .length();

        maxDisplacement = Math.max(
          maxDisplacement,
          displacement,
        );
      }
    }

    expect(maxDisplacement).toBeLessThan(1e-3);
  }, 15000);

  it("should preserve non-zero initial Y angular momentum", () => {
    const world = createWorld();

    const particles = world.getParticles();

    const centerOfMass =
      PhysicsDiagnostics.calculateCenterOfMass(particles);

    const angularVelocity = 1;

    for (const particle of particles) {
      const rx =
        particle.position.x - centerOfMass.x;

      const rz =
        particle.position.z - centerOfMass.z;

      particle.velocity.set(
        angularVelocity * rz,
        0,
        -angularVelocity * rx,
      );
    }

    const before = capture(world);

    // 이론적인 초기 각운동량
    expect(before.angularMomentum.y)
      .toBeCloseTo(160 / 9, 10);

    let maxAngularError = 0;

    for (let i = 0; i < 1800; i++) {
      world.step(DELTA_TIME);

      const current =
        PhysicsDiagnostics.calculateAngularMomentum(
          particles,
        );

      maxAngularError = Math.max(
        maxAngularError,
        Math.abs(
          current.y - before.angularMomentum.y,
        ),
      );
    }

    const after = capture(world);

    expect(maxAngularError)
      .toBeLessThan(ANGULAR_TOLERANCE);

    expect(after.kineticEnergy).toBeGreaterThan(1);
  }, 15000);

  it("should allow angular momentum correction to be disabled", () => {
    const world = createWorld(true, false);

    simulate(world, 1800);

    const snapshot = capture(world);

    expect(
      Math.abs(snapshot.angularMomentum.y),
    ).toBeGreaterThan(ANGULAR_TOLERANCE);
  }, 15000);
});

describe("Bending Constraint Integration", () => {
  it("should initialize the expected constraints", () => {
    const world = createWorld(true, true, true);

    expect(world.particleCount).toBe(64);
    expect(world.constraintCount).toBe(564);
  }, 15000);

  it("should preserve Y angular momentum over 30 seconds", () => {
    const world = createWorld(true, true, true);

    const before = capture(world);

    simulate(world, 1800);

    const after = capture(world);

    expect(
      Math.abs(
        after.angularMomentum.y -
        before.angularMomentum.y,
      ),
    ).toBeLessThan(ANGULAR_TOLERANCE);
  }, 15000);

  it("should settle to negligible kinetic energy", () => {
    const world = createWorld(true, true, true);

    simulate(world, 1800);

    expect(capture(world).kineticEnergy)
      .toBeLessThan(1e-10);
  }, 15000);

  it("should maintain stable particle positions after settling", () => {
    const world = createWorld(true, true, true);

    simulate(world, 120);

    const particles = world.getParticles();

    const initialPositions = particles.map(
      (particle) => particle.position.clone(),
    );

    let maxDisplacement = 0;

    for (let step = 0; step < 1680; step++) {
      world.step(DELTA_TIME);

      for (let i = 0; i < particles.length; i++) {
        const displacement = particles[i].position
          .clone()
          .sub(initialPositions[i])
          .length();

        maxDisplacement = Math.max(
          maxDisplacement,
          displacement,
        );
      }
    }

    expect(maxDisplacement).toBeLessThan(1e-3);
  }, 15000);

  it("should preserve non-zero initial Y angular momentum", () => {
    const world = createWorld(true, true, true);

    const particles = world.getParticles();

    const centerOfMass =
      PhysicsDiagnostics.calculateCenterOfMass(particles);

    const angularVelocity = 1;

    for (const particle of particles) {
      const rx =
        particle.position.x - centerOfMass.x;

      const rz =
        particle.position.z - centerOfMass.z;

      particle.velocity.set(
        angularVelocity * rz,
        0,
        -angularVelocity * rx,
      );
    }

    const before = capture(world);

    expect(before.angularMomentum.y)
      .toBeCloseTo(160 / 9, 10);

    let maxAngularError = 0;

    for (let i = 0; i < 1800; i++) {
      world.step(DELTA_TIME);

      const current =
        PhysicsDiagnostics.calculateAngularMomentum(
          particles,
        );

      maxAngularError = Math.max(
        maxAngularError,
        Math.abs(
          current.y - before.angularMomentum.y,
        ),
      );
    }

    const after = capture(world);

    expect(maxAngularError)
      .toBeLessThan(ANGULAR_TOLERANCE);

    expect(after.kineticEnergy)
      .toBeGreaterThan(1);
  }, 15000);
});
