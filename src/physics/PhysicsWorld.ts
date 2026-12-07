import { Particle } from "./Particle";
import { Vector3 } from "./math/Vector3";
import type { Constraint } from "./constraints/Constraint";
import { PhysicsDiagnostics } from "./diagnostics/PhysicsDiagnostics";
import { AngularMomentumCorrector } from "./corrections/AngularMomentumCorrector";
import {
  BondConstraint, defaultBondSettings, type BondSettings,
} from "./constraints/BondConstraint";
import { DistanceConstraint } from "./constraints/DistanceConstraint";
import { VolumeConstraint } from "./constraints/VolumeConstraint";

/**
 * The body a particle joins when the caller names none.
 * Every particle belongs to exactly one body, so a single-body world behaves
 * exactly as it did before bodies existed.
 */
export const DEFAULT_BODY_ID = "default";

/** Six times the signed volume of the tetrahedron, without allocating. */
function orient(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
  dx: number, dy: number, dz: number,
): number {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const acx = cx - ax, acy = cy - ay, acz = cz - az;
  const adx = dx - ax, ady = dy - ay, adz = dz - az;

  return abx * (acy * adz - acz * ady)
    + aby * (acz * adx - acx * adz)
    + abz * (acx * ady - acy * adx);
}

/**
 * A world that is a ball rather than a table.
 *
 * Everything falls toward `centre`, and the ground is at `radiusAt` out along
 * each direction instead of at a height over each (x, z). A jelly that walks
 * far enough in one direction comes back to where it started, which a floor
 * laid out flat can never do however wide it is made.
 *
 * Null - the default - leaves the flat floor exactly as it was: the lab is a
 * table and so is every test that does not ask for a ball.
 */
export interface RoundWorld {
  /** The point everything is pulled toward. */
  readonly centre: Vector3;
  /**
   * How far the ground lies from the centre, out along a direction.
   *
   * The direction is not promised to be a unit vector; normalise it if the
   * answer depends on its length.
   */
  radiusAt(x: number, y: number, z: number): number;
}

export class PhysicsWorld {
  public readonly gravity: Vector3;
  /**
   * How high the floor is where there is nothing to say otherwise.
   *
   * The lab's floor is a table: one number, flat everywhere. See
   * `floorField` for a world whose floor is not.
   */
  public floorHeight: number = 0;
  /**
   * The floor's height at a place, where the floor is ground rather than a table.
   *
   * The shared world's floor is the Moon unrolled, and a crater is
   * only something a jelly can roll into if the physics agrees it is a
   * hollow. This is how it finds out. Null leaves `floorHeight` flat, which
   * is what the lab and every test that does not ask otherwise want - a
   * sloping floor is a different experiment.
   *
   * Beware when turning it on: a slope puts a *real* external torque on a
   * landed jelly, which is exactly what the angular-momentum correction must
   * not cancel. That correction was tuned on a flat floor.
   */
  public floorField: ((x: number, z: number) => number) | null = null;
  /**
   * The ball this world is, if it is one. See `RoundWorld`.
   *
   * Set this and `floorField` is not read: a round world's ground is its
   * radius, not a height. `floorCollisionEnabled` still governs whether the
   * ground is solid at all.
   */
  public roundWorld: RoundWorld | null = null;
  public floorCollisionEnabled: boolean = false;
  public angularMomentumCorrectionEnabled: boolean = false;

  private readonly particles: Particle[] = [];
  private readonly tempVector = new Vector3();
  /** Reused so the round-world maths allocates nothing per step. */
  private readonly roundVector = new Vector3();
  private readonly roundNormal = new Vector3();
  /**
   * Which way is down for each body this step, on a round world.
   *
   * One direction per body, taken at its centre of mass, not one per particle.
   * The difference across a jelly is a third of a degree, and giving each
   * particle its own would be a tidal torque - a real one, but one that the
   * angular-momentum correction and the resting test both assume is not there,
   * because they were built for a gravity field that is the same everywhere in
   * a body. Keeping gravity constant within a body keeps that assumption true.
   */
  private readonly roundDown = new Map<Particle, Vector3>();

  /** Particles grouped by body, in the order the bodies were first seen. */
  private readonly bodies = new Map<string, Particle[]>();
  private readonly bodyOf = new Map<Particle, string>();
  /** Bodies whose rotation is left alone, such as the one the user is pulling. */
  private readonly correctionDisabledBodies = new Set<string>();
  /** Bodies that touched another component during the current step. Cleared each step. */
  private readonly contactedBodies = new Set<string>();
  private readonly contactedComponents = new Set<string>();
  /**
   * Bonded bodies form one component. A bond is internal to its component and
   * internal forces cannot change the component's total angular momentum, so
   * the component is corrected as a single body.
   */
  private readonly componentParent = new Map<string, string>();
  private readonly componentIndex = new Map<string, number>();
  private readonly disabledComponents = new Set<string>();
  /** Reused every step: the components corrected this step and their targets. */
  private readonly correctedGroups: Particle[][] = [];
  private readonly correctedComponents: string[] = [];
  /**
   * The axis each component is corrected about, captured with its target.
   *
   * Flat worlds correct about +y everywhere. On a ball the axis is the
   * component's own up, so it differs from one place to another, and the
   * target must be measured about the same axis it is later restored about.
   */
  private readonly angularAxes: Vector3[] = [];
  private readonly angularTargetsY: number[] = [];

  /** Bonds stick touching bodies together. Requires body collision. */
  public bodyBondingEnabled: boolean = false;
  public bondSettings: BondSettings = defaultBondSettings;
  private readonly bonds: BondConstraint[] = [];
  /** Symmetric: the bond each pair of particles shares, if any. */
  private readonly bondPartners = new Map<Particle, Map<Particle, BondConstraint>>();
  /** Pairs that touched during the current step, awaiting a bond. */
  private readonly contactFirst: Particle[] = [];
  private readonly contactSecond: Particle[] = [];

  /**
   * Clay mode. Off, a jelly springs back to the shape it was built with.
   * On, it keeps the shape it is pushed into and rounds its corners out, so a
   * merged pair settles into one lump instead of two blocks stuck together.
   */
  private _shapeRelaxationEnabled: boolean = false;
  private _shapeRelaxationRate: number = 2;
  private _shapeMemory: number = 0;
  private _shapeYield: number = 0;
  private _shapeStretchMost: number = Infinity;
  /**
   * Bodies that flow whatever the world switch says.
   *
   * The switch is the lab's material choice and turns every body to clay at
   * once. A shared room has one floor and many people on it, and one of them
   * being a blob is nobody else's business, so a body can be named instead.
   */
  private readonly flowingBodies = new Set<string>();
  private relaxationLinks: readonly DistanceConstraint[] = [];
  private forgetLinks: readonly DistanceConstraint[] = [];
  /**
   * How much of each link's rest length is flow rather than the shape the
   * body was built in: 1 for a link that has never crept, 1.2 for one whose
   * rest length has been stretched a fifth by flowing. Absent means 1.
   *
   * Kept as a factor rather than as the length it started with, because a
   * jelly's rest lengths are also scaled when it grows (`JellyGrowth`). A
   * remembered length would send a grown body back to the size it hatched
   * at; a factor divides out, so the shape it goes home to is the shape it
   * was built in **at whatever size it is now**.
   */
  private readonly flowByLink = new Map<DistanceConstraint, number>();
  private readonly relaxIndex = new Map<Particle, number>();
  private relaxSums = new Float64Array(0);
  private relaxCounts = new Float64Array(0);
  /** Per particle, the strain of the busiest link it is on. Only filled with a yield. */
  private relaxStrains = new Float64Array(0);
  /** Whether the last step's relaxation actually changed anything. */
  private relaxStirred: boolean = false;
  /**
   * Movement smaller than this, in world units per step, is the solver's own
   * leftover error rather than the body flowing. Only used to decide whether
   * a relaxing body may be parked.
   */
  private static readonly RELAX_STILL = 1e-5;

  get shapeRelaxationEnabled(): boolean { return this._shapeRelaxationEnabled; }

  set shapeRelaxationEnabled(enabled: boolean) {
    if (this._shapeRelaxationEnabled === enabled) return;
    this._shapeRelaxationEnabled = enabled;
    // Stopping the flow hands the shape back: a body that is no longer clay
    // should spring home, not keep the dent it was last left with.
    if (!enabled) this.rememberShape();
    // A material change must resume prediction and volume solving before
    // relaxation moves particles, including when selected while paused.
    this.wakeAll();
  }

  /**
   * Gives bodies their built shape back: every link that has flowed returns
   * to the length it would have without the flow, so the solver pulls the
   * body home over the next few steps. Named a body, only that one is handed
   * back; named none, every body that is not still flowing.
   */
  rememberShape(bodyId?: string): void {
    for (const [link, flowed] of this.flowByLink) {
      if (flowed === 1) continue;

      const mine = this.bodyOf.get(link.particleA);
      if (bodyId === undefined) {
        if (mine !== undefined && this.flowingBodies.has(mine)) continue;
      } else if (mine !== bodyId) {
        continue;
      }

      link.restLength = link.restLength / flowed;
      this.flowByLink.set(link, 1);
    }
  }

  /** Makes this one body flow, or stops it, without touching anybody else. */
  setBodyFlowing(bodyId: string, flowing: boolean): void {
    if (flowing === this.flowingBodies.has(bodyId)) return;

    if (flowing) {
      this.flowingBodies.add(bodyId);
    } else {
      this.flowingBodies.delete(bodyId);
      // Same as the world switch: turning back into jelly returns the shape.
      if (!this._shapeRelaxationEnabled) this.rememberShape(bodyId);
    }
    // Same reason the world switch wakes everything: relaxation moves
    // particles, and a parked body would never notice it had been asked to.
    this.wakeAll();
  }

  /** Whether this body relaxes: because it was named, or because all do. */
  isBodyFlowing(bodyId: string): boolean {
    return this._shapeRelaxationEnabled || this.flowingBodies.has(bodyId);
  }

  get shapeRelaxationRate(): number { return this._shapeRelaxationRate; }

  set shapeRelaxationRate(value: number) {
    if (!Number.isFinite(value) || value < 0) {
      throw new Error("Shape relaxation rate must be finite and non-negative");
    }
    this._shapeRelaxationRate = value;
  }

  /**
   * How much of the shape a relaxing body refuses to forget, from 0 to 1.
   *
   * Zero is clay: the rest lengths adopt whatever length they are pushed to
   * and the body keeps the dent. Above zero they also creep back toward the
   * lengths they were registered with, so a squashed body flows for a moment
   * and then gathers itself up again. One never lets the rest lengths move,
   * which is elastic jelly with the corners rounded off.
   */
  get shapeMemory(): number { return this._shapeMemory; }

  set shapeMemory(value: number) {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw new Error("Shape memory must be finite and from 0 to 1");
    }
    this._shapeMemory = value;
  }

  /**
   * The strain a link must be under before it forgets anything, as a fraction
   * of its rest length.
   *
   * Zero is clay: every step of residual solver error is written down, so the
   * body is always flowing a little and can never be parked. Above zero it
   * holds its shape until something really pushes it, which is what lets a
   * still body sleep again.
   */
  get shapeYield(): number { return this._shapeYield; }

  /**
   * The most a forgotten rest length may differ from the one it was built
   * with, as a ratio either way. Infinity - the default - is no limit.
   *
   * A flowing body has no shape of its own to stop it, only the rest volumes,
   * and those are satisfied by any shape of the same volume. Under enough load
   * it keeps thinning: at twenty times gravity a jelly settles into a puddle a
   * fifth of its height with links stretched to three and a third, and the
   * rest volumes start losing the argument - a seventh of the body's volume
   * went with them. The cap is what stops it before the lattice is too
   * stretched for its tetrahedra to be worth solving.
   */
  get shapeStretchMost(): number { return this._shapeStretchMost; }

  set shapeStretchMost(value: number) {
    if (Number.isNaN(value) || value < 1) {
      throw new Error("Shape stretch limit must be at least 1");
    }
    this._shapeStretchMost = value;
  }

  set shapeYield(value: number) {
    if (!Number.isFinite(value) || value < 0) {
      throw new Error("Shape yield must be finite and non-negative");
    }
    this._shapeYield = value;
  }

  /** Upright walls around the floor, so nothing can be dragged off the edge. */
  public wallCollisionEnabled: boolean = false;
  private _wallHalfExtent: number = 4;

  get wallHalfExtent(): number { return this._wallHalfExtent; }

  set wallHalfExtent(value: number) {
    if (!Number.isFinite(value) || value <= 0) {
      throw new Error("Wall half extent must be finite and positive");
    }
    this._wallHalfExtent = value;
  }

  /** Body-to-body contact, treated as particles of this radius. */
  public bodyCollisionEnabled: boolean = false;
  private _bodyCollisionRadius: number = 0.1;
  /** Reused per solver iteration: one axis-aligned bound per body. */
  private readonly bodyBounds: number[] = [];
  /** The bodies as a list, rebuilt once per step rather than per iteration. */
  private readonly bodyGroupList: Particle[][] = [];
  private readonly bodyIdList: string[] = [];
  /** Each body's tetrahedra, which is what "inside this body" is tested against. */
  private readonly bodyTetList: VolumeConstraint[][] = [];
  private readonly tetBounds: number[] = [];
  /** Box around every tetrahedron of the last `computeTetBounds` call. */
  private readonly tetUnion = [0, 0, 0, 0, 0, 0];
  private readonly tetCache = new Map<string, VolumeConstraint[]>();
  private readonly bodyDistanceCache = new Map<string, DistanceConstraint[]>();
  private readonly bodyVolumeCache = new Map<string, VolumeConstraint[]>();

  /**
   * Bodies that have stopped moving are skipped entirely.
   *
   * Solving constraints is almost the whole cost of a step, and it is paid per
   * body whether or not that body is doing anything. A jelly sitting on the
   * floor is the common case once several are in the scene.
   */
  public sleepEnabled: boolean = false;
  /** A body is quiet when no particle of it moves faster than this. */
  public sleepSpeed: number = 0.01;
  /** Seconds of quiet before a body is put to sleep. */
  public sleepDelay: number = 1;
  private readonly asleepBodies = new Set<string>();
  /**
   * Bodies nobody is watching, which are not stepped at all.
   *
   * This is a different question from sleeping. Sleeping asks whether a body
   * has stopped moving, and anything that disturbs it wakes it. Freezing asks
   * whether a body is in a part of the world somebody is looking at, which a
   * collision cannot change: only the watchers moving does. A frozen body
   * keeps its velocity rather than being parked, so it carries on falling
   * from where it was when it thaws.
   */
  private readonly frozenBodies = new Set<string>();
  private readonly quietSeconds = new Map<string, number>();
  /** Rebuilt each step: the bodies whose constraints are worth solving. */
  private readonly awakeBodyIds: string[] = [];

  /** Bodies that carry their own radius, because they grew. */
  private readonly bodyRadius = new Map<string, number>();

  get bodyCollisionRadius(): number { return this._bodyCollisionRadius; }

  /**
   * How far this body holds others off.
   *
   * A grown jelly spreads its particles further apart, and particles are the
   * only colliders: if the reach does not grow with them, the gaps between
   * them open wide enough for another body to slip through.
   */
  setBodyCollisionRadius(bodyId: string, radius: number): void {
    if (!Number.isFinite(radius) || radius <= 0) {
      throw new Error("Body collision radius must be finite and positive");
    }
    this.bodyRadius.set(bodyId, radius);
  }

  bodyCollisionRadiusOf(bodyId: string): number {
    return this.bodyRadius.get(bodyId) ?? this._bodyCollisionRadius;
  }

  set bodyCollisionRadius(value: number) {
    if (!Number.isFinite(value) || value <= 0) {
      throw new Error("Body collision radius must be finite and positive");
    }
    this._bodyCollisionRadius = value;
  }

  private readonly constraints: Constraint[] = [];
  /**
   * The same constraints split by type. Solving one type at a time keeps each
   * loop monomorphic, which is most of the solver's speed: a single mixed
   * loop cannot inline the call and spends a quarter of the step on dispatch.
   */
  private readonly distanceConstraints: DistanceConstraint[] = [];
  private readonly volumeConstraints: VolumeConstraint[] = [];
  private readonly otherConstraints: Constraint[] = [];
  private _solverIterations: number = 5;
  private _floorFriction: number = 0;
  private readonly floorNormalCorrections = new Map<Particle, number>();

  get floorFriction(): number { return this._floorFriction; }

  set floorFriction(value: number) {
    if (!Number.isFinite(value) || value < 0) throw new Error("Floor friction must be finite and non-negative");
    this._floorFriction = value;
  }


  constructor(
    gravity: Vector3 = new Vector3(0, -9.81, 0),
  ) {
    this.gravity = gravity.clone();
  }

  get solverIterations(): number {
    return this._solverIterations;
  }

  set solverIterations(value: number) {
    if (!Number.isInteger(value) || value < 1) {
      throw new Error(
        "Solver iterations must be a positive integer",
      );
    }

    this._solverIterations = value;
  }

  addConstraint(constraint: Constraint): void {
    if (this.constraints.includes(constraint)) return;

    this.constraints.push(constraint);
    this.bucketOf(constraint).push(constraint as never);
    this.invalidateConstraintCache();
    // A grab or any other new constraint can disturb anything; waking all is
    // cheap because adding a constraint is rare.
    this.wakeAll();
  }

  private bucketOf(constraint: Constraint): Constraint[] {
    if (constraint instanceof VolumeConstraint) return this.volumeConstraints;
    if (constraint instanceof DistanceConstraint) return this.distanceConstraints;
    return this.otherConstraints;
  }

  removeConstraint(constraint: Constraint): void {
    const index = this.constraints.indexOf(constraint);
    if (index === -1) return;

    this.constraints.splice(index, 1);

    const bucket = this.bucketOf(constraint);
    const inBucket = bucket.indexOf(constraint);
    if (inBucket !== -1) bucket.splice(inBucket, 1);
    this.invalidateConstraintCache();
  }

  getConstraints(): readonly Constraint[] {
    return this.constraints;
  }

  get constraintCount(): number {
    return this.constraints.length;
  }

  addParticle(particle: Particle, bodyId: string = DEFAULT_BODY_ID): void {
    if (bodyId.length === 0) {
      throw new Error("Body id must not be empty");
    }

    if (this.particles.includes(particle)) {
      return;
    }

    this.particles.push(particle);
    this.bodyOf.set(particle, bodyId);
    this.invalidateConstraintCache();
    this.wakeAll();

    const group = this.bodies.get(bodyId);

    if (group) {
      group.push(particle);
    } else {
      this.bodies.set(bodyId, [particle]);
    }
  }

  /**
   * Adds every particle to one body. Reusing an id extends that body instead of
   * replacing it, because this is only grouped `addParticle`.
   */
  addBody(bodyId: string, particles: readonly Particle[]): void {
    for (const particle of particles) {
      this.addParticle(particle, bodyId);
    }
  }

  removeParticle(particle: Particle): void {
    const index = this.particles.indexOf(particle);

    if (index === -1) {
      return;
    }

    this.particles.splice(index, 1);
    this.invalidateConstraintCache();
    this.floorNormalCorrections.delete(particle);
    this.dropBondsOf(particle);
    this.wakeAll();

    const bodyId = this.bodyOf.get(particle);

    if (bodyId !== undefined) {
      this.bodyOf.delete(particle);

      const group = this.bodies.get(bodyId);

      if (group) {
        const groupIndex = group.indexOf(particle);

        if (groupIndex !== -1) {
          group.splice(groupIndex, 1);
        }

        if (group.length === 0) {
          this.bodies.delete(bodyId);
          this.correctionDisabledBodies.delete(bodyId);
          this.bodyRadius.delete(bodyId);
          this.flowingBodies.delete(bodyId);
        }
      }
    }

    for (let i = this.constraints.length - 1; i >= 0; i--) {
      const constraint = this.constraints[i];
      if (!constraint.containsParticle(particle)) continue;

      if (constraint instanceof DistanceConstraint) this.flowByLink.delete(constraint);
      this.removeConstraint(constraint);
    }
  }

  /** Removes the body's particles and every constraint that touches them. */
  removeBody(bodyId: string): void {
    const group = this.bodies.get(bodyId);

    if (!group) {
      return;
    }

    for (const particle of [...group]) {
      this.removeParticle(particle);
    }
  }

  getParticles(): readonly Particle[] {
    return this.particles;
  }

  getBodyIds(): readonly string[] {
    return [...this.bodies.keys()];
  }

  /** The body's particles, or an empty array when no such body exists. */
  getBodyParticles(bodyId: string): readonly Particle[] {
    return this.bodies.get(bodyId) ?? [];
  }

  bodyIdOf(particle: Particle): string | null {
    return this.bodyOf.get(particle) ?? null;
  }

  /**
   * Leaves one body's rotation alone while the master switch stays on. Grabbing
   * a jelly must not stop the other jellies from being corrected.
   */
  setBodyCorrectionEnabled(bodyId: string, enabled: boolean): void {
    this.wakeBody(bodyId);
    if (enabled) {
      this.correctionDisabledBodies.delete(bodyId);
    } else {
      this.correctionDisabledBodies.add(bodyId);
    }
  }

  isBodyCorrectionEnabled(bodyId: string): boolean {
    return !this.correctionDisabledBodies.has(bodyId);
  }

  /**
   * True when every body is being corrected. Diagnostics record this, because a
   * partially corrected world changes how the angular momentum columns read.
   */
  get correctionActiveForAllBodies(): boolean {
    if (!this.angularMomentumCorrectionEnabled) return false;

    for (const bodyId of this.bodies.keys()) {
      if (this.correctionDisabledBodies.has(bodyId)) return false;
    }

    return true;
  }

  get bodyCount(): number {
    return this.bodies.size;
  }

  /** Whether a body touched another body during the last step. */
  get bodyContactActive(): boolean {
    return this.contactedBodies.size > 0;
  }

  /** Whether this body touched another one during the last step. */
  wasBodyInContact(bodyId: string): boolean {
    return this.contactedBodies.has(bodyId);
  }

  isBodySleeping(bodyId: string): boolean {
    return this.asleepBodies.has(bodyId);
  }

  /** Takes a body out of the step until somebody is watching it again. */
  freezeBody(bodyId: string): void {
    this.frozenBodies.add(bodyId);
  }

  thawBody(bodyId: string): void {
    this.frozenBodies.delete(bodyId);
  }

  isBodyFrozen(bodyId: string): boolean {
    return this.frozenBodies.has(bodyId);
  }

  get frozenBodyCount(): number {
    return this.frozenBodies.size;
  }

  thawAll(): void {
    this.frozenBodies.clear();
  }

  /** Whether this body's constraints are worth solving at all this step. */
  private isResting(bodyId: string): boolean {
    return this.asleepBodies.has(bodyId) || this.frozenBodies.has(bodyId);
  }

  get sleepingBodyCount(): number {
    return this.asleepBodies.size;
  }

  /** Puts a body back to work. Anything that can disturb it must call this. */
  wakeBody(bodyId: string): void {
    this.asleepBodies.delete(bodyId);
    this.quietSeconds.set(bodyId, 0);
  }

  wakeAll(): void {
    this.asleepBodies.clear();
    this.quietSeconds.clear();
    this.bodyRadius.clear();
  }

  private isAsleep(particle: Particle): boolean {
    if (this.asleepBodies.size === 0 && this.frozenBodies.size === 0) return false;
    const bodyId = this.bodyOf.get(particle);
    return bodyId !== undefined && this.isResting(bodyId);
  }

  /** Counts quiet time and parks bodies that have been still long enough. */
  private updateSleep(deltaTime: number): void {
    // Relaxation can change shape without a large reconstructed velocity, so
    // a flowing body stays awake even when it satisfies the speed threshold.
    // One that has stopped flowing - which needs a yield above zero, or clay
    // keeps writing down its own leftover error forever - may be parked.
    if (!this.sleepEnabled) return;
    if (this.relaxStirred) return;

    const limit = this.sleepSpeed * this.sleepSpeed;

    for (const [bodyId, group] of this.bodies) {
      // A frozen body is not still, it is unattended: how long it has been
      // quiet is not being counted while nothing is moving it.
      if (this.isResting(bodyId)) continue;

      let moving = false;

      for (const particle of group) {
        if (particle.velocity.lengthSquared() > limit) {
          moving = true;
          break;
        }
      }

      if (moving) {
        this.quietSeconds.set(bodyId, 0);
        continue;
      }

      const quiet = (this.quietSeconds.get(bodyId) ?? 0) + deltaTime;
      this.quietSeconds.set(bodyId, quiet);

      if (quiet < this.sleepDelay) continue;

      this.asleepBodies.add(bodyId);

      // Park it exactly where it is, so skipping prediction leaves the
      // predicted position correct for anything that reads it.
      for (const particle of group) {
        particle.velocity.set(0, 0, 0);
        particle.predictedPosition.copy(particle.position);
      }
    }
  }

  getBonds(): readonly BondConstraint[] {
    return this.bonds;
  }

  get bondCount(): number {
    return this.bonds.length;
  }

  /** Mean maturity of the live bonds, 0 when nothing is bonded. */
  get bondMaturity(): number {
    if (this.bonds.length === 0) return 0;

    let total = 0;
    for (const bond of this.bonds) total += bond.maturity;
    return total / this.bonds.length;
  }

  /** Bodies joined by bonds share a component id; unbonded bodies are their own. */
  componentIdOf(bodyId: string): string {
    return this.componentRootOf(bodyId);
  }

  /** Breaks every bond, leaving the bodies where they are. */
  clearBonds(): void {
    this.bonds.length = 0;
    this.bondPartners.clear();
  }

  get particleCount(): number {
    return this.particles.length;
  }

  clear(): void {
    this.invalidateConstraintCache();
    this.constraints.length = 0;
    this.distanceConstraints.length = 0;
    this.volumeConstraints.length = 0;
    this.otherConstraints.length = 0;
    this.particles.length = 0;
    this.bodies.clear();
    this.bodyOf.clear();
    this.correctionDisabledBodies.clear();
    this.flowingBodies.clear();
    this.flowByLink.clear();
    this.contactedBodies.clear();
    this.contactedComponents.clear();
    this.asleepBodies.clear();
    this.frozenBodies.clear();
    this.quietSeconds.clear();
    this.bonds.length = 0;
    this.bondPartners.clear();
    this.floorNormalCorrections.clear();
  }

  step(deltaTime: number): void {
    if (!Number.isFinite(deltaTime) || deltaTime <= 0) {
      throw new Error(
        "Delta time must be a finite positive number",
      );
    }

    this.buildComponents();
    this.buildCorrectionGroups();

    this.floorNormalCorrections.clear();
    this.contactedBodies.clear();
    this.contactedComponents.clear();
    this.contactFirst.length = 0;
    this.contactSecond.length = 0;

    this.bodyGroupList.length = 0;
    this.bodyIdList.length = 0;
    this.bodyTetList.length = 0;
    this.awakeBodyIds.length = 0;

    for (const [bodyId, group] of this.bodies) {
      this.refreshConstraintCache(bodyId, group);
      if (!this.isResting(bodyId)) this.awakeBodyIds.push(bodyId);
    }

    if (this.bodyCollisionEnabled) {
      for (const [bodyId, group] of this.bodies) {
        this.bodyGroupList.push(group);
        this.bodyIdList.push(bodyId);
        this.bodyTetList.push(this.tetsOf(bodyId, group));
      }
    }

    this.refreshRoundGravity();
    this.predictPositions(deltaTime);
    for (const constraint of this.constraints) constraint.beginStep();
    for (const bond of this.bonds) bond.beginStep();

    for (let i = 0; i < this.solverIterations; i++) {
      this.solveConstraints(deltaTime, i % 2 !== 0);
      for (const bond of this.bonds) bond.solve(deltaTime);
      this.solveBodyCollisions();
      // Last, so the floor and walls keep their guarantee that nothing ends up
      // outside them.
      this.solveWallCollision();
      this.solveFloorCollision();
    }

    this.updatePositions(deltaTime);

    for (let i = 0; i < this.correctedGroups.length; i++) {
      // A contact with another component is an external torque about an
      // arbitrary axis, unlike the floor's. Correcting back to the step's
      // starting momentum would erase the rotation it just produced.
      // A bond is internal to its component, so it needs no such exception.
      //
      // The floor needs no exception even now that it is the shape of the
      // ground rather than a plane. Its contact is solved by moving a
      // particle straight up, and a vertical change of velocity has no
      // moment about the vertical axis whatever the floor is shaped like, so
      // it cannot be the thing this correction erases. A slope does turn a
      // body - through friction, which is tangential, and which is applied
      // after this on purpose.
      //
      // The same argument holds on a round world, with "up" read as "out from
      // the centre": the ground pushes a particle straight outward, and an
      // outward change of velocity has no moment about the outward axis, which
      // is the axis being corrected about. Friction is still what a slope
      // turns a jelly with, and is still applied after this.
      if (this.contactedComponents.has(this.correctedComponents[i])) continue;

      AngularMomentumCorrector.correctAbout(
        this.correctedGroups[i],
        this.angularAxes[i],
        this.angularTargetsY[i],
      );
    }
    // Friction is an external torque. Apply it after correcting internal solver drift,
    // so its change to angular momentum becomes the next step's target.
    this.applyFloorFriction(deltaTime);

    this.ageBonds(deltaTime);
    this.breakStretchedBonds();
    this.createBondsFromContacts();
    this.relaxShape(deltaTime);
    this.updateSleep(deltaTime);
  }

  /**
   * The lattice links a relaxing body forgets its shape along. Bonds are added
   * to the neighbourhood automatically, so a merged pair rounds as one lump
   * rather than as two blocks that happen to touch.
   */
  setRelaxationLinks(links: readonly DistanceConstraint[]): void {
    this.relaxationLinks = links;
  }

  /**
   * Links that forget their shape along with the relaxation links but take no
   * part in the smoothing: the diagonals.
   *
   * They have to forget too. A body whose structural links have gone soft is
   * still held in its original shape by the shear and bending network, and it
   * springs back to the shape it was built with however much clay the
   * structural links are made of. Keeping them out of the neighbourhood is
   * deliberate: smoothing a particle toward its diagonal neighbours as well
   * pulls the surface in much harder, and the body shrinks away from the shape
   * the rest volumes are holding.
   */
  setForgetLinks(links: readonly DistanceConstraint[]): void {
    this.forgetLinks = links;
  }

  /**
   * Clay, in two parts.
   *
   * Rest lengths creep toward the lengths the links actually have, so the body
   * stops pulling itself back to the shape it was built with: deformation
   * becomes permanent. Then each particle is drawn toward the average of its
   * neighbours, which is what rounds a corner or a seam off. An interior
   * particle already sits at that average and does not move, so only the
   * boundary changes.
   *
   * `shapeYield` and `shapeMemory` put the two halves of that on a dial. A
   * link under less strain than the yield forgets nothing, and a remembering
   * body's rest lengths are also drawn back toward the ones they started
   * with. Both default to clay's own behaviour, so a world that sets neither
   * is unchanged.
   *
   * Rest volumes are left alone on purpose. They are what stops the smoothing
   * from collapsing the body: the shape rounds out at constant volume.
   */
  private relaxShape(deltaTime: number): void {
    this.relaxStirred = false;
    if (!this._shapeRelaxationEnabled && this.flowingBodies.size === 0) return;
    if (this._shapeRelaxationRate === 0) return;
    if (
      this.relaxationLinks.length === 0
      && this.forgetLinks.length === 0
      && this.bonds.length === 0
    ) return;

    const rate = Math.min(1, this._shapeRelaxationRate * deltaTime);

    this.relaxIndex.clear();
    for (let i = 0; i < this.particles.length; i++) {
      this.relaxIndex.set(this.particles[i], i);
    }

    const needed = this.particles.length;
    if (this.relaxSums.length < needed * 3) {
      this.relaxSums = new Float64Array(needed * 3);
      this.relaxCounts = new Float64Array(needed);
      this.relaxStrains = new Float64Array(needed);
    }
    this.relaxSums.fill(0, 0, needed * 3);
    this.relaxCounts.fill(0, 0, needed);
    const holding = this._shapeYield > 0;
    if (holding) this.relaxStrains.fill(0, 0, needed);

    this.accumulateNeighbour(this.relaxationLinks);
    this.accumulateNeighbour(this.bonds);
    // The diagonals are not neighbours, but a body being twisted along one is
    // being worked on, and the smoothing should hear about it.
    if (holding) this.accumulateStrain(this.forgetLinks);

    for (let i = 0; i < needed; i++) {
      const count = this.relaxCounts[i];
      if (count === 0) continue;
      // Nothing here is being pushed hard enough to flow, so this part of the
      // body is not rounded off either. Without this the smoothing would melt
      // a body that is only standing there, and it could never be parked.
      if (holding && this.relaxStrains[i] <= this._shapeYield) continue;

      const particle = this.particles[i];
      if (particle.isFixed) continue;
      if (!this.flows(particle)) continue;
      // A parked body is left exactly where it was parked. Smoothing moves
      // particles without reconstructing a velocity, so without this a
      // sleeping lump would drift on in its sleep.
      if (this.isAsleep(particle)) continue;

      const base = i * 3;
      const moveX = (this.relaxSums[base] / count - particle.position.x) * rate;
      const moveY = (this.relaxSums[base + 1] / count - particle.position.y) * rate;
      const moveZ = (this.relaxSums[base + 2] / count - particle.position.z) * rate;
      particle.position.x += moveX;
      particle.position.y += moveY;
      particle.position.z += moveZ;

      if (
        Math.abs(moveX) > PhysicsWorld.RELAX_STILL
        || Math.abs(moveY) > PhysicsWorld.RELAX_STILL
        || Math.abs(moveZ) > PhysicsWorld.RELAX_STILL
      ) {
        this.relaxStirred = true;
      }
    }

    // Only now, against the shape the body actually has. Creeping first would
    // leave the rest lengths describing the shape before the smoothing, and
    // the solver would spend every step fighting back: the lump would never
    // stop trembling.
    this.creep(this.relaxationLinks, rate, holding);
    this.creep(this.forgetLinks, rate, holding);
  }

  /** Moves one set of rest lengths: away from the shape built, and back toward it. */
  private creep(
    links: readonly DistanceConstraint[],
    rate: number,
    holding: boolean,
  ): void {
    for (let i = 0; i < links.length; i++) {
      const link = links[i];
      if (this.isAsleep(link.particleA) || this.isAsleep(link.particleB)) continue;
      if (!this.flows(link.particleA) && !this.flows(link.particleB)) continue;

      const length = Math.hypot(
        link.particleB.position.x - link.particleA.position.x,
        link.particleB.position.y - link.particleA.position.y,
        link.particleB.position.z - link.particleA.position.z,
      );
      const rest = link.restLength;
      const flowed = this.flowByLink.get(link) ?? 1;
      // The length this link would have with no flow in it at all: the shape
      // the body was built in, at the size it has grown to.
      const home = rest / flowed;
      let next = rest;

      // Forgetting, but only past the yield: at zero every step of leftover
      // solver error counts as flow, which is clay as it has always been.
      if (!holding || rest === 0 || Math.abs(length - rest) / rest > this._shapeYield) {
        next = length;
      }

      // Remembering. The pull is toward the length this link was born with,
      // at the same rate the smoothing runs at, so one dial sets the speed of
      // both halves and the body gathers itself up over a breath or two.
      if (this._shapeMemory > 0) {
        next += (home - next) * this._shapeMemory * rate;
      }

      // However far it has flowed, a link stays within reach of the length it
      // was built with, so the lattice cannot be stretched into slivers.
      if (this._shapeStretchMost !== Infinity) {
        next = Math.min(
          home * this._shapeStretchMost,
          Math.max(home / this._shapeStretchMost, next),
        );
      }

      if (next !== rest) {
        link.restLength = next;
        if (home > 0) this.flowByLink.set(link, next / home);
        if (Math.abs(next - rest) > PhysicsWorld.RELAX_STILL) this.relaxStirred = true;
      }
    }
  }

  private accumulateNeighbour(links: readonly DistanceConstraint[]): void {
    for (const link of links) {
      const a = this.relaxIndex.get(link.particleA);
      const b = this.relaxIndex.get(link.particleB);
      if (a === undefined || b === undefined) continue;

      this.relaxSums[a * 3] += link.particleB.position.x;
      this.relaxSums[a * 3 + 1] += link.particleB.position.y;
      this.relaxSums[a * 3 + 2] += link.particleB.position.z;
      this.relaxCounts[a]++;

      this.relaxSums[b * 3] += link.particleA.position.x;
      this.relaxSums[b * 3 + 1] += link.particleA.position.y;
      this.relaxSums[b * 3 + 2] += link.particleA.position.z;
      this.relaxCounts[b]++;

      if (this._shapeYield === 0) continue;
      this.noteStrain(link, a, b);
    }
  }

  /**
   * Which part of the body is being worked on hard enough to flow. Only asked
   * while there is a yield to compare it with: at zero every link counts, and
   * the body softens everywhere as it always has.
   */
  private accumulateStrain(links: readonly DistanceConstraint[]): void {
    for (const link of links) {
      const a = this.relaxIndex.get(link.particleA);
      const b = this.relaxIndex.get(link.particleB);
      if (a === undefined || b === undefined) continue;
      this.noteStrain(link, a, b);
    }
  }

  private noteStrain(link: DistanceConstraint, a: number, b: number): void {
    const strain = this.strainOf(link);
    if (strain > this.relaxStrains[a]) this.relaxStrains[a] = strain;
    if (strain > this.relaxStrains[b]) this.relaxStrains[b] = strain;
  }

  /** Whether the body this particle belongs to is one of the flowing ones. */
  private flows(particle: Particle): boolean {
    if (this._shapeRelaxationEnabled) return true;

    const bodyId = this.bodyOf.get(particle);

    return bodyId !== undefined && this.flowingBodies.has(bodyId);
  }

  /** How far a link is from its rest length, as a fraction of it. */
  private strainOf(link: DistanceConstraint): number {
    const rest = link.restLength;
    if (rest === 0) return Infinity;

    const length = Math.hypot(
      link.particleB.position.x - link.particleA.position.x,
      link.particleB.position.y - link.particleA.position.y,
      link.particleB.position.z - link.particleA.position.z,
    );

    return Math.abs(length - rest) / rest;
  }

  /** Groups bodies joined by bonds, so a merged pair is corrected as one body. */
  private buildComponents(): void {
    this.componentParent.clear();

    for (const bodyId of this.bodies.keys()) {
      this.componentParent.set(bodyId, bodyId);
    }

    for (const bond of this.bonds) {
      const a = this.bodyOf.get(bond.particleA);
      const b = this.bodyOf.get(bond.particleB);
      if (a === undefined || b === undefined) continue;
      this.uniteComponents(a, b);
    }
  }

  private componentRootOf(bodyId: string): string {
    let root = bodyId;

    for (;;) {
      const parent = this.componentParent.get(root);
      if (parent === undefined || parent === root) return root;
      root = parent;
    }
  }

  private uniteComponents(a: string, b: string): void {
    const rootA = this.componentRootOf(a);
    const rootB = this.componentRootOf(b);
    if (rootA !== rootB) this.componentParent.set(rootB, rootA);
  }

  /** One correction target per component, captured before the solver runs. */
  private buildCorrectionGroups(): void {
    this.correctedGroups.length = 0;
    this.correctedComponents.length = 0;
    this.angularTargetsY.length = 0;
    this.angularAxes.length = 0;
    this.componentIndex.clear();
    this.disabledComponents.clear();

    if (!this.angularMomentumCorrectionEnabled) return;

    // Grabbing one body excludes its whole component: the pull is external.
    for (const bodyId of this.correctionDisabledBodies) {
      if (this.bodies.has(bodyId)) {
        this.disabledComponents.add(this.componentRootOf(bodyId));
      }
    }

    for (const [bodyId, group] of this.bodies) {
      if (this.isResting(bodyId)) continue;

      const root = this.componentRootOf(bodyId);
      if (this.disabledComponents.has(root)) continue;

      let index = this.componentIndex.get(root);

      if (index === undefined) {
        index = this.correctedGroups.length;
        this.componentIndex.set(root, index);
        this.correctedGroups.push([]);
        this.correctedComponents.push(root);
        this.angularTargetsY.push(0);
        this.angularAxes.push(new Vector3(0, 1, 0));
      }

      for (const particle of group) this.correctedGroups[index].push(particle);
    }

    for (let i = 0; i < this.correctedGroups.length; i++) {
      const group = this.correctedGroups[i];
      const momentum = PhysicsDiagnostics.calculateAngularMomentum(group);

      if (!this.roundWorld) {
        this.angularAxes[i].set(0, 1, 0);
        this.angularTargetsY[i] = momentum.y;
        continue;
      }

      // The component's own up. Measured once here and reused when the
      // correction is applied: a target taken about one axis cannot be
      // restored about another. The axis turns by about 0.0004 radians over a
      // step at walking pace, which is far below what the correction resolves.
      const centre = PhysicsDiagnostics.calculateCenterOfMass(group);

      this.downAt(centre, this.angularAxes[i]).multiplyScalar(-1);
      this.angularTargetsY[i] = momentum.dot(this.angularAxes[i]);
    }
  }

  private ageBonds(deltaTime: number): void {
    for (const bond of this.bonds) bond.advance(deltaTime);
  }

  private breakStretchedBonds(): void {
    for (let i = this.bonds.length - 1; i >= 0; i--) {
      if (this.bonds[i].isBroken()) this.removeBondAt(i);
    }
  }

  private removeBondAt(index: number): void {
    const bond = this.bonds[index];
    this.bonds.splice(index, 1);
    this.forgetBond(bond.particleA, bond.particleB);
    this.forgetBond(bond.particleB, bond.particleA);
  }

  private forgetBond(from: Particle, to: Particle): void {
    const partners = this.bondPartners.get(from);
    if (!partners) return;

    partners.delete(to);
    // Dropped entirely, so "has a bond" never reads true for an empty set.
    if (partners.size === 0) this.bondPartners.delete(from);
  }

  /**
   * Bonds are made after the positions are final, so a bond's rest length is
   * the distance the contact actually settled at.
   */
  private createBondsFromContacts(): void {
    if (!this.bodyBondingEnabled) return;

    for (let i = 0; i < this.contactFirst.length; i++) {
      const first = this.contactFirst[i];
      const second = this.contactSecond[i];

      if (this.bondPartners.get(first)?.has(second)) continue;

      const bond = new BondConstraint(first, second, this.bondSettings);
      this.bonds.push(bond);
      this.rememberBond(first, second, bond);
      this.rememberBond(second, first, bond);
    }
  }

  private rememberBond(from: Particle, to: Particle, bond: BondConstraint): void {
    const partners = this.bondPartners.get(from);
    if (partners) partners.set(to, bond);
    else this.bondPartners.set(from, new Map([[to, bond]]));
  }

  private dropBondsOf(particle: Particle): void {
    for (let i = this.bonds.length - 1; i >= 0; i--) {
      if (this.bonds[i].containsParticle(particle)) this.removeBondAt(i);
    }
    this.bondPartners.delete(particle);
  }

  /**
   * Which way is down at a point, on whatever shape of world this is.
   *
   * Written into `into` and returned, as a unit vector.
   */
  private downAt(point: Vector3, into: Vector3): Vector3 {
    const round = this.roundWorld;

    if (!round) return into.set(0, -1, 0);

    into.copy(point).sub(round.centre);

    // Dead on the centre there is no direction to fall in. Nothing can stand
    // there anyway, so pick one rather than returning a zero vector that
    // would turn into NaN downstream.
    if (into.lengthSquared() <= 0) return into.set(0, -1, 0);

    return into.normalize().multiplyScalar(-1);
  }

  /** Fills `roundDown` with one down direction per body, for this step. */
  private refreshRoundGravity(): void {
    this.roundDown.clear();
    if (!this.roundWorld) return;

    for (const [, group] of this.bodies) {
      if (group.length === 0) continue;

      const centre = PhysicsDiagnostics.calculateCenterOfMass(group);
      const down = this.downAt(centre, new Vector3());

      // The same vector for every particle of the body, on purpose.
      for (const particle of group) this.roundDown.set(particle, down);
    }
  }

  /** How far the ground is from the centre, out along a point's direction. */
  private surfaceRadiusTowards(point: Vector3): number {
    const round = this.roundWorld;
    if (!round) return 0;

    this.roundVector.copy(point).sub(round.centre);

    const found = round.radiusAt(
      this.roundVector.x,
      this.roundVector.y,
      this.roundVector.z,
    );

    return Number.isFinite(found) ? found : 0;
  }

  /** How high the floor is under a point. */
  floorAt(x: number, z: number): number {
    if (!this.floorField) return this.floorHeight;

    const found = this.floorField(x, z);

    return Number.isFinite(found) ? found : this.floorHeight;
  }

  private applyFloorFriction(deltaTime: number): void {
    if (!this.floorCollisionEnabled || this.floorFriction === 0) return;
    for (const [particle, normalCorrection] of this.floorNormalCorrections) {
      if (particle.isFixed) continue;

      if (this.roundWorld) {
        // Tangential is "across the ground" here, which is everything except
        // the part along the outward direction.
        const out = this.roundNormal
          .copy(particle.position)
          .sub(this.roundWorld.centre);
        const distance = out.length();

        if (distance <= 0) continue;
        out.multiplyScalar(1 / distance);

        if (distance > this.surfaceRadiusTowards(particle.position) + 1e-8) continue;

        const along = particle.velocity.dot(out);
        const tangentX = particle.velocity.x - along * out.x;
        const tangentY = particle.velocity.y - along * out.y;
        const tangentZ = particle.velocity.z - along * out.z;
        const speed = Math.hypot(tangentX, tangentY, tangentZ);

        if (speed === 0) continue;

        // The same Coulomb impulse as the flat floor, bounded the same way.
        const reduction = Math.min(
          1,
          this.floorFriction * normalCorrection / (deltaTime * speed),
        );

        particle.velocity.x -= tangentX * reduction;
        particle.velocity.y -= tangentY * reduction;
        particle.velocity.z -= tangentZ * reduction;
        continue;
      }

      const floor = this.floorAt(particle.position.x, particle.position.z);
      if (particle.position.y > floor + 1e-8) continue;
      const speed = Math.hypot(particle.velocity.x, particle.velocity.z);
      if (speed === 0) continue;
      // Coulomb velocity impulse, bounded by the normal contact correction / dt.
      const reduction = Math.min(1, this.floorFriction * normalCorrection / (deltaTime * speed));
      particle.velocity.x *= 1 - reduction;
      particle.velocity.z *= 1 - reduction;
    }
  }

  /**
   * Pushes overlapping particles of different bodies apart, treating each as a
   * sphere of `bodyCollisionRadius`. Particles of the same body are skipped:
   * they sit closer together than one diameter at rest, and self collision is
   * a separate problem.
   *
   * Contact resolution is positional, like the floor's. At this lattice
   * resolution the particles are the only colliders, so two surfaces can pass
   * a little into each other between particles.
   */
  private solveBodyCollisions(): void {
    if (!this.bodyCollisionEnabled) return;
    if (this.bodies.size < 2) return;

    const groups = this.bodyGroupList;
    const ids = this.bodyIdList;

    this.computeBodyBounds(groups, ids);

    for (let a = 0; a < groups.length; a++) {
      for (let b = a + 1; b < groups.length; b++) {
        // Broad phase: most of the time the bodies are nowhere near each other.
        if (!this.boundsOverlap(a, b)) continue;

        // Two spheres touch at the sum of their radii.
        const diameter = this.bodyCollisionRadiusOf(ids[a])
          + this.bodyCollisionRadiusOf(ids[b]);
        const rootA = this.componentRootOf(ids[a]);
        const rootB = this.componentRootOf(ids[b]);
        // Bonded bodies share a component, so their contact is an internal force.
        const external = rootA !== rootB;

        // The box around the second body as it stands now, not the one from the
        // start of the step: pairs solved before this one have moved it. A
        // particle further than one diameter outside cannot touch anything in
        // there, which saves the inner loop over all 64 of them.
        //
        // Separating a pair moves the second body too, so the box is measured
        // again before the next particle whenever that has happened. It is
        // therefore exact at the moment each particle is tested, and a
        // particle more than one diameter outside it cannot reach anything in
        // there however the rest of the pair turns out.
        let stale = true;
        let nearMinX = 0, nearMinY = 0, nearMinZ = 0;
        let nearMaxX = 0, nearMaxY = 0, nearMaxZ = 0;

        for (const first of groups[a]) {
          if (stale) {
            this.measureGroup(groups[b], this.pairBox);
            nearMinX = this.pairBox[0] - diameter;
            nearMinY = this.pairBox[1] - diameter;
            nearMinZ = this.pairBox[2] - diameter;
            nearMaxX = this.pairBox[3] + diameter;
            nearMaxY = this.pairBox[4] + diameter;
            nearMaxZ = this.pairBox[5] + diameter;
            stale = false;
          }

          const reach = first.predictedPosition;
          if (reach.x < nearMinX || reach.x > nearMaxX) continue;
          if (reach.y < nearMinY || reach.y > nearMaxY) continue;
          if (reach.z < nearMinZ || reach.z > nearMaxZ) continue;

          for (const second of groups[b]) {
            if (!this.separate(first, second, diameter)) continue;

            stale = true;

            if (external) {
              // A sleeping body still has to answer for being hit.
              this.wakeBody(ids[a]);
              this.wakeBody(ids[b]);
              this.contactedBodies.add(ids[a]);
              this.contactedBodies.add(ids[b]);
              this.contactedComponents.add(rootA);
              this.contactedComponents.add(rootB);
            }

            if (this.bodyBondingEnabled) {
              this.contactFirst.push(first);
              this.contactSecond.push(second);
            }
          }
        }

        // Particle repulsion alone cannot undo a body that was pushed inside
        // another: a particle sitting in a cell of the other lattice is
        // surrounded on all sides, so the pushes cancel and it stays put.
        // Both directions every time: `||` would skip the second.
        // Measuring each body's box again is far cheaper than bounding all 162
        // tetrahedra of the other one. A body whose particles are all outside
        // the other's box has none inside a tetrahedron of it either, so the
        // push would find nothing to do.
        this.measureGroup(groups[b], this.pairBox);
        const pushedA = this.anyInsideBox(groups[a], this.pairBox)
          ? this.pushOutOfBody(
            groups[a], this.bodyTetList[b], this.bodyCollisionRadiusOf(ids[b]),
          )
          : false;

        this.measureGroup(groups[a], this.pairBox);
        const pushedB = this.anyInsideBox(groups[b], this.pairBox)
          ? this.pushOutOfBody(
            groups[b], this.bodyTetList[a], this.bodyCollisionRadiusOf(ids[a]),
          )
          : false;
        const pushed = pushedA || pushedB;

        if (pushed && external) {
          this.wakeBody(ids[a]);
          this.wakeBody(ids[b]);
          this.contactedBodies.add(ids[a]);
          this.contactedBodies.add(ids[b]);
          this.contactedComponents.add(rootA);
          this.contactedComponents.add(rootB);
        }
      }
    }
  }

  /**
   * Cached: rebuilding this every step allocated enough to show up as garbage
   * collection in a profile. The tetrahedra only change when bodies or
   * constraints do.
   */
  private tetsOf(bodyId: string, group: readonly Particle[]): VolumeConstraint[] {
    this.refreshConstraintCache(bodyId, group);
    return this.tetCache.get(bodyId) ?? [];
  }

  private invalidateConstraintCache(): void {
    // Counts do not identify topology: replacements may have exactly the same
    // sizes while referring to entirely different constraints and particles.
    this.tetCache.clear();
    this.bodyDistanceCache.clear();
    this.bodyVolumeCache.clear();
  }

  private refreshConstraintCache(bodyId: string, group: readonly Particle[]): void {
    if (this.tetCache.has(bodyId)) return;

    const owned = new Set(group);

    this.tetCache.set(
      bodyId,
      this.volumeConstraints.filter((tet) => owned.has(tet.particleA)),
    );
    this.bodyVolumeCache.set(bodyId, this.tetCache.get(bodyId) ?? []);
    this.bodyDistanceCache.set(
      bodyId,
      this.distanceConstraints.filter((link) => owned.has(link.particleA)),
    );
  }

  /**
   * Moves intruding particles back out of the body the tetrahedra describe.
   *
   * Direction is away from that body's middle. A particle deep inside has no
   * usable contact normal, and for a jelly-shaped blob outward from the middle
   * always leads to the surface. Welded particles are left alone: they belong
   * inside the other body.
   */
  private pushOutOfBody(
    intruders: readonly Particle[],
    tets: readonly VolumeConstraint[],
    step: number,
  ): boolean {
    if (tets.length === 0) return false;

    this.computeTetBounds(tets);
    const bounds = this.tetBounds;
    const union = this.tetUnion;

    const insideMinX = union[0];
    const insideMinY = union[1];
    const insideMinZ = union[2];
    const insideMaxX = union[3];
    const insideMaxY = union[4];
    const insideMaxZ = union[5];

    let centerX = 0;
    let centerY = 0;
    let centerZ = 0;
    // Nothing has moved yet when the first candidate turns up, so working the
    // centre out there gives the same value as working it out up front - and
    // most pairs barely overlap, so it is usually never needed at all.
    let haveCenter = false;

    let moved = false;

    for (const intruder of intruders) {
      if (intruder.isFixed) continue;
      if (this.bondPartners.has(intruder)) continue;

      const position = intruder.predictedPosition;
      // Outside the body as a whole: it cannot be inside any one tetrahedron.
      if (position.x < insideMinX || position.x > insideMaxX) continue;
      if (position.y < insideMinY || position.y > insideMaxY) continue;
      if (position.z < insideMinZ || position.z > insideMaxZ) continue;

      if (!haveCenter) {
        for (const tet of tets) {
          centerX += tet.particleA.predictedPosition.x;
          centerY += tet.particleA.predictedPosition.y;
          centerZ += tet.particleA.predictedPosition.z;
        }

        centerX /= tets.length;
        centerY /= tets.length;
        centerZ /= tets.length;
        haveCenter = true;
      }

      const tet = this.findContainingTet(intruder, tets, bounds);
      if (!tet) continue;

      let dx = position.x - centerX;
      let dy = position.y - centerY;
      let dz = position.z - centerZ;

      const length = Math.hypot(dx, dy, dz);

      if (length < 1e-9) {
        dx = 0;
        dy = 1;
        dz = 0;
      } else {
        dx /= length;
        dy /= length;
        dz /= length;
      }

      const hosts = [tet.particleA, tet.particleB, tet.particleC, tet.particleD];
      let hostInverseMass = 0;
      for (const host of hosts) hostInverseMass += host.inverseMass;
      hostInverseMass /= hosts.length;

      const total = intruder.inverseMass + hostInverseMass;
      if (total === 0) continue;

      const outward = (intruder.inverseMass / total) * step;
      const inward = (hostInverseMass / total) * step / hosts.length;

      position.x += dx * outward;
      position.y += dy * outward;
      position.z += dz * outward;

      for (const host of hosts) {
        host.predictedPosition.x -= dx * inward;
        host.predictedPosition.y -= dy * inward;
        host.predictedPosition.z -= dz * inward;
      }

      moved = true;
    }

    return moved;
  }

  /** Scratch box for the pair being solved. */
  private readonly pairBox = [0, 0, 0, 0, 0, 0];

  /** The box around a body's particles as they stand right now. */
  private measureGroup(group: readonly Particle[], into: number[]): void {
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    for (const particle of group) {
      const { x, y, z } = particle.predictedPosition;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }

    into[0] = minX;
    into[1] = minY;
    into[2] = minZ;
    into[3] = maxX;
    into[4] = maxY;
    into[5] = maxZ;
  }

  private anyInsideBox(group: readonly Particle[], box: readonly number[]): boolean {
    for (const particle of group) {
      const { x, y, z } = particle.predictedPosition;
      if (x < box[0] || x > box[3]) continue;
      if (y < box[1] || y > box[4]) continue;
      if (z < box[2] || z > box[5]) continue;
      return true;
    }

    return false;
  }

  private computeTetBounds(tets: readonly VolumeConstraint[]): void {
    const bounds = this.tetBounds;
    const union = this.tetUnion;
    bounds.length = tets.length * 6;
    let unionMinX = Infinity, unionMinY = Infinity, unionMinZ = Infinity;
    let unionMaxX = -Infinity, unionMaxY = -Infinity, unionMaxZ = -Infinity;

    for (let i = 0; i < tets.length; i++) {
      const tet = tets[i];
      const corners = [tet.particleA, tet.particleB, tet.particleC, tet.particleD];
      const base = i * 6;

      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

      for (const corner of corners) {
        const { x, y, z } = corner.predictedPosition;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (z < minZ) minZ = z;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        if (z > maxZ) maxZ = z;
      }

      bounds[base] = minX;
      bounds[base + 1] = minY;
      bounds[base + 2] = minZ;
      bounds[base + 3] = maxX;
      bounds[base + 4] = maxY;
      bounds[base + 5] = maxZ;

      if (minX < unionMinX) unionMinX = minX;
      if (minY < unionMinY) unionMinY = minY;
      if (minZ < unionMinZ) unionMinZ = minZ;
      if (maxX > unionMaxX) unionMaxX = maxX;
      if (maxY > unionMaxY) unionMaxY = maxY;
      if (maxZ > unionMaxZ) unionMaxZ = maxZ;
    }

    union[0] = unionMinX;
    union[1] = unionMinY;
    union[2] = unionMinZ;
    union[3] = unionMaxX;
    union[4] = unionMaxY;
    union[5] = unionMaxZ;
  }

  private findContainingTet(
    particle: Particle,
    tets: readonly VolumeConstraint[],
    bounds: readonly number[],
  ): VolumeConstraint | null {
    const { x, y, z } = particle.predictedPosition;

    for (let i = 0; i < tets.length; i++) {
      const base = i * 6;

      // The box test throws out almost every tetrahedron for a few comparisons.
      if (x < bounds[base] || x > bounds[base + 3]) continue;
      if (y < bounds[base + 1] || y > bounds[base + 4]) continue;
      if (z < bounds[base + 2] || z > bounds[base + 5]) continue;

      const tet = tets[i];
      if (tet.containsParticle(particle)) continue;
      if (PhysicsWorld.pointInTetrahedron(x, y, z, tet)) return tet;
    }

    return null;
  }

  /** Same sign on all four faces means the point is on the inside of each. */
  private static pointInTetrahedron(
    x: number, y: number, z: number, tet: VolumeConstraint,
  ): boolean {
    const a = tet.particleA.predictedPosition;
    const b = tet.particleB.predictedPosition;
    const c = tet.particleC.predictedPosition;
    const d = tet.particleD.predictedPosition;

    const whole = orient(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z);
    if (whole === 0) return false;

    const sign = whole > 0 ? 1 : -1;

    return sign * orient(x, y, z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z) >= 0
      && sign * orient(a.x, a.y, a.z, x, y, z, c.x, c.y, c.z, d.x, d.y, d.z) >= 0
      && sign * orient(a.x, a.y, a.z, b.x, b.y, b.z, x, y, z, d.x, d.y, d.z) >= 0
      && sign * orient(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, x, y, z) >= 0;
  }

  /** Six numbers per body: min x, y, z then max x, y, z, grown by its radius. */
  private computeBodyBounds(
    groups: readonly Particle[][],
    ids: readonly string[],
  ): void {
    this.bodyBounds.length = groups.length * 6;

    for (let i = 0; i < groups.length; i++) {
      const base = i * 6;
      const radius = this.bodyCollisionRadiusOf(ids[i]);
      let minX = Infinity, minY = Infinity, minZ = Infinity;
      let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

      for (const particle of groups[i]) {
        const { x, y, z } = particle.predictedPosition;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (z < minZ) minZ = z;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        if (z > maxZ) maxZ = z;
      }

      this.bodyBounds[base] = minX - radius;
      this.bodyBounds[base + 1] = minY - radius;
      this.bodyBounds[base + 2] = minZ - radius;
      this.bodyBounds[base + 3] = maxX + radius;
      this.bodyBounds[base + 4] = maxY + radius;
      this.bodyBounds[base + 5] = maxZ + radius;
    }
  }

  private boundsOverlap(a: number, b: number): boolean {
    const i = a * 6;
    const j = b * 6;

    return this.bodyBounds[i] <= this.bodyBounds[j + 3]
      && this.bodyBounds[j] <= this.bodyBounds[i + 3]
      && this.bodyBounds[i + 1] <= this.bodyBounds[j + 4]
      && this.bodyBounds[j + 1] <= this.bodyBounds[i + 4]
      && this.bodyBounds[i + 2] <= this.bodyBounds[j + 5]
      && this.bodyBounds[j + 2] <= this.bodyBounds[i + 5];
  }

  /** Moves two overlapping particles apart by inverse mass. True when they touched. */
  private separate(first: Particle, second: Particle, diameter: number): boolean {
    const totalInverseMass = first.inverseMass + second.inverseMass;
    if (totalInverseMass === 0) return false;

    let dx = second.predictedPosition.x - first.predictedPosition.x;
    let dy = second.predictedPosition.y - first.predictedPosition.y;
    let dz = second.predictedPosition.z - first.predictedPosition.z;

    const distanceSquared = dx * dx + dy * dy + dz * dz;
    // Cheap filter first: no pair is held further apart than one diameter.
    if (distanceSquared >= diameter * diameter) return false;

    // A bonded pair answers to its bond, which shortens as it matures to pull
    // the surfaces flush. Using the bond's own rest length as the contact
    // distance keeps the two from fighting, while still stopping the pair from
    // passing through each other while the bond is young.
    const bond = this.bondPartners.get(first)?.get(second);
    const reach = bond ? bond.restLength : diameter;

    if (reach <= 0 || distanceSquared >= reach * reach) return false;

    let distance = Math.sqrt(distanceSquared);

    if (distance < 1e-9) {
      // Exactly coincident particles have no contact normal; pick one axis.
      dx = 0;
      dy = 1;
      dz = 0;
      distance = 0;
    } else {
      dx /= distance;
      dy /= distance;
      dz /= distance;
    }

    const overlap = reach - distance;
    const firstShare = (first.inverseMass / totalInverseMass) * overlap;
    const secondShare = (second.inverseMass / totalInverseMass) * overlap;

    first.predictedPosition.x -= dx * firstShare;
    first.predictedPosition.y -= dy * firstShare;
    first.predictedPosition.z -= dz * firstShare;

    second.predictedPosition.x += dx * secondShare;
    second.predictedPosition.y += dy * secondShare;
    second.predictedPosition.z += dz * secondShare;

    return true;
  }

  private solveConstraints(deltaTime: number, reverse: boolean = false): void {
    // Distance, then volume, then the rest, mirrored on a reverse sweep. For
    // one jelly this is the order the lattice was built in, so a single jelly
    // behaves exactly as before; with several, the interleaving across bodies
    // changes and their results shift a little.
    const awake = this.awakeBodyIds;

    if (reverse) {
      for (let i = this.otherConstraints.length - 1; i >= 0; i--) {
        this.otherConstraints[i].solve(deltaTime);
      }
      for (let b = awake.length - 1; b >= 0; b--) {
        const group = this.bodyVolumeCache.get(awake[b]) ?? [];
        for (let i = group.length - 1; i >= 0; i--) group[i].solve(deltaTime);
      }
      for (let b = awake.length - 1; b >= 0; b--) {
        const group = this.bodyDistanceCache.get(awake[b]) ?? [];
        for (let i = group.length - 1; i >= 0; i--) group[i].solve(deltaTime);
      }
      return;
    }

    for (let b = 0; b < awake.length; b++) {
      const group = this.bodyDistanceCache.get(awake[b]) ?? [];
      for (let i = 0; i < group.length; i++) group[i].solve(deltaTime);
    }
    for (let b = 0; b < awake.length; b++) {
      const group = this.bodyVolumeCache.get(awake[b]) ?? [];
      for (let i = 0; i < group.length; i++) group[i].solve(deltaTime);
    }
    for (let i = 0; i < this.otherConstraints.length; i++) {
      this.otherConstraints[i].solve(deltaTime);
    }
  }

  private predictPositions(deltaTime: number): void {
    for (const particle of this.particles) {
      if (this.isAsleep(particle)) continue;

      particle.previousPosition.copy(particle.position);

      if (particle.isFixed) {
        particle.velocity.set(0, 0, 0);
        particle.predictedPosition.copy(particle.position);
        continue;
      }

      // 중력 적용
      if (this.roundWorld) {
        // Toward the centre, at the strength the flat world's gravity has.
        // A body falls as one: see `roundDown`.
        const down = this.roundDown.get(particle)
          ?? this.downAt(particle.position, this.roundNormal);

        particle.velocity.add(
          this.tempVector
            .copy(down)
            .multiplyScalar(this.gravity.length() * deltaTime),
        );
      } else {
        particle.velocity.add(
          this.tempVector
            .copy(this.gravity)
            .multiplyScalar(deltaTime),
        );
      }

      // 다음 위치 예측
      particle.predictedPosition
        .copy(particle.position)
        .add(
          this.tempVector
            .copy(particle.velocity)
            .multiplyScalar(deltaTime),
        );
    }
  }

  private updatePositions(deltaTime: number): void {
    for (const particle of this.particles) {
      if (particle.isFixed || this.isAsleep(particle)) {
        continue;
      }

      // 위치 변화량을 기반으로 속도 재계산
      particle.velocity
        .copy(particle.predictedPosition)
        .sub(particle.position)
        .multiplyScalar(1 / deltaTime);

      // 최종 위치 확정
      particle.position.copy(particle.predictedPosition);
    }
  }

  /**
   * Keeps every particle inside the arena. The walls are upright and have no
   * friction of their own, so they only stop sideways motion.
   */
  private solveWallCollision(): void {
    if (!this.wallCollisionEnabled) return;

    const limit = this._wallHalfExtent;

    for (const particle of this.particles) {
      if (particle.isFixed) continue;

      const position = particle.predictedPosition;

      if (position.x < -limit) position.x = -limit;
      else if (position.x > limit) position.x = limit;

      if (position.z < -limit) position.z = -limit;
      else if (position.z > limit) position.z = limit;
    }
  }

  private solveFloorCollision(): void {
    if (!this.floorCollisionEnabled) {
      return;
    }

    for (const particle of this.particles) {
      if (particle.isFixed) {
        continue;
      }

      if (this.roundWorld) {
        // The same contact as the flat one, measured outward from the centre
        // instead of upward: the ground is a radius here, not a height.
        const centre = this.roundWorld.centre;
        const out = this.roundVector
          .copy(particle.predictedPosition)
          .sub(centre);
        const distance = out.length();

        if (distance <= 0) continue;

        const ground = this.surfaceRadiusTowards(particle.predictedPosition);

        if (distance < ground) {
          if (this.floorFriction > 0) {
            const correction = ground - distance;
            this.floorNormalCorrections.set(
              particle,
              (this.floorNormalCorrections.get(particle) ?? 0) + correction,
            );
          }

          // Straight out to the surface, which is the shortest way out and
          // the reason the angular-momentum correction needs no exception.
          particle.predictedPosition
            .copy(out)
            .multiplyScalar(ground / distance)
            .add(centre);
        }

        continue;
      }

      // The floor under this particle, not under the body: a jelly lying
      // across a crater wall is held up by whichever part of it is on the
      // high side, which is how it ends up tipped.
      const floor = this.floorAt(particle.predictedPosition.x, particle.predictedPosition.z);

      if (particle.predictedPosition.y < floor) {
        if (this.floorFriction > 0) {
          const correction = floor - particle.predictedPosition.y;
          this.floorNormalCorrections.set(particle, (this.floorNormalCorrections.get(particle) ?? 0) + correction);
        }
        particle.predictedPosition.y = floor;
      }
    }
  }
}
