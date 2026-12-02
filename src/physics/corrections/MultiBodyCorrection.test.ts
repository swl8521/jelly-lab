import { describe, expect, it } from "vitest";
import { PhysicsWorld } from "../PhysicsWorld";
import type { Particle } from "../Particle";
import { ParticleLattice } from "../ParticleLattice";
import { Vector3 } from "../math/Vector3";
import { LatticeConstraintBuilder } from "../constraints/LatticeConstraintBuilder";
import { PhysicsDiagnostics } from "../diagnostics/PhysicsDiagnostics";

const DELTA_TIME = 1 / 60;
const STEPS = 120;
const SPIN = 4;

/** Adds one jelly-sized lattice as its own body and returns its particles. */
function addJelly(world: PhysicsWorld, bodyId: string, centerX: number) {
  const lattice = new ParticleLattice(4, 1, new Vector3(centerX, 3, 0));

  world.addBody(bodyId, lattice.getParticles());

  for (const constraint of [
    ...LatticeConstraintBuilder.createStructuralConstraints(lattice, 0),
    ...LatticeConstraintBuilder.createShearConstraints(lattice, 0),
  ]) {
    world.addConstraint(constraint);
  }

  return lattice.getParticles();
}

/** Spins the body about the Y axis through its own center of mass. */
function spinAboutY(particles: readonly Particle[], omega: number): void {
  const center = PhysicsDiagnostics.calculateCenterOfMass(particles);

  for (const particle of particles) {
    const rx = particle.position.x - center.x;
    const rz = particle.position.z - center.z;

    particle.velocity.x = omega * rz;
    particle.velocity.z = -omega * rx;
  }
}

function createWorld(): PhysicsWorld {
  const world = new PhysicsWorld();

  world.solverIterations = 5;
  world.angularMomentumCorrectionEnabled = true;
  // The floor would add an external torque; this test isolates the correction.
  world.floorCollisionEnabled = false;

  return world;
}

describe("angular momentum correction with several bodies", () => {
  it("should leave a resting body untouched while another body spins", () => {
    const world = createWorld();
    const spinning = addJelly(world, "spinning", 2);
    const resting = addJelly(world, "resting", -2);

    spinAboutY(spinning, SPIN);

    for (let i = 0; i < STEPS; i++) {
      world.step(DELTA_TIME);
    }

    // Gravity alone must not give the resting body any horizontal motion.
    for (const particle of resting) {
      expect(particle.velocity.x).toBeCloseTo(0, 10);
      expect(particle.velocity.z).toBeCloseTo(0, 10);
    }

    expect(
      PhysicsDiagnostics.calculateAngularMomentum(resting).y,
    ).toBeCloseTo(0, 10);
  });

  it("should still preserve the spinning body's own angular momentum", () => {
    const world = createWorld();
    const spinning = addJelly(world, "spinning", 2);
    addJelly(world, "resting", -2);

    spinAboutY(spinning, SPIN);

    const initial =
      PhysicsDiagnostics.calculateAngularMomentum(spinning).y;

    for (let i = 0; i < STEPS; i++) {
      world.step(DELTA_TIME);
    }

    expect(
      PhysicsDiagnostics.calculateAngularMomentum(spinning).y,
    ).toBeCloseTo(initial, 6);
  });

  it("should couple the two lattices when they share one body id", () => {
    // Documents why the correction is scoped per body: one shared body makes
    // the solver drift of one lattice move the other one.
    const world = createWorld();
    const spinning = addJelly(world, "shared", 2);
    const resting = addJelly(world, "shared", -2);

    spinAboutY(spinning, SPIN);

    for (let i = 0; i < STEPS; i++) {
      world.step(DELTA_TIME);
    }

    const disturbed = resting.some(
      (particle) =>
        Math.abs(particle.velocity.x) > 1e-6 ||
        Math.abs(particle.velocity.z) > 1e-6,
    );

    expect(world.bodyCount).toBe(1);
    expect(disturbed).toBe(true);
  });
});
