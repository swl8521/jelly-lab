import { describe, expect, it } from "vitest";
import { createDemoSimulation } from "./createDemoSimulation";
import { PhysicsDiagnostics } from "./diagnostics/PhysicsDiagnostics";
import { GrabConstraint } from "./constraints/GrabConstraint";
import { LatticeDeformer } from "./deformation/LatticeDeformer";
import { Vector3 } from "./math/Vector3";
import { complianceLimits, type MaterialSettings } from "./materialPresets";

const { structural, shear, bending } = complianceLimits;

/** The corners of the range the advanced panel exposes, plus a lopsided mix. */
const corners: [string, MaterialSettings][] = [
  ["가장 단단한 끝", { structural: structural.min, shear: shear.min, bending: bending.min, volume: 0 }],
  ["가장 부드러운 끝", { structural: structural.max, shear: shear.max, bending: bending.max, volume: 0 }],
  ["구조만 부드러움", { structural: structural.max, shear: shear.min, bending: bending.min, volume: 0 }],
  ["굽힘만 부드러움", { structural: structural.min, shear: shear.min, bending: bending.max, volume: 0 }],
];

function inspect(world: ReturnType<typeof createDemoSimulation>["world"]) {
  const snapshot = PhysicsDiagnostics.capture(world.getParticles(), world.getConstraints());
  let finite = Number.isFinite(snapshot.kineticEnergy)
    && Number.isFinite(snapshot.maxRelativeVolumeError);
  let belowFloor = false;
  for (const particle of world.getParticles()) {
    finite &&= Number.isFinite(particle.position.x) && Number.isFinite(particle.position.y)
      && Number.isFinite(particle.position.z) && Number.isFinite(particle.velocity.x)
      && Number.isFinite(particle.velocity.y) && Number.isFinite(particle.velocity.z);
    if (particle.position.y < world.floorHeight) belowFloor = true;
  }
  return { finite, belowFloor, snapshot };
}

describe("Custom material stability across the exposed range", () => {
  it.each(corners)("survives a 30s drop with the %s material", (_name, material) => {
    const { world, timestep } = createDemoSimulation(material);
    const dt = timestep.fixedDeltaTime;
    let allFinite = true;
    let penetrated = false;
    let maxInversions = 0;
    let maxEnergyLast5s = 0;
    for (let step = 0; step < 1800; step++) {
      world.step(dt);
      const { finite, belowFloor, snapshot } = inspect(world);
      allFinite &&= finite;
      penetrated ||= belowFloor;
      maxInversions = Math.max(maxInversions, snapshot.invertedTetrahedronCount);
      if (step >= 1500) maxEnergyLast5s = Math.max(maxEnergyLast5s, snapshot.kineticEnergy);
    }
    expect(allFinite).toBe(true);
    expect(penetrated).toBe(false);
    expect(maxInversions).toBe(0);
    expect(maxEnergyLast5s).toBeLessThan(1e-6);
  }, 20000);

  it.each(corners)("survives spinning and pulling with the %s material", (_name, material) => {
    const { world, lattice, timestep } = createDemoSimulation(material);
    const dt = timestep.fixedDeltaTime;
    const center = PhysicsDiagnostics.calculateCenterOfMass(world.getParticles());
    for (const particle of world.getParticles()) {
      particle.velocity.set(
        2 * (particle.position.z - center.z), 0, -2 * (particle.position.x - center.x),
      );
    }

    let allFinite = true;
    let penetrated = false;
    let maxInversions = 0;
    const observe = () => {
      const { finite, belowFloor, snapshot } = inspect(world);
      allFinite &&= finite;
      penetrated ||= belowFloor;
      maxInversions = Math.max(maxInversions, snapshot.invertedTetrahedronCount);
    };

    for (let step = 0; step < 600; step++) { world.step(dt); observe(); }

    // Pull the surface hard, then let go: the stress case for a soft material.
    const deformer = new LatticeDeformer(lattice);
    const binding = deformer.createBinding(0.5, 1, 0.5);
    const origin = deformer.evaluateBinding(binding, new Vector3());
    const grab = new GrabConstraint(binding, origin);
    world.addConstraint(grab);
    world.angularMomentumCorrectionEnabled = false;
    const target = new Vector3();
    for (let step = 1; step <= 120; step++) {
      const progress = step / 120;
      target.copy(origin).add(new Vector3(0.6 * progress, 0.9 * progress, 0.3 * progress));
      grab.setTarget(target);
      world.step(dt);
      observe();
    }
    world.removeConstraint(grab);
    world.angularMomentumCorrectionEnabled = true;

    let maxEnergyLast5s = 0;
    for (let step = 0; step < 1800; step++) {
      world.step(dt);
      observe();
      if (step >= 1500) {
        maxEnergyLast5s = Math.max(
          maxEnergyLast5s, PhysicsDiagnostics.calculateKineticEnergy(world.getParticles()),
        );
      }
    }
    expect(allFinite).toBe(true);
    expect(penetrated).toBe(false);
    expect(maxInversions).toBe(0);
    expect(maxEnergyLast5s).toBeLessThan(1e-6);
  }, 30000);
});
