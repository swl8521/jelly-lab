import { ParticleLattice } from "../physics/ParticleLattice";
import { PhysicsWorld } from "../physics/PhysicsWorld";
import type { Particle } from "../physics/Particle";
import { GrabConstraint } from "../physics/constraints/GrabConstraint";
import { LatticeConstraintBuilder } from "../physics/constraints/LatticeConstraintBuilder";
import { Vector3 } from "../physics/math/Vector3";
import {
  DEMO_BODY_COLLISION_RADIUS,
  DEMO_FLOOR_FRICTION,
  type JellyConstraints,
} from "../physics/createDemoSimulation";
import type { MaterialSettings } from "../physics/materialPresets";
import type { VertexBinding } from "../physics/deformation/LatticeDeformer";

/**
 * Stage 0 of docs/MULTIPLAYER_DESIGN.md.
 *
 * The question is whether a jelly still feels like this jelly when the
 * authoritative body is a coarse one and the 64-particle wobble is computed
 * where it is drawn. Nothing here is wired into the shared room: three
 * columns are built side by side so the difference can be seen and judged.
 */

/** The lattice the jelly has today. */
export const FULL_RESOLUTION = 4;
/** The coarse body a server would own instead: eight particles, one cell. */
export const PROXY_RESOLUTION = 2;

/** Total mass of a jelly. The full lattice is 64 particles of mass 1. */
export const JELLY_MASS = FULL_RESOLUTION ** 3;

/**
 * A proxy link spans the whole jelly, three times the full lattice's spacing,
 * so the same compliance leaves a far floppier body. Dividing by the spacing
 * ratio is a first guess, not a derivation: finding the value that reads as
 * the same jelly is part of the experiment, so the page can change it.
 */
export const PROXY_STIFFNESS = 3;

export type FeelMode = "full" | "proxy" | "hybrid" | "soft" | "frame";

export const FEEL_MODES: readonly FeelMode[] = ["full", "proxy", "hybrid", "soft", "frame"];

export const feelModeLabel: Record<FeelMode, string> = {
  full: "지금 젤리 · 입자 64 (기준)",
  proxy: "프록시만 · 입자 8",
  hybrid: "프록시가 꼭짓점을 못 박기",
  soft: "프록시가 꼭짓점을 부드럽게 끌기",
  frame: "중심만 권위 + 로컬 전체 64",
};

export const feelModeNote: Record<FeelMode, string> = {
  full: "서버가 64입자 전체를 계산하는 현재 방식.",
  proxy: "서버 프록시를 그대로 그린 모습. 표면 출렁임이 없다.",
  hybrid: "꼭짓점 8개를 질량 0으로 고정한다. 안쪽 56입자가 꼭짓점을 되밀 수 없다.",
  soft: "꼭짓점에 질량을 주고 무른 제약으로 끈다. 안쪽이 꼭짓점을 되밀 수 있다.",
  frame: "구속 없는 완전한 64입자를 돌리고, 덩어리의 중심만 권위 상태로 당겨 맞춘다.",
};

/**
 * How softly a corner is pulled to the place the proxy says it is, in the
 * `soft` mode. The jelly's own structural compliance is the starting guess:
 * the skin should not be stiffer than the jelly it belongs to.
 */
export const SOFT_CORNER_COMPLIANCE = 0.001;

/**
 * Time constant of the `frame` mode's correction. The local jelly keeps its
 * own dynamics and is pulled toward the authoritative centre over about this
 * long, rather than being placed there.
 */
export const FRAME_CORRECTION_SECONDS = 0.2;

const BODY_ID = "jelly";

/**
 * How far behind the column an observer body is drawn. It stands for another
 * person's screen, which receives the coarse state and nothing else.
 */
export const OBSERVER_DEPTH = 2.6;

export interface FeelColumnOptions {
  mode: FeelMode;
  center: Vector3;
  material: MaterialSettings;
  /** Divides the proxy's compliance. Larger is stiffer. */
  proxyStiffness?: number;
  /**
   * Whether the client applies its own input at once instead of waiting for
   * the authority to answer. Without it a centre-only mode shows no
   * deformation at all while being dragged: the correction is the same vector
   * for every particle, which is a rigid move.
   */
  prediction?: boolean;
  /** Also build what another person would see of this jelly. */
  observer?: boolean;
}

/** The same world the demo runs in, with one body and no neighbours. */
function createWorld(): PhysicsWorld {
  const world = new PhysicsWorld();
  world.floorCollisionEnabled = true;
  world.floorHeight = 0;
  world.floorFriction = DEMO_FLOOR_FRICTION;
  world.solverIterations = 5;
  world.angularMomentumCorrectionEnabled = true;
  // Each column is its own world with one jelly in it: there is nothing to
  // collide with, and a column that fell asleep would stop answering the
  // same push as the others.
  world.sleepEnabled = false;
  world.wallCollisionEnabled = false;
  world.bodyCollisionEnabled = false;
  world.bodyCollisionRadius = DEMO_BODY_COLLISION_RADIUS;
  return world;
}

function addBody(
  world: PhysicsWorld,
  resolution: number,
  center: Vector3,
  material: MaterialSettings,
): { lattice: ParticleLattice; constraints: JellyConstraints } {
  const lattice = new ParticleLattice(
    resolution,
    1,
    center,
    JELLY_MASS / resolution ** 3,
  );

  world.addBody(BODY_ID, lattice.getParticles());

  const constraints: JellyConstraints = {
    structural: LatticeConstraintBuilder.createStructuralConstraints(lattice, material.structural),
    shear: LatticeConstraintBuilder.createShearConstraints(lattice, material.shear),
    // A two-particle span needs three particles in a row, so the proxy has none.
    bending: LatticeConstraintBuilder.createBendingConstraints(lattice, material.bending),
    volume: LatticeConstraintBuilder.createVolumeConstraints(lattice, material.volume),
  };

  for (const group of Object.values(constraints)) {
    for (const constraint of group) world.addConstraint(constraint);
  }

  world.setRelaxationLinks(constraints.structural);

  return { lattice, constraints };
}

/** Compliance is inverse stiffness, so a stiffer proxy divides it. */
export function proxyMaterial(
  material: MaterialSettings,
  stiffness: number = PROXY_STIFFNESS,
): MaterialSettings {
  if (!Number.isFinite(stiffness) || stiffness <= 0) {
    throw new Error("Proxy stiffness must be a finite positive number");
  }

  return {
    structural: material.structural / stiffness,
    shear: material.shear / stiffness,
    bending: material.bending / stiffness,
    volume: material.volume / stiffness,
  };
}

/**
 * One button press here is one shove. The shared room instead adds 0.45 per
 * held key up to 4, so a value in between is what a key held briefly gives.
 */
export const PUSH_SPEED = 2;

/**
 * One jelly in one of the five modes. Each column owns its worlds, so the
 * same push can be given to all of them and the answers compared.
 */
export class FeelColumn {
  readonly mode: FeelMode;
  /** The lattice the drawn mesh is bound to. */
  readonly renderLattice: ParticleLattice;
  readonly renderWorld: PhysicsWorld;
  /** The coarse body. In `full` there is none; in `proxy` it is drawn directly. */
  readonly proxyLattice: ParticleLattice | null;
  readonly proxyWorld: PhysicsWorld | null;
  /** What another person sees: the coarse state, reconstructed over there. */
  readonly observerLattice: ParticleLattice | null = null;
  readonly observerWorld: PhysicsWorld | null = null;

  /** Whether input is applied locally as well as to the authority. */
  prediction: boolean;

  /** Proxy corner and the render particle it places, in the `hybrid` mode. */
  private readonly pinned: { from: Particle; to: Particle }[] = [];
  /** Proxy corner and the soft constraint pulling a render particle to it. */
  private readonly pulled: { from: Particle; constraint: GrabConstraint }[] = [];
  /** The same, for the observer body, which is drawn to one side. */
  private readonly observed: { from: Particle; constraint: GrabConstraint }[] = [];
  private readonly observerOffset = new Vector3();
  private readonly rest: { particle: Particle; position: Vector3 }[] = [];

  /** Where a drag is held: on the authority, and locally when predicting. */
  private authorityGrab: GrabConstraint | null = null;
  private localGrab: GrabConstraint | null = null;

  private readonly authorityCentre = new Vector3();
  private readonly localCentre = new Vector3();
  private readonly authorityVelocity = new Vector3();
  private readonly localVelocity = new Vector3();
  private readonly observerTarget = new Vector3();
  private costMs = 0;

  constructor(options: FeelColumnOptions) {
    const { mode, center, material } = options;
    const stiffness = options.proxyStiffness ?? PROXY_STIFFNESS;
    this.mode = mode;
    this.prediction = options.prediction ?? true;

    if (mode === "full") {
      this.renderWorld = createWorld();
      this.renderLattice = addBody(this.renderWorld, FULL_RESOLUTION, center, material).lattice;
      this.proxyWorld = null;
      this.proxyLattice = null;
      this.recordRest();
      return;
    }

    if (mode === "proxy") {
      // The deformer reads whatever resolution it is given, so the coarse body
      // can be drawn with the same mesh and no reconstruction at all.
      this.renderWorld = createWorld();
      this.renderLattice = addBody(
        this.renderWorld,
        PROXY_RESOLUTION,
        center,
        proxyMaterial(material, stiffness),
      ).lattice;
      this.proxyWorld = this.renderWorld;
      this.proxyLattice = this.renderLattice;
      this.recordRest();
      return;
    }

    // The remaining three modes all have a coarse authoritative body of their
    // own and a full lattice that is drawn. What differs is how the first
    // reaches the second.
    this.proxyWorld = createWorld();
    this.proxyLattice = addBody(
      this.proxyWorld,
      PROXY_RESOLUTION,
      center,
      proxyMaterial(material, stiffness),
    ).lattice;

    this.renderWorld = createWorld();
    this.renderLattice = addBody(this.renderWorld, FULL_RESOLUTION, center, material).lattice;

    if (options.observer) {
      // Another person has the coarse state and no more, so their copy is
      // rebuilt from the eight points. Soft corners rather than pinned ones,
      // because that is the better looking of the two reconstructions.
      this.observerOffset.set(0, 0, -OBSERVER_DEPTH);
      this.observerWorld = createWorld();
      this.observerLattice = addBody(
        this.observerWorld,
        FULL_RESOLUTION,
        center.clone().add(this.observerOffset),
        material,
      ).lattice;
      this.observerWorld.setBodyCorrectionEnabled(BODY_ID, false);
    }

    const last = FULL_RESOLUTION - 1;
    for (let z = 0; z < PROXY_RESOLUTION; z++) {
      for (let y = 0; y < PROXY_RESOLUTION; y++) {
        for (let x = 0; x < PROXY_RESOLUTION; x++) {
          const from = this.proxyLattice.getParticle(x, y, z);

          if (this.observerLattice && this.observerWorld) {
            const corner = this.observerLattice.getParticle(x * last, y * last, z * last);
            const constraint = new GrabConstraint(
              corner,
              corner.position,
              SOFT_CORNER_COMPLIANCE,
            );
            this.observerWorld.addConstraint(constraint);
            this.observed.push({ from, constraint });
          }

          if (mode === "frame") continue;

          const to = this.renderLattice.getParticle(x * last, y * last, z * last);

          if (mode === "hybrid") {
            // Placed rather than simulated, so the other 56 particles cannot
            // push back on them.
            to.inverseMass = 0;
            this.pinned.push({ from, to });
            continue;
          }

          // Soft: the corner keeps its mass and is pulled, so the inside of
          // the jelly can move it. The authority is then approximate, which
          // is the trade this mode exists to show.
          const constraint = new GrabConstraint(to, from.position, SOFT_CORNER_COMPLIANCE);
          this.renderWorld.addConstraint(constraint);
          this.pulled.push({ from, constraint });
        }
      }
    }

    // The corners already carry the body's rotation. Correcting for it again
    // would fight the positions they are given. In `frame` nothing is held,
    // so that body keeps its own correction.
    if (mode !== "frame") this.renderWorld.setBodyCorrectionEnabled(BODY_ID, false);

    this.recordRest();
  }

  private recordRest(): void {
    for (const world of this.worlds) {
      for (const particle of world.getParticles()) {
        this.rest.push({ particle, position: particle.position.clone() });
      }
    }
  }

  private get worlds(): PhysicsWorld[] {
    const worlds = [this.renderWorld];
    if (this.proxyWorld && this.proxyWorld !== this.renderWorld) worlds.unshift(this.proxyWorld);
    if (this.observerWorld) worlds.push(this.observerWorld);
    return worlds;
  }

  /** The body a server would own. The same world as the drawn one in `proxy`. */
  get authorityWorld(): PhysicsWorld {
    return this.proxyWorld ?? this.renderWorld;
  }

  get authorityLattice(): ParticleLattice {
    return this.proxyLattice ?? this.renderLattice;
  }

  /** True when the drawn body is a client's own, separate from the authority. */
  get hasLocalBody(): boolean {
    return this.proxyWorld !== null && this.proxyWorld !== this.renderWorld;
  }

  /** Milliseconds the last step cost. The observer body is not counted. */
  get lastStepMs(): number {
    return this.costMs;
  }

  step(deltaTime: number): void {
    const started = performance.now();

    this.proxyWorld?.step(deltaTime);

    for (const { from, to } of this.pinned) to.position.copy(from.position);
    for (const { from, constraint } of this.pulled) constraint.setTarget(from.position);

    if (this.renderWorld !== this.proxyWorld) {
      this.renderWorld.step(deltaTime);
      if (this.mode === "frame") this.correctFrame(deltaTime);
    }

    this.costMs = performance.now() - started;

    // Someone else's screen. Outside the timed part, since it is another
    // machine's work and would otherwise double this column's reading.
    if (this.observerWorld && this.observerLattice && this.proxyLattice) {
      for (const { from, constraint } of this.observed) {
        constraint.setTarget(this.observerTarget.copy(from.position).add(this.observerOffset));
      }
      this.observerWorld.step(deltaTime);

      // The eight points say where the jelly is, and someone watching has no
      // reason to let their copy drift away from that: they place it there
      // and compute only its shape. Pulling the corners alone left the copy
      // up to a tenth of a jelly behind while the owner dragged it, which is
      // an artefact of this reconstruction rather than of the design. Real
      // delay comes from the network and is a later stage's measurement.
      const authority = centroid(this.proxyLattice, this.authorityCentre);
      const theirs = centroid(this.observerLattice, this.localCentre);

      const dx = authority.x + this.observerOffset.x - theirs.x;
      const dy = authority.y + this.observerOffset.y - theirs.y;
      const dz = authority.z + this.observerOffset.z - theirs.z;

      // One vector for every particle, so the shape they computed is kept.
      for (const particle of this.observerLattice.getParticles()) {
        particle.position.x += dx;
        particle.position.y += dy;
        particle.position.z += dz;
      }
    }
  }

  /**
   * What a server that only owns a coarse state can actually insist on: where
   * the lump is and how fast it is going. The local jelly keeps its own
   * deformation and is eased toward that over `FRAME_CORRECTION_SECONDS`,
   * rather than snapped, so the correction is visible as a drift and not as a
   * jump. Rotation and scale are not corrected here: this experiment has no
   * growth or division, and seeing whether centre alone is enough is the point.
   *
   * Every particle gets the same vector, which is a rigid move: all of the
   * deformation this mode shows is the local jelly's own.
   */
  private correctFrame(deltaTime: number): void {
    if (!this.proxyLattice) return;

    const authority = centroid(this.proxyLattice, this.authorityCentre);
    const local = centroid(this.renderLattice, this.localCentre);
    const factor = 1 - Math.exp(-deltaTime / FRAME_CORRECTION_SECONDS);

    const dx = (authority.x - local.x) * factor;
    const dy = (authority.y - local.y) * factor;
    const dz = (authority.z - local.z) * factor;

    const authorityVelocity = meanVelocity(this.proxyLattice, this.authorityVelocity);
    const localVelocity = meanVelocity(this.renderLattice, this.localVelocity);

    const dvx = (authorityVelocity.x - localVelocity.x) * factor;
    const dvy = (authorityVelocity.y - localVelocity.y) * factor;
    const dvz = (authorityVelocity.z - localVelocity.z) * factor;

    for (const particle of this.renderLattice.getParticles()) {
      particle.position.x += dx;
      particle.position.y += dy;
      particle.position.z += dz;

      particle.velocity.x += dvx;
      particle.velocity.y += dvy;
      particle.velocity.z += dvz;
    }
  }

  /**
   * Takes hold of the jelly.
   *
   * The authority is held at the nearest of its own particles, which is all a
   * coarse body can represent. The drawn body is held at the point that was
   * actually clicked, so the surface stretches toward the hand the way it does
   * today. Both at once is what client prediction means here: the client knows
   * its own input and has no reason to wait for the answer.
   */
  beginGrab(binding: VertexBinding | null, point: Vector3): boolean {
    this.endGrab();

    const nearest = nearestParticle(this.authorityLattice, point);
    if (!nearest) return false;

    this.authorityGrab = new GrabConstraint(nearest, point);
    this.authorityWorld.addConstraint(this.authorityGrab);

    if (this.prediction && this.hasLocalBody && binding) {
      this.localGrab = new GrabConstraint(binding, point);
      this.renderWorld.addConstraint(this.localGrab);
    }

    return true;
  }

  moveGrab(point: Vector3): void {
    this.authorityGrab?.setTarget(point);
    this.localGrab?.setTarget(point);
  }

  endGrab(): void {
    if (this.authorityGrab) {
      this.authorityWorld.removeConstraint(this.authorityGrab);
      this.authorityGrab = null;
    }

    if (this.localGrab) {
      this.renderWorld.removeConstraint(this.localGrab);
      this.localGrab = null;
    }
  }

  get grabbing(): boolean {
    return this.authorityGrab !== null;
  }

  /** A sideways shove. Predicted locally as well, for the same reason a grab is. */
  push(x: number, z: number): void {
    const length = Math.hypot(x, z);
    if (length === 0) return;

    const dx = (x / length) * PUSH_SPEED;
    const dz = (z / length) * PUSH_SPEED;

    shove(this.authorityWorld, dx, dz);
    if (this.prediction && this.hasLocalBody) shove(this.renderWorld, dx, dz);
  }

  /** Back to the starting height, standing still. */
  reset(): void {
    this.endGrab();

    for (const { particle, position } of this.rest) {
      particle.position.copy(position);
      particle.previousPosition.copy(position);
      particle.predictedPosition.copy(position);
      particle.velocity.set(0, 0, 0);
    }
  }

  /** Where the column stands, for the camera and the labels. */
  get center(): Vector3 {
    return centroid(this.renderLattice, new Vector3());
  }
}

function shove(world: PhysicsWorld, dx: number, dz: number): void {
  for (const particle of world.getBodyParticles(BODY_ID)) {
    particle.velocity.x += dx;
    particle.velocity.z += dz;
  }
}

function nearestParticle(lattice: ParticleLattice, point: Vector3): Particle | null {
  let nearest: Particle | null = null;
  let best = Infinity;

  for (const particle of lattice.getParticles()) {
    const dx = particle.position.x - point.x;
    const dy = particle.position.y - point.y;
    const dz = particle.position.z - point.z;
    const distance = dx * dx + dy * dy + dz * dz;
    if (distance >= best) continue;
    best = distance;
    nearest = particle;
  }

  return nearest;
}

/** Centre of a lattice. Every particle of one body carries the same mass. */
function centroid(lattice: ParticleLattice, into: Vector3): Vector3 {
  const particles = lattice.getParticles();
  into.set(0, 0, 0);

  for (const particle of particles) into.add(particle.position);

  return into.multiplyScalar(1 / particles.length);
}

function meanVelocity(lattice: ParticleLattice, into: Vector3): Vector3 {
  const particles = lattice.getParticles();
  into.set(0, 0, 0);

  for (const particle of particles) into.add(particle.velocity);

  return into.multiplyScalar(1 / particles.length);
}
