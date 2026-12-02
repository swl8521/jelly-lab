import { FixedTimestep } from "./FixedTimestep";
import { ParticleLattice } from "./ParticleLattice";
import { PhysicsWorld } from "./PhysicsWorld";
import { LatticeConstraintBuilder } from "./constraints/LatticeConstraintBuilder";
import { Vector3 } from "./math/Vector3";
import { materialOf, type MaterialPreset, type MaterialSettings } from "./materialPresets";

export const DEMO_FLOOR_FRICTION = 0.45;
export const DEMO_BODY_ID = "jelly";

// Shared by the rendered demo and its integration tests. Each call owns its state.
// Accepts a preset name or the user's own compliance values.
export function createDemoSimulation(source: MaterialPreset | MaterialSettings = "standard") {
  const material = typeof source === "string" ? materialOf(source) : source;
  const world = new PhysicsWorld();
  const timestep = new FixedTimestep();
  world.floorCollisionEnabled = true;
  world.floorHeight = 0;
  world.floorFriction = DEMO_FLOOR_FRICTION;
  world.solverIterations = 5;
  world.angularMomentumCorrectionEnabled = true;

  // One named body, so the angular momentum correction and later per-jelly
  // diagnostics stay scoped to this lattice once more jellies exist.
  const lattice = new ParticleLattice(4, 1, new Vector3(2, 3, 0));
  world.addBody(DEMO_BODY_ID, lattice.getParticles());

  // Initial XPBD material, checked against docs/physics/pbd-baseline.json.
  // Distance and signed-volume constraints use different units of compliance.
  const constraints = {
    structural: LatticeConstraintBuilder.createStructuralConstraints(lattice, material.structural),
    shear: LatticeConstraintBuilder.createShearConstraints(lattice, material.shear),
    bending: LatticeConstraintBuilder.createBendingConstraints(lattice, material.bending),
    volume: LatticeConstraintBuilder.createVolumeConstraints(lattice, material.volume),
  };

  for (const group of Object.values(constraints)) {
    for (const constraint of group) world.addConstraint(constraint);
  }

  return { world, lattice, timestep, constraints, bodyId: DEMO_BODY_ID };
}
