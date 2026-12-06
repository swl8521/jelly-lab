import { FixedTimestep } from "./FixedTimestep";
import { ParticleLattice } from "./ParticleLattice";
import { PhysicsWorld } from "./PhysicsWorld";
import { LatticeConstraintBuilder } from "./constraints/LatticeConstraintBuilder";
import { Vector3 } from "./math/Vector3";
import { materialOf, type MaterialPreset, type MaterialSettings } from "./materialPresets";
import type { BondSettings } from "./constraints/BondConstraint";
import { DEFAULT_WORLD_HALF_EXTENT } from "./WorldBounds";

export const DEMO_FLOOR_FRICTION = 0.45;
export const DEMO_BODY_ID = "jelly";

/**
 * Contact radius of one particle, about 0.3 of the lattice spacing (0.333).
 * The particles are the only colliders at this resolution, so this trades a
 * small gap when the surfaces align against a small overlap when they do not.
 */
export const DEMO_BODY_COLLISION_RADIUS = 0.1;

/**
 * Half the width of the walled arena, in jelly widths. The lab is always this
 * arena; the shared world takes its size from `WorldBounds` and only defaults
 * to the same number.
 */
export const DEMO_WALL_HALF_EXTENT = DEFAULT_WORLD_HALF_EXTENT;

/**
 * A fresh bond is this many times softer than the jelly's own structure.
 * Capillary adhesion of wet surfaces is roughly 0.1-1 kPa against the gel's
 * few kPa, so the interface starts at about a tenth of the bulk stiffness.
 * A matured bond uses the structural value itself, which is what makes two
 * jellies read as fully merged.
 */
export const DEMO_BOND_INITIAL_SOFTNESS = 10;
export const DEMO_BOND_MATURITY_SECONDS = 3;

export function bondSettingsFor(material: MaterialSettings): BondSettings {
  return {
    initialCompliance: material.structural * DEMO_BOND_INITIAL_SOFTNESS,
    maturedCompliance: material.structural,
    maturitySeconds: DEMO_BOND_MATURITY_SECONDS,
    initialBreakStretch: 1.5,
    // A fully matured bond does not break: the lattice it matches cannot
    // either. Releasing a merged pair is an explicit action.
    maturedBreakStretch: Infinity,
    // Closes the seam, so a merged pair is as long as the two jellies are
    // rather than carrying a gap between their surfaces.
    maturedRestLengthRatio: 0,
  };
}

/**
 * Where each jelly starts. There is no jelly-to-jelly collision yet, so the
 * centers are kept more than one jelly apart and no jelly is given horizontal
 * velocity toward another.
 */
export const DEMO_JELLY_CENTERS: readonly Vector3[] = [
  new Vector3(2, 3, 0),
  new Vector3(-0.4, 3, 0),
  new Vector3(2, 3, 2.6),
  new Vector3(-0.4, 3, 2.6),
  new Vector3(2, 3, -2.6),
  new Vector3(-0.4, 3, -2.6),
  new Vector3(4.6, 3, 0),
  new Vector3(-3, 3, 0),
];

/**
 * Capped by what the renderer can carry rather than the physics: a jelly is a
 * transmissive material, which costs an extra pass each.
 */
export const MAX_DEMO_JELLY_COUNT = DEMO_JELLY_CENTERS.length;

export interface JellyConstraints {
  structural: ReturnType<typeof LatticeConstraintBuilder.createStructuralConstraints>;
  shear: ReturnType<typeof LatticeConstraintBuilder.createShearConstraints>;
  bending: ReturnType<typeof LatticeConstraintBuilder.createBendingConstraints>;
  volume: ReturnType<typeof LatticeConstraintBuilder.createVolumeConstraints>;
}

/** One jelly: its own body in the world, its lattice and its constraints. */
export interface JellyBody {
  bodyId: string;
  lattice: ParticleLattice;
  constraints: JellyConstraints;
}

/** The body id of the nth jelly. The first one keeps the original id. */
export function demoBodyId(index: number): string {
  return index === 0 ? DEMO_BODY_ID : `${DEMO_BODY_ID}-${index + 1}`;
}

/**
 * How round a jelly's body is: see `towardsBall`.
 *
 * Half way from the cube the lattice was to the ball it fits in. The
 * corners come in from 0.87 of the body's half-width to 0.68, which is
 * plainly round to look at and to squash, while the faces stay where they
 * were - so the jelly is still a unit across, still sits on the ground
 * where it did, and still has enough of a corner not to roll off a slope.
 *
 * It is not a ball on purpose. A ball rolls, and the correction that stops
 * a landed jelly spinning would be fighting the rolling it is supposed to
 * do. That is a game design question, not a rounding one.
 *
 * **The baselines are measured on the cube.** `docs/physics/*.json` from
 * before this are a different body; anything measured on this one is a new
 * file beside them.
 */
export const JELLY_ROUNDNESS: number = 0.5;

/**
 * The volume one jelly holds, in cubic units.
 *
 * A unit cube was one. At `JELLY_ROUNDNESS` the faces stay where they were
 * and the corners come in, so it loses about three tenths. Written down
 * rather than measured here, and `createDemoSimulation.test.ts` holds a
 * fresh body to it: a change of roundness that moves this is meant to be
 * noticed and written down again, not quietly followed.
 */
export const DEMO_JELLY_VOLUME = 0.6955;

export function addJellyBody(
  world: PhysicsWorld,
  bodyId: string,
  center: Vector3,
  material: MaterialSettings,
  roundness: number = JELLY_ROUNDNESS,
): JellyBody {
  const lattice = new ParticleLattice(4, 1, center, 1, roundness);

  // One named body per jelly, so the angular momentum correction and the grab
  // stay scoped to this lattice.
  world.addBody(bodyId, lattice.getParticles());

  // Initial XPBD material, checked against docs/physics/pbd-baseline.json.
  // Distance and signed-volume constraints use different units of compliance.
  const constraints: JellyConstraints = {
    structural: LatticeConstraintBuilder.createStructuralConstraints(lattice, material.structural),
    shear: LatticeConstraintBuilder.createShearConstraints(lattice, material.shear),
    bending: LatticeConstraintBuilder.createBendingConstraints(lattice, material.bending),
    volume: LatticeConstraintBuilder.createVolumeConstraints(lattice, material.volume),
  };

  for (const group of Object.values(constraints)) {
    for (const constraint of group) world.addConstraint(constraint);
  }

  return { bodyId, lattice, constraints };
}

// Shared by the rendered demo and its integration tests. Each call owns its state.
// Accepts a preset name or the user's own compliance values.
export function createDemoSimulation(
  source: MaterialPreset | MaterialSettings = "standard",
  jellyCount: number = 1,
  /**
   * How round the bodies are. The game's own shape unless said otherwise:
   * the saved baselines were measured on the cube, and a measurement that
   * is to be compared with them has to ask for the body they used.
   */
  roundness: number = JELLY_ROUNDNESS,
) {
  if (!Number.isInteger(jellyCount) || jellyCount < 1 || jellyCount > MAX_DEMO_JELLY_COUNT) {
    throw new Error(`Jelly count must be an integer from 1 to ${MAX_DEMO_JELLY_COUNT}`);
  }

  const material = typeof source === "string" ? materialOf(source) : source;
  const world = new PhysicsWorld();
  const timestep = new FixedTimestep();
  world.floorCollisionEnabled = true;
  world.floorHeight = 0;
  world.floorFriction = DEMO_FLOOR_FRICTION;
  world.solverIterations = 5;
  world.angularMomentumCorrectionEnabled = true;
  world.sleepEnabled = true;
  world.wallHalfExtent = DEMO_WALL_HALF_EXTENT;
  world.wallCollisionEnabled = true;
  world.bodyCollisionRadius = DEMO_BODY_COLLISION_RADIUS;
  world.bodyCollisionEnabled = true;
  world.bondSettings = bondSettingsFor(material);
  world.bodyBondingEnabled = true;

  const bodies: JellyBody[] = [];

  for (let i = 0; i < jellyCount; i++) {
    bodies.push(
      addJellyBody(world, demoBodyId(i), DEMO_JELLY_CENTERS[i], material, roundness),
    );
  }

  // Clay mode forgets its shape along the lattice's own structural links, and
  // along the diagonals too: left remembering, the shear and bending network
  // alone is enough to spring the body back to the shape it was built with.
  world.setRelaxationLinks(bodies.flatMap((body) => body.constraints.structural));
  world.setForgetLinks(bodies.flatMap(
    (body) => [...body.constraints.shear, ...body.constraints.bending],
  ));

  return {
    world,
    timestep,
    bodies,
    // The first jelly, kept for callers and measurements that use a single jelly.
    bodyId: bodies[0].bodyId,
    lattice: bodies[0].lattice,
    constraints: bodies[0].constraints,
  };
}
