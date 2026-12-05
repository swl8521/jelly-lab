import { describe, expect, it } from "vitest";
import {
  DEMO_JELLY_VOLUME, JELLY_ROUNDNESS, createDemoSimulation,
} from "./createDemoSimulation";
import { towardsBall } from "./ParticleLattice";
import { PhysicsDiagnostics } from "./diagnostics/PhysicsDiagnostics";
import { GrabConstraint } from "./constraints/GrabConstraint";
import { Vector3 } from "./math/Vector3";
import { materialPresets, type MaterialPreset } from "./materialPresets";
import { LatticeDeformer } from "./deformation/LatticeDeformer";

/** The volume of the body the demo builds: see `DEMO_JELLY_VOLUME`. */
const BODY_VOLUME = DEMO_JELLY_VOLUME;

/**
 * Where the lowest corner of a resting jelly is, three units up.
 *
 * Not 2.5 any more: the lattice's corners are pulled in towards the ball
 * it fits inside, so the corner sits above the face it used to be level
 * with. The faces are still where they were.
 */
const CORNER_Y = 3 + towardsBall(-0.5, -0.5, -0.5, JELLY_ROUNDNESS).y;

describe("Demo simulation integration", () => {
  it("includes the demo's bending and volume constraints with its XPBD material", () => {
    const { world, lattice, timestep, constraints } = createDemoSimulation();
    expect(world.particleCount).toBe(64);
    expect(world.getParticles()).toEqual(lattice.getParticles());
    expect(world.constraintCount).toBe(726);
    expect(constraints.structural).toHaveLength(144);
    expect(constraints.shear).toHaveLength(324);
    expect(constraints.bending).toHaveLength(96);
    expect(constraints.volume).toHaveLength(162);
    for (const [group, compliance] of [
      [constraints.structural, 0.001],
      [constraints.shear, 0.002],
      [constraints.bending, 0.01],
      [constraints.volume, 0],
    ] as const) {
      expect(group.every((constraint) => constraint.compliance === compliance)).toBe(true);
    }
    expect(world.floorCollisionEnabled).toBe(true);
    expect(world.floorHeight).toBe(0);
    expect(world.solverIterations).toBe(5);
    expect(world.angularMomentumCorrectionEnabled).toBe(true);
    expect(timestep.fixedDeltaTime).toBe(1 / 60);
    const snapshot = PhysicsDiagnostics.capture(world.getParticles(), world.getConstraints());
    expect(snapshot.centerOfMass.x).toBeCloseTo(2);
    expect(snapshot.centerOfMass.y).toBeCloseTo(3);
    expect(snapshot.centerOfMass.z).toBeCloseTo(0);
    // A unit cube with its corners taken off: `JELLY_ROUNDNESS` of the way
    // to the ball that fits in it. The faces are where they were, so the
    // jelly is still a unit across, and what it loses is the corners.
    expect(snapshot.totalRestVolume).toBeCloseTo(BODY_VOLUME, 3);
  });

  it("creates independent worlds for resets and comparisons", () => {
    const first = createDemoSimulation();
    const second = createDemoSimulation();
    first.world.step(first.timestep.fixedDeltaTime);
    expect(second.lattice.getParticle(0, 0, 0).position.y).toBe(CORNER_Y);
    first.world.clear();
    expect(second.world.particleCount).toBe(64);
    expect(second.world.constraintCount).toBe(726);
  });

  it.each(Object.keys(materialPresets) as MaterialPreset[])("preserves stability through a 30-second %s drop", (preset) => {
    const { world, timestep } = createDemoSimulation(preset);
    let maxFreefallAngularMomentumY = 0;
    let touchedFloor = false;
    let allFinite = true;
    let minHeight = Infinity;
    let maxInversions = 0;
    for (let step = 0; step < 1800; step++) {
      timestep.update(timestep.fixedDeltaTime, (dt) => world.step(dt));
      const snapshot = PhysicsDiagnostics.capture(world.getParticles(), world.getConstraints());
      if (step < 42) maxFreefallAngularMomentumY = Math.max(maxFreefallAngularMomentumY, Math.abs(snapshot.angularMomentum.y));
      maxInversions = Math.max(maxInversions, snapshot.invertedTetrahedronCount);
      allFinite &&= Number.isFinite(snapshot.kineticEnergy)
        && Number.isFinite(snapshot.maxRelativeVolumeError);
      for (const particle of world.getParticles()) {
        allFinite &&= Number.isFinite(particle.position.x)
          && Number.isFinite(particle.position.y)
          && Number.isFinite(particle.position.z);
        minHeight = Math.min(minHeight, particle.position.y);
        if (particle.position.y === world.floorHeight) touchedFloor = true;
      }
    }
    expect(touchedFloor).toBe(true);
    expect(allFinite).toBe(true);
    expect(minHeight).toBeGreaterThanOrEqual(world.floorHeight);
    expect(maxFreefallAngularMomentumY).toBeLessThan(1e-6);
    expect(PhysicsDiagnostics.calculateKineticEnergy(world.getParticles())).toBeLessThan(1e-6);
    expect(maxInversions).toBe(0);
  }, 15000);

  it.each(Object.keys(materialPresets) as MaterialPreset[])("remains stable when lifting and releasing the %s material", (preset) => {
    const { world, lattice, timestep } = createDemoSimulation(preset);
    const dt = timestep.fixedDeltaTime;
    for (let step = 0; step < 600; step++) world.step(dt);
    const deformer = new LatticeDeformer(lattice);
    const binding = deformer.createBinding(0.5, 1, 0.5);
    const origin = deformer.evaluateBinding(binding, new Vector3());
    const target = new Vector3();
    const grab = new GrabConstraint(binding, origin);
    world.addConstraint(grab);
    world.angularMomentumCorrectionEnabled = false;
    let maxInversions = 0;
    let allFinite = true;
    const inspect = () => {
      const snapshot = PhysicsDiagnostics.capture(world.getParticles(), world.getConstraints());
      maxInversions = Math.max(maxInversions, snapshot.invertedTetrahedronCount);
      allFinite &&= Number.isFinite(snapshot.kineticEnergy)
        && Number.isFinite(snapshot.maxRelativeVolumeError);
      for (const item of world.getParticles()) {
        allFinite &&= Number.isFinite(item.position.x)
          && Number.isFinite(item.position.y)
          && Number.isFinite(item.position.z)
          && Number.isFinite(item.velocity.x)
          && Number.isFinite(item.velocity.y)
          && Number.isFinite(item.velocity.z)
          && item.position.y >= world.floorHeight;
      }
    };
    for (let step = 1; step <= 120; step++) {
      const progress = step / 120;
      target.copy(origin).add(new Vector3(0.4 * progress, 0.6 * progress, 0));
      grab.setTarget(target);
      world.step(dt);
      inspect();
    }
    expect(deformer.evaluateBinding(binding, new Vector3()).y).toBeGreaterThan(origin.y + 0.4);
    world.removeConstraint(grab);
    world.angularMomentumCorrectionEnabled = true;
    let maxEnergyLast5s = 0;
    for (let step = 0; step < 1800; step++) {
      world.step(dt);
      inspect();
      if (step >= 1500) maxEnergyLast5s = Math.max(maxEnergyLast5s, PhysicsDiagnostics.calculateKineticEnergy(world.getParticles()));
    }
    expect(world.constraintCount).toBe(726);
    expect(allFinite).toBe(true);
    expect(maxInversions).toBe(0);
    expect(maxEnergyLast5s).toBeLessThan(1e-6);
  }, 15000);
});
