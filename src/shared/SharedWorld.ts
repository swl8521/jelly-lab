import { SimulationSession } from "../engine/SimulationSession";
import {
  DEMO_BODY_COLLISION_RADIUS, DEMO_JELLY_CENTERS,
} from "../physics/createDemoSimulation";
import { JellyGrowth } from "../physics/JellyGrowth";
import { DIVISION_FACTOR, planJellyDivision } from "../physics/JellyDivision";
import { JellyPieces, type JellyPiece } from "../physics/JellyPieces";
import {
  DEFAULT_SHARED_ROOM_BOUNDS, DEFAULT_WORLD_BOUNDS,
  MAX_VISIBLE_BODIES, MAX_WORLD_HALF_EXTENT,
  coordinateLimitFor, isInsideWorld, type WorldBounds,
} from "../physics/WorldBounds";
import { GrabConstraint } from "../physics/constraints/GrabConstraint";
import { Vector3 } from "../physics/math/Vector3";
import {
  cellKeyOf, cellOf, distanceToCell, isWithinInterest, type AoiCell,
} from "./aoi";
import type { Particle } from "../physics/Particle";

// The server sends snapshots as bytes, and loads this module as one bundle.
export { decodeSnapshot, encodeSnapshot } from "./snapshotCodec";

export interface SharedBodySnapshot {
  id: string;
  /** Opaque number for the client that owns this jelly; 0 means nobody. */
  owner: number;
  /** Chosen colour, or null to let the viewer use the owner's own. */
  color: number | null;
  positions: number[];
  /** Edge length relative to the size it was built at. */
  scale: number;
  /** Morsels eaten since creation or its latest division. */
  fed: number;
}

export interface SharedSnapshot {
  version: 4;
  epoch: number;
  sequence: number;
  step: number;
  simulationTime: number;
  stepMs: number;
  bodies: SharedBodySnapshot[];
  /** Morsels on the floor; touching one makes a jelly bigger. */
  pieces: JellyPiece[];
  /** How many morsels take a jelly from its built size to the limit. */
  piecesToFull: number;
  /** The widest a jelly in this room may get, along one edge. */
  scaleLimit: number;
  /** Capability marker: absent on a running server from before automatic division. */
  divisionAt?: number;
  /**
   * Half the width of the world, so the viewer draws the room the server is
   * actually running. Capability marker: absent on a server from before the
   * size became a variable, and the default arena is assumed then.
   */
  halfExtent?: number;
  /** Only in the first message to a client: which owner number it is. */
  you?: number;
  /**
   * This message holds only what is near: whatever it leaves out is still
   * there, and the viewer keeps the last it was told. Absent on a complete
   * message, which is also what a room with no far ring always sends.
   */
  near?: true;
}

/** The closest two jellies may be placed: a jelly is one wide, plus a little air. */
const SPAWN_SPACING = 1.2;

/**
 * How far apart the room would rather place them.
 *
 * Measured rather than chosen for looks. What a step costs is not how many
 * jellies a room holds but how many are awake, and a jelly shoved by its
 * neighbour wakes it. Dragging one jelly through sixteen standing 1.2 apart
 * wakes 10.5 of them and costs 7.1ms a step; the same sixteen standing 3
 * apart wake 3.8 and cost 2.1ms, which is what eight used to cost. Spread
 * out, twenty-four cost less than eight packed together.
 *
 * It is a preference, not a rule: a room with nowhere roomy left places the
 * next arrival close rather than turning it away.
 */
const SPAWN_BREATHING_ROOM = 3;

/**
 * Morsels per square of floor: six over the first arena's floor, which was
 * ten wide. A wider room scatters more of them rather than the same six, so
 * widening the room does not quietly make growing slower.
 */
const MORSEL_DENSITY = 6 / 10 ** 2;

/** However wide a room is, this many morsels at most: a message carries them all. */
const MAX_MORSELS = 48;

/** How many morsels a floor of this reach holds, at the density above. */
function morselsFor(extent: number): number {
  const spread = Math.round(MORSEL_DENSITY * (2 * extent) ** 2);
  return Math.min(MAX_MORSELS, Math.max(1, spread));
}

/** Speed one keyboard push adds, and the most a jelly can be pushed to. */
const PUSH_SPEED = 0.45;
const MAX_PUSH_SPEED = 4;

/** Manually added starter jellies per client. Automatic division may exceed this, within the room cap. */
export const JELLIES_PER_CLIENT = 1;

/**
 * One authoritative world, independent of client count and tab visibility.
 *
 * Ownership is by opaque token: the transport decides how a client proves it
 * holds one, and this class only ever sees the token as a key. Owner numbers
 * are what other clients see, so a token is never broadcast.
 */
export class SharedWorld {
  /** How big this world is. Everything that used to read a constant asks it. */
  readonly bounds: WorldBounds;
  private readonly session: SimulationSession;
  private readonly ownerByBody = new Map<string, string>();
  private readonly grabs = new Map<
    string,
    { bodyId: string; constraint: GrabConstraint; drag?: string }
  >();
  /**
   * The last pull each client let go of.
   *
   * Messages of one pull can arrive out of order: a move sent just before the
   * release can land just after it. Without this the server would read that
   * move as the start of a new pull and the jelly would hang in the air with
   * nobody holding it.
   */
  private readonly endedDrags = new Map<string, string>();
  private readonly colorByBody = new Map<string, number>();
  private readonly growth = new JellyGrowth();
  private readonly pieces: JellyPieces;
  private readonly ownerNumbers = new Map<string, number>();
  private nextOwnerNumber = 1;
  private epoch = 0;
  private sequence = 0;
  private step = 0;
  private stepMs = 0;

  /**
   * `random` is for tests: where the morsels land decides which jelly grows,
   * so two rooms only behave alike if they scatter them alike. `bounds` is
   * how big the world is; it defaults to the shared room's own size, which is
   * wider than the lab's arena because sixteen jellies have to stand apart.
   */
  constructor(options: { random?: () => number; bounds?: WorldBounds } = {}) {
    this.bounds = options.bounds ?? DEFAULT_SHARED_ROOM_BOUNDS;
    this.session = new SimulationSession();
    // Morsels stay off the rim, where a jelly cannot reach past the wall.
    const reach = Math.max(1, this.bounds.halfExtent - 2);
    this.pieces = new JellyPieces({
      extent: reach,
      count: morselsFor(reach),
      random: options.random,
    });

    const world = this.session.simulation.world;
    world.wallHalfExtent = this.bounds.halfExtent;
    world.wallCollisionEnabled = this.bounds.walls;

    // The room is elastic jelly: they bump into each other and do not stick.
    // The factory leaves bonding on, and unlike the lab there is no material
    // choice here to turn it off, so it is set once up front.
    this.session.setBondingEnabled(false);
    this.session.setShapeRelaxationEnabled(false);
    // The room belongs to whoever is in it: it starts with nothing of its own.
    this.session.removeJelly(0);
    this.pieces.refill();
  }

  /**
   * Where the next jelly goes, or null if there is nowhere for it.
   *
   * The arena's own starting places come first, so a room that fits in one
   * cell looks exactly as it always has. Past those it spirals outward,
   * **giving each arrival room to itself before it gives anybody a place at
   * all**: crowding is what a step costs, so a room that packs people in when
   * it has space elsewhere is paying for nothing. Only when no roomy place is
   * left does it place them close.
   */
  private pickSpawn(): Vector3 | null {
    const edge = Math.max(1, this.bounds.halfExtent - 1);

    // The arena's eight, at the distance the arena itself puts them: anything
    // wider here would move the first jellies a room ever holds.
    const arena = this.firstFreePlace(
      DEMO_JELLY_CENTERS.map((centre) => centre.clone()), edge, SPAWN_SPACING,
    );
    if (arena) return arena;

    for (const spacing of [SPAWN_BREATHING_ROOM, SPAWN_SPACING]) {
      const place = this.firstFreePlace(this.spawnRings(edge, spacing), edge, spacing);
      if (place) return place;
    }

    return null;
  }

  /** The first of these places that is inside, empty, and in a cell with room. */
  private firstFreePlace(
    candidates: Iterable<Vector3>,
    edge: number,
    spacing: number,
  ): Vector3 | null {
    for (const candidate of candidates) {
      if (Math.abs(candidate.x) > edge || Math.abs(candidate.z) > edge) continue;
      if (this.isCellFull(cellKeyOf(candidate.x, candidate.z))) continue;
      if (this.isTaken(candidate, spacing)) continue;
      return candidate;
    }

    return null;
  }

  /** Rings of places going outward, as far apart along each ring as asked. */
  private *spawnRings(edge: number, spacing: number): Generator<Vector3> {
    const rings = Math.ceil(edge / spacing);
    for (let ring = 1; ring <= rings; ring++) {
      const radius = ring * spacing;
      const around = Math.max(6, Math.round((2 * Math.PI * radius) / spacing));
      for (let step = 0; step < around; step++) {
        const angle = (2 * Math.PI * step) / around;
        yield new Vector3(
          radius * Math.cos(angle),
          DEMO_JELLY_CENTERS[0].y,
          radius * Math.sin(angle),
        );
      }
    }
  }

  /** Whether a jelly is already standing close enough to overlap this place. */
  private isTaken(place: Vector3, spacing: number): boolean {
    for (const body of this.session.simulation.bodies) {
      const centre = centreOf(body.lattice.getParticles());
      if (Math.hypot(centre.x - place.x, centre.z - place.z) < spacing) return true;
    }

    return false;
  }

  /**
   * Whether one more jelly in this cell would be one too many.
   *
   * The cap is per cell rather than per world: a wide world is cheap, and
   * what costs is everybody standing in the same place.
   */
  private isCellFull(key: string): boolean {
    let held = 0;

    for (const body of this.session.simulation.bodies) {
      const centre = centreOf(body.lattice.getParticles());
      if (cellKeyOf(centre.x, centre.z) === key) held++;
    }

    return held >= this.bounds.cellCapacity;
  }

  /** The number other clients see for this token, assigned on first sight. */
  ownerNumber(token: string): number {
    const existing = this.ownerNumbers.get(token);
    if (existing !== undefined) return existing;

    const assigned = this.nextOwnerNumber++;
    this.ownerNumbers.set(token, assigned);
    return assigned;
  }

  get jellyCount(): number {
    return this.session.simulation.bodies.length;
  }

  countOwnedBy(token: string): number {
    let owned = 0;
    for (const owner of this.ownerByBody.values()) if (owner === token) owned++;
    return owned;
  }

  /** Adds a jelly for this token. Null when the room or the client is full. */
  addJelly(token: string): string | null {
    if (this.countOwnedBy(token) >= JELLIES_PER_CLIENT) return null;
    if (this.jellyCount >= this.bounds.roomCapacity) return null;

    // Where it would land is where it would be crowding, so the place is
    // chosen before the body exists rather than adding one and taking it back.
    const landing = this.pickSpawn();
    if (!landing) return null;

    const added = this.session.addJellyAt(landing);
    if (!added) return null;

    // Give the client its number now, so the very next snapshot already
    // shows the jelly in that client's colour.
    this.ownerNumber(token);
    this.ownerByBody.set(added.bodyId, token);
    this.growth.add(added.bodyId, added);
    return added.bodyId;
  }

  /** Removes the jellies this token owns. Returns how many went. */
  removeJellies(token: string): number {
    this.endGrab(token);
    // Nothing of this client's is left to protect from its own late messages.
    this.endedDrags.delete(token);
    let removed = 0;

    for (const [bodyId, owner] of [...this.ownerByBody]) {
      if (owner !== token) continue;
      if (this.dropBody(bodyId)) removed++;
    }

    return removed;
  }

  /** Takes one jelly out of the room and forgets everything held about it. */
  private dropBody(bodyId: string): boolean {
    const index = this.session.simulation.bodies.findIndex(
      (body) => body.bodyId === bodyId,
    );
    if (index === -1 || !this.session.removeJelly(index)) return false;

    for (const [owner, grab] of this.grabs) {
      if (grab.bodyId === bodyId) this.endGrab(owner);
    }
    this.ownerByBody.delete(bodyId);
    this.colorByBody.delete(bodyId);
    this.growth.forget(bodyId);
    return true;
  }

  /**
   * Shoves this client's jelly along the floor.
   *
   * Each call is one push rather than a held force: the browser sends them
   * while a key is down, and treating them as impulses means a late or lost
   * one only makes the shove slightly weaker instead of leaving the jelly
   * sliding on its own.
   */
  push(token: string, x: number, z: number): boolean {
    if (![x, z].every(Number.isFinite)) return false;

    const bodyIds = [...this.ownerByBody].filter(([, owner]) => owner === token).map(([id]) => id);
    if (bodyIds.length === 0) return false;

    const length = Math.hypot(x, z);
    if (length === 0) return false;

    // A direction, whatever was sent: the strength is not the caller's to pick.
    const dx = (x / length) * PUSH_SPEED;
    const dz = (z / length) * PUSH_SPEED;
    const world = this.session.simulation.world;

    for (const bodyId of bodyIds) {
      for (const particle of world.getBodyParticles(bodyId)) {
        particle.velocity.x += dx;
        particle.velocity.z += dz;

      // Held keys would otherwise pile up into a jelly nobody can catch.
        const speed = Math.hypot(particle.velocity.x, particle.velocity.z);
        if (speed <= MAX_PUSH_SPEED) continue;

        particle.velocity.x *= MAX_PUSH_SPEED / speed;
        particle.velocity.z *= MAX_PUSH_SPEED / speed;
      }
      world.wakeBody(bodyId);
    }
    return true;
  }

  /** Paints this client's jelly, so everyone sees the same colour. */
  setColor(token: string, color: number): boolean {
    if (!Number.isSafeInteger(color) || color < 0 || color > 0xffffff) return false;

    let painted = false;
    for (const [id, owner] of this.ownerByBody) if (owner === token) {
      this.colorByBody.set(id, color); painted = true;
    }
    return painted;
  }

  /**
   * Takes hold of this client's jelly at a point in the room.
   *
   * The client sends where it is pulling, never which particle: it is drawing
   * a copy that arrived over the network, so only the server can say what is
   * actually there. The nearest particle of that client's own jelly is what
   * gets held.
   */
  /**
   * Takes hold. `drag` names one pull from its start to its release, so a
   * message that outlived its pull can be told from a new one.
   */
  beginGrab(
    token: string,
    point: { x: number; y: number; z: number },
    drag?: string,
  ): boolean {
    if (!isInsideWorld(this.bounds, point)) return false;
    // This pull is over. Whatever arrived late belongs to it, not to a new one.
    if (drag !== undefined && this.endedDrags.get(token) === drag) return false;

    // After division, choose the owned surface nearest the actual click rather than the first body.
    let bodyId: string | undefined;
    let closest = Infinity;
    for (const [id, owner] of this.ownerByBody) if (owner === token) {
      const candidate = nearestParticle(this.session.simulation.world.getBodyParticles(id), point);
      if (!candidate) continue;
      const distance = Math.hypot(candidate.position.x-point.x, candidate.position.y-point.y, candidate.position.z-point.z);
      if (distance < closest) {
        closest = distance;
        bodyId = id;
      }
    }
    if (bodyId === undefined) return false;

    this.endGrab(token);

    const particles = this.session.simulation.world.getBodyParticles(bodyId);
    const held = nearestParticle(particles, point);
    if (!held) return false;

    const target = new Vector3(point.x, point.y, point.z);
    const constraint = new GrabConstraint({ particles: [held], weights: [1] }, target);

    this.session.simulation.world.addConstraint(constraint);
    // Someone pulling is an outside force, so the body keeps the spin it gets.
    this.session.simulation.world.setBodyCorrectionEnabled(bodyId, false);
    // Somebody has hold of it, so it is plainly being watched. The next
    // round of watched cells says so too; this is for the step in between.
    this.session.simulation.world.thawBody(bodyId);
    this.grabs.set(token, { bodyId, constraint, drag });

    return true;
  }

  moveGrab(
    token: string,
    point: { x: number; y: number; z: number },
    drag?: string,
  ): boolean {
    if (!isInsideWorld(this.bounds, point)) return false;

    const grab = this.grabs.get(token);
    if (!grab) return false;
    // A straggler from a finished pull must not move the one that replaced it.
    if (drag !== undefined && grab.drag !== undefined && grab.drag !== drag) return false;

    grab.constraint.setTarget(new Vector3(point.x, point.y, point.z));
    return true;
  }

  endGrab(token: string, drag?: string): boolean {
    // Remembered even when there is nothing to let go of: the release can
    // arrive before the moves it follows.
    if (drag !== undefined) this.endedDrags.set(token, drag);

    const grab = this.grabs.get(token);
    if (!grab) return false;
    // A release that arrives after the next pull has begun is not about it.
    if (drag !== undefined && grab.drag !== undefined && grab.drag !== drag) return false;

    this.session.simulation.world.removeConstraint(grab.constraint);
    this.session.simulation.world.setBodyCorrectionEnabled(grab.bodyId, true);
    this.grabs.delete(token);

    return true;
  }

  /** Starts the room over. Everything owned is released with it. */
  reset(): void {
    this.grabs.clear();
    this.colorByBody.clear();
    this.growth.clear();
    this.pieces.clear();
    this.pieces.refill();
    // Empty again, not back to one jelly nobody asked for.
    this.session.setJellyCount(1);
    this.session.removeJelly(0);
    this.ownerByBody.clear();
    this.epoch++;
    this.step = 0;
    this.stepMs = 0;
  }

  /**
   * Says where the watchers are, so the rest of the world can stop.
   *
   * A body nobody can see is not stepped: in a world far wider than anyone's
   * sight, almost all of it is unattended almost all of the time, and solving
   * its constraints is the whole cost of a step. Freezing is not sleeping - a
   * frozen jelly keeps its velocity and carries on falling when somebody
   * arrives - and it is decided only here, by who is watching.
   *
   * Told nobody is watching, the whole room stops. That is the honest answer
   * to the question: with no client connected, nothing is being looked at.
   * A room that is never told anything keeps running, which is what the
   * viewer-less tests and the lab expect.
   */
  setWatchedCells(cells: Iterable<string>): void {
    const world = this.session.simulation.world;
    const watching = [...new Set(cells)].map((key) => cellOf(key));

    for (const body of this.session.simulation.bodies) {
      const centre = centreOf(body.lattice.getParticles());
      const seen = watching.some(
        (cell) => isWithinInterest(cell, centre.x, centre.z, this.bounds.interestRadius),
      );

      if (seen) world.thawBody(body.bodyId);
      else world.freezeBody(body.bodyId);
    }
  }

  /** How many bodies are frozen for want of a watcher, for measuring. */
  get frozenCount(): number {
    return this.session.simulation.world.frozenBodyCount;
  }

  advance(seconds: number): void {
    this.session.advance(seconds, (dt) => {
      this.step++;
      this.growth.advance(this.session.simulation.world, dt, DEMO_BODY_COLLISION_RADIUS);
    });
    this.stepMs = this.session.lastStepMs;

    const world = this.session.simulation.world;
    // A jelly that cannot grow any further does not eat: the morsel would
    // vanish for nothing and is worth more left for someone else.
    const fed = this.pieces.collect(
      world,
      this.session.simulation.bodies
        .map((body) => body.bodyId)
        // A jelly nobody is watching is not eating either. Checking it would
        // be the larger part of what an unattended region still costs: every
        // morsel against every particle of it.
        .filter((bodyId) => !this.growth.isFull(bodyId) && !world.isBodyFrozen(bodyId)),
    );

    for (const bodyId of fed) this.growth.addVolume(bodyId, this.pieces.volumeFraction);
    if (fed.length > 0) this.pieces.refill();
    this.divideFullJellies();
  }

  /** Runs outside solver iteration; each completed 2x body becomes two equal-volume owned bodies. */
  private divideFullJellies(): void {
    for (const parent of [...this.session.simulation.bodies]) {
      if (this.jellyCount >= this.bounds.roomCapacity) break;
      const scale = this.growth.scaleOf(parent.bodyId);
      if (scale < this.growth.limit) continue;
      const owner = this.ownerByBody.get(parent.bodyId);
      if (!owner) continue;
      const childScale = scale*DIVISION_FACTOR;
      const radius = DEMO_BODY_COLLISION_RADIUS*childScale;
      const positions = planJellyDivision(parent, radius, this.bounds.halfExtent - 0.02);
      if (!positions) continue;
      // Dividing is another jelly in this cell, and the cap is about what is
      // in one place rather than how it got there.
      // Where the child's middle lands, not its first particle: a corner of a
      // jelly can sit in the next cell along from the jelly itself.
      const landing = middleOf(positions[1]);
      if (this.isCellFull(cellKeyOf(landing.x, landing.z))) continue;
      const child = this.session.addJellyAt(new Vector3(landing.x, 0, landing.z));
      if (!child) continue;
      const source = parent.lattice.getParticles().map(p => ({ velocity: p.velocity.clone(), inverseMass: p.inverseMass }));
      if (this.grabs.get(owner)?.bodyId === parent.bodyId) this.endGrab(owner);
      this.growth.add(child.bodyId, child);
      this.growth.rebase(parent.bodyId, childScale);
      this.growth.rebase(child.bodyId, childScale);
      [parent, child].forEach((body, side) => {
        body.lattice.getParticles().forEach((p, i) => {
          p.position.copy(positions[side][i]);
          p.previousPosition.copy(p.position);
          p.predictedPosition.copy(p.position);
          p.velocity.copy(source[i].velocity);
          p.inverseMass = source[i].inverseMass*2;
        });
        this.session.simulation.world.setBodyCollisionRadius(body.bodyId, radius);
        this.session.simulation.world.wakeBody(body.bodyId);
      });
      this.ownerByBody.set(child.bodyId, owner);
      const color = this.colorByBody.get(parent.bodyId);
      if (color !== undefined) this.colorByBody.set(child.bodyId, color);
    }
  }

  /**
   * Which interest cell a client is in: the middle of its own jellies,
   * rounded. A client with nothing placed yet is shown the middle of the
   * world, which is where its first jelly will land.
   */
  cellKeyOf(token: string): string {
    let x = 0;
    let z = 0;
    let bodies = 0;

    for (const body of this.session.simulation.bodies) {
      if (this.ownerByBody.get(body.bodyId) !== token) continue;

      const centre = centreOf(body.lattice.getParticles());
      x += centre.x;
      z += centre.z;
      bodies++;
    }

    return bodies === 0 ? cellKeyOf(0, 0) : cellKeyOf(x / bodies, z / bodies);
  }

  /**
   * One payload per cell, all sharing this tick's sequence number.
   *
   * Building them together is the point: everyone in a cell is sent the same
   * bytes, so the work does not grow with the number of people. A separate
   * sequence per cell would also make a client that walks into another cell
   * drop frames, since the viewer refuses a snapshot older than its latest.
   */
  /**
   * One payload per cell. `nearOnly` leaves out the far ring, which is sent
   * in every fourth message instead of every one.
   */
  snapshotsByCell(cells: Iterable<string>, nearOnly = false): Map<string, SharedSnapshot> {
    const sequence = ++this.sequence;
    const bodies = this.bodySnapshots();
    const payloads = new Map<string, SharedSnapshot>();

    for (const key of new Set(cells)) {
      if (payloads.has(key)) continue;
      payloads.set(key, this.compose(sequence, bodies, key, nearOnly));
    }

    return payloads;
  }

  snapshot(you?: number, cell?: string): SharedSnapshot {
    const snapshot = this.compose(++this.sequence, this.bodySnapshots(), cell);

    if (you !== undefined) snapshot.you = you;
    return snapshot;
  }

  /** Every body in the room, with where it is, so a cell can pick from them. */
  private bodySnapshots(): { body: SharedBodySnapshot; x: number; z: number }[] {
    return this.session.simulation.bodies.map((body) => {
      const owner = this.ownerByBody.get(body.bodyId);
      const particles = body.lattice.getParticles();
      const centre = centreOf(particles);

      return {
        x: centre.x,
        z: centre.z,
        body: {
          id: body.bodyId,
          owner: owner === undefined ? 0 : (this.ownerNumbers.get(owner) ?? 0),
          color: this.colorByBody.get(body.bodyId) ?? null,
          positions: particles.flatMap(
            (particle) => [particle.position.x, particle.position.y, particle.position.z],
          ),
          scale: this.growth.scaleOf(body.bodyId),
          fed: this.growth.fedCountOf(body.bodyId),
        },
      };
    });
  }

  private compose(
    sequence: number,
    bodies: readonly { body: SharedBodySnapshot; x: number; z: number }[],
    key?: string,
    nearOnly = false,
  ): SharedSnapshot {
    // No cell means the whole world, which is what a room small enough to
    // fit in one interest area sends anyway.
    const cell = key === undefined ? null : cellOf(key);
    // A room whose near radius is its whole sight has no far ring, so there
    // is nothing to leave out and every message it sends is complete.
    const partial = nearOnly && this.bounds.nearRadius < this.bounds.interestRadius;
    const radius = partial ? this.bounds.nearRadius : this.bounds.interestRadius;

    const snapshot: SharedSnapshot = {
      version: 4,
      epoch: this.epoch,
      sequence,
      step: this.step,
      simulationTime: this.step / 60,
      stepMs: this.stepMs,
      bodies: nearestFirst(
        cell === null
          ? bodies
          : bodies.filter((entry) => isWithinInterest(cell, entry.x, entry.z, radius)),
        cell,
      ).slice(0, MAX_VISIBLE_BODIES).map((entry) => entry.body),
      pieces: (cell === null
        ? this.pieces.pieces
        : this.pieces.pieces.filter((piece) => isWithinInterest(cell, piece.x, piece.z, radius))
      ).map((piece) => ({ ...piece })),
      piecesToFull: this.growth.piecesToFull(this.pieces.volumeFraction),
      scaleLimit: this.growth.limit,
      divisionAt: this.growth.limit,
      halfExtent: this.bounds.halfExtent,
    };

    if (partial) snapshot.near = true;

    return snapshot;
  }
}

function isBody(value: unknown, limit: number): value is SharedBodySnapshot {
  if (!value || typeof value !== "object") return false;
  const body = value as SharedBodySnapshot;

  return typeof body.id === "string" && body.id.length > 0 && body.id.length < 64
 && Number.isSafeInteger(body.owner) && body.owner >= 0
 && (body.color === null
 || (Number.isSafeInteger(body.color) && body.color >= 0 && body.color <= 0xffffff))
 && Array.isArray(body.positions) && body.positions.length === 192
 && body.positions.every((n) => Number.isFinite(n) && Math.abs(n) < limit)
 && Number.isFinite(body.scale) && body.scale >= 1 && body.scale <= 16
 && Number.isSafeInteger(body.fed) && body.fed >= 0;
}

function isPiece(value: unknown, limit: number): value is JellyPiece {
  if (!value || typeof value !== "object") return false;
  const piece = value as JellyPiece;

  return Number.isSafeInteger(piece.id) && piece.id > 0
 && [piece.x, piece.y, piece.z].every((n) => Number.isFinite(n) && Math.abs(n) < limit);
}

export function isSharedSnapshot(value: unknown): value is SharedSnapshot {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as SharedSnapshot;

  // A server from before the size became a variable sends none, and it is the
  // default arena. A size this build will not draw is refused here rather
  // than reaching the renderer.
  const halfExtent = snapshot.halfExtent ?? DEFAULT_WORLD_BOUNDS.halfExtent;
  if (
    !Number.isFinite(halfExtent) || halfExtent <= 0 || halfExtent > MAX_WORLD_HALF_EXTENT
  ) {
    return false;
  }

  // Coordinates are checked against the world they claim to be in, not a
  // fixed number: a bigger room has bigger coordinates in it.
  const limit = coordinateLimitFor(halfExtent);

  return snapshot.version === 4
 && [snapshot.epoch, snapshot.sequence, snapshot.step]
      .every((n) => Number.isSafeInteger(n) && n >= 0)
 && Number.isFinite(snapshot.simulationTime) && Number.isFinite(snapshot.stepMs)
 && Array.isArray(snapshot.bodies)
 && snapshot.bodies.length <= MAX_VISIBLE_BODIES
 && snapshot.bodies.every((body) => isBody(body, limit))
 && Array.isArray(snapshot.pieces) && snapshot.pieces.length <= 64
 && snapshot.pieces.every((piece) => isPiece(piece, limit))
 && Number.isSafeInteger(snapshot.piecesToFull) && snapshot.piecesToFull > 0
 && Number.isFinite(snapshot.scaleLimit) && snapshot.scaleLimit >= 1
 && (snapshot.divisionAt === undefined || (Number.isFinite(snapshot.divisionAt) && snapshot.divisionAt > 1))

 && (snapshot.you === undefined
 || (Number.isSafeInteger(snapshot.you) && snapshot.you > 0))
 && (snapshot.near === undefined || snapshot.near === true);
}

function nearestParticle(
  particles: readonly Particle[],
  point: { x: number; y: number; z: number },
): Particle | null {
  let nearest: Particle | null = null;
  let best = Infinity;

  for (const particle of particles) {
    const distance = Math.hypot(
      particle.position.x - point.x,
      particle.position.y - point.y,
      particle.position.z - point.z,
    );

    if (distance >= best) continue;
    best = distance;
    nearest = particle;
  }

  return nearest;
}

/** The middle of a body, which is where it counts as being. */
function centreOf(particles: readonly { position: Vector3 }[]): { x: number; z: number } {
  let x = 0;
  let z = 0;

  for (const particle of particles) {
    x += particle.position.x;
    z += particle.position.z;
  }

  return { x: x / particles.length, z: z / particles.length };
}

/**
 * Sorts bodies by how close they are to the cell being sent.
 *
 * It only matters when there are more in sight than one message may carry:
 * then the nearest are the ones worth drawing. The order is left alone when
 * nothing is being left out, so the room keeps sending them in the order it
 * holds them.
 */
function nearestFirst<T extends { x: number; z: number }>(
  entries: readonly T[],
  cell: AoiCell | null,
): readonly T[] {
  if (cell === null || entries.length <= MAX_VISIBLE_BODIES) return entries;

  return [...entries].sort(
    (a, b) => distanceToCell(cell, a.x, a.z) - distanceToCell(cell, b.x, b.z),
  );
}

/** The middle of a set of points, for a body that does not exist yet. */
function middleOf(positions: readonly Vector3[]): { x: number; z: number } {
  return centreOf(positions.map((position) => ({ position })));
}
