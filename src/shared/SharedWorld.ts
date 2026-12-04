import { SimulationSession } from "../engine/SimulationSession";
import {
  DEMO_BODY_COLLISION_RADIUS, DEMO_JELLY_CENTERS,
} from "../physics/createDemoSimulation";
import { JellyGrowth } from "../physics/JellyGrowth";
import { JellyPieces, type JellyPiece, type MorselRegion } from "../physics/JellyPieces";
import {
  DEFAULT_SHARED_ROOM_BOUNDS, DEFAULT_WORLD_BOUNDS,
  MAX_VISIBLE_BODIES, MAX_WORLD_HALF_EXTENT,
  clampIntoWorld, coordinateLimitFor, createWorldBounds, isInsideWorld,
  type WorldBounds,
} from "../physics/WorldBounds";
import { GrabConstraint } from "../physics/constraints/GrabConstraint";
import { holdBinding } from "./grabHold";
import { Vector3 } from "../physics/math/Vector3";
import { AOI_CELL_SIZE, cellKeyOf, cellOf } from "./aoi";
import { flatPartition, isWithinRoom, type Place, type RoomPartition } from "./partition";
import type { Particle } from "../physics/Particle";
import { MORSEL_TIERS, Rooms } from "./Rooms";
import { PIANO_KEYS } from "./piano";
import { SNAPSHOT_FORMAT } from "./snapshotCodec";

// The server sends snapshots as bytes, and loads this module as one bundle.
export { decodeSnapshot, encodeSnapshot } from "./snapshotCodec";
// The server reads the height asset off disk and hands the bytes back here:
// one copy of the height reading for the whole process, and no `node:fs` in
// a module the browser also builds. See `server/moon-ground.mjs`.
export { groundFrom } from "../world/moonHeight";

export interface SharedBodySnapshot {
  id: string;
  /** Opaque number for the client that owns this jelly; 0 means nobody. */
  owner: number;
  /** Chosen colour, or null to let the viewer use the owner's own. */
  color: number | null;
  positions: number[];
  /** Edge length relative to the size it was built at. */
  scale: number;
  /** Coins this jelly has earned by eating, over its life. */
  fed: number;
}

export interface SharedSnapshot {
  version: typeof SNAPSHOT_FORMAT;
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
  /**
   * How many jellies are in the whole world, not only the ones in sight.
   *
   * `bodies` is one room and a hand's width past its boundary, which is what
   * a page can draw. A player also wants to know whether anybody else is
   * about at all - a room of one in a world of twenty reads very
   * differently from a room of one in an empty world - and the count is a
   * number the server already has.
   *
   * Optional: a server from before this sends none.
   */
  all?: number;
  /** The widest a jelly in this room may get, along one edge. */
  scaleLimit: number;
  /**
   * What a jelly divided at, on a server that divided them.
   *
   * Nothing sends it any more: a jelly that has grown as far as it can stays
   * one jelly. Kept so a viewer meeting an older server still reads its
   * messages.
   */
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
   * The code of the room this message is the inside of: five letters and
   * digits, written on its floor.
   *
   * Absent when there is no one room to name - the lab, and a room small
   * enough that the whole world is one payload.
   */
  code?: string;
  /**
   * This message holds only what is near: whatever it leaves out is still
   * there, and the viewer keeps the last it was told. Absent on a complete
   * message, which is also what a room with no far ring always sends.
   */
  near?: true;
}

/** The closest two jellies may be placed: a jelly is one wide, plus a little air. */
/**
 * How close to the wall a jelly has to come for the world to open past it.
 *
 * Far enough out that the next room exists before the jelly is pressed
 * against the wall, rather than after it has already stopped there.
 */
const WALKING_OUT_MARGIN = 4;

/**
 * How fast a jelly leaves the floor when it jumps.
 *
 * Enough to get a jelly's own height off the ground and no more. A jump is
 * for seeing over your own jelly and hopping a morsel, not for flying.
 */
const JUMP_SPEED = 5;

/** How close to the floor the lowest part of a jelly must be to jump. */
const STANDING_HEIGHT = 0.35;

/**
 * How long a client may send nothing before the room lets its jellies go.
 *
 * Five minutes. Watching sends nothing at all, which is the point: a room
 * full of jellies belonging to tabs nobody is at is a room with nowhere to
 * stand. Coming back means connecting again, and the viewer says so rather
 * than leaving somebody to wonder where their jelly went.
 *
 * Here because both sides have to agree on it: the server lets go, and the
 * page says why.
 */
export const IDLE_MS = 5 * 60 * 1000;

const SPAWN_SPACING = 1.2;

/**
 * The middle of the world, as a place to ask the partition about.
 *
 * The plane's middle is its origin. A ball has no middle of its surface, and
 * what its partition answers for this point is its own business - which is
 * the reason the origin is asked about through the partition rather than
 * written as `0:0` wherever the middle is meant.
 */
const MIDDLE: Place = { x: 0, y: 0, z: 0 };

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
 * How far from where somebody is looking a place is still looked for.
 *
 * A world may be thousands wide, and rings of candidates going out to its
 * rim would be millions of places to check for one arrival. A few regions
 * out is as far as anyone would want to be put anyway.
 */
const SPAWN_SEARCH_REACH = AOI_CELL_SIZE * 4;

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
/**
 * Morsels are money.
 *
 * Eating no longer makes a jelly bigger. What it gives is coins, and the
 * coins buy things: a bigger body, a faster one, a different colour. The
 * change is what it does to a room - a floor of food used to be growth that
 * happened to you, and now it is what you spend on what you wanted.
 *
 * A morsel is worth its tier, so the fourfold ones are worth walking to.
 */

/** Coins for one step of size: a morsel's worth of volume, as eating was. */
export const SIZE_PRICE = 2;

/** Coins for one step of speed, and how many steps there are. */
export const SPEED_PRICE = 8;
export const SPEED_STEPS = 4;

/** How much faster each step of speed makes a jelly. */
export const SPEED_STEP = 0.25;

/** Coins for a change of colour. */
export const COLOR_PRICE = 3;

/**
 * Coins for going straight to a room by its code.
 *
 * Dear on purpose, and the dearest thing the room sells: walking is what a
 * world of rooms is, and a free way to skip it would make the floor between
 * rooms scenery. Fifty is many rooms' worth of food, so travelling is a
 * thing somebody saves up for.
 */
export const TRAVEL_PRICE = 50;

/**
 * How many of the rooms a client has been in are kept.
 *
 * Generous rather than a screenful: the list is read by scrolling, so a cap
 * the size of a panel would stop counting while somebody was still walking
 * (the first one, 24, did exactly that). It is still a cap - a list that
 * grows for ever is memory the room cannot get back - and five hundred
 * rooms is a long walk.
 */
export const VISITED_LIMIT = 500;

/** A room a client has been in, and when it was last there. */
export interface VisitedRoom {
  /** The room's own five-character code. */
  code: string;
  /** When this client was last in it, as a wall clock in milliseconds. */
  at: number;
}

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
  /**
   * How big this world is. It grows: a world is made of rooms, and walking
   * out of the ones that exist makes one more.
   */
  bounds: WorldBounds;
  private readonly session: SimulationSession;
  private readonly ownerByBody = new Map<string, string>();
  private readonly grabs = new Map<
    string,
    {
      bodyId: string;
      constraint: GrabConstraint;
      drag?: string;
      /**
       * Where the hold sits relative to the pointer. A hold is a handful of
       * particles, so its middle is a little inside the surface the pointer
       * is on; without this the jelly would jump that far the moment it was
       * taken hold of.
       */
      offset: { x: number; y: number; z: number };
    }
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
  /**
   * Where each client last said it was looking.
   *
   * The room is authoritative about the world, not about where somebody is
   * pointing a camera, so this is taken as reported - checked against the
   * world's own bounds, and no further.
   */
  private readonly viewByClient = new Map<string, { x: number; z: number }>();
  /**
   * The codes of the rooms each client has been in, oldest first.
   *
   * A world of rooms you cannot name is a world you cannot come back to.
   * Rooms are kept rather than counted so somebody can read out where they
   * have been, and the newest is last because that is the one they are in.
   */
  private readonly visitedByClient = new Map<string, VisitedRoom[]>();
  /**
   * Which one jelly each client is moving.
   *
   * One at a time. A client can own more than one once it has divided, and a
   * push that went to all of them moved a crowd with one key: nobody can
   * steer that, and the jellies shove each other awake into the bargain.
   * Taking hold of a jelly is how you choose it.
   */
  private readonly chosenByClient = new Map<string, string>();
  /** What each client has earned and not yet spent. */
  private readonly coinsByClient = new Map<string, number>();
  /** How many steps of speed each client has bought. */
  private readonly speedByClient = new Map<string, number>();
  /** What each jelly has earned in its life, so the viewer can show it. */
  private readonly earnedByBody = new Map<string, number>();
  /**
   * The cells somebody is watching, or null while the room has never been
   * told. A room that is never told stocks its whole floor, which is how the
   * lab and the tests run.
   */
  private watchedCells: string[] | null = null;
  /**
   * The rooms this world is made of. Nine to begin with, and one more every
   * time somebody looks into a part of the world nobody has been to.
   */
  private readonly rooms: Rooms;
  /** The clock the rooms grow their food back on, which tests replace. */
  private readonly now: () => number;
  /** How high the ground is, or null where the floor is flat. */
  private readonly ground: ((x: number, z: number) => number) | null;
  /**
   * How this world is cut into rooms.
   *
   * One for the life of the world. Room codes, the visited list and the
   * morsel stock are all held by key, so swapping the partition under a
   * running world would hand a room somebody else's contents.
   */
  private readonly partition: RoomPartition;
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
  constructor(options: {
    random?: () => number;
    bounds?: WorldBounds;
    /** For tests: five minutes is a long time to wait for a morsel. */
    now?: () => number;
    /** For tests: rooms whose stocks are the same every run. */
    rooms?: Rooms;
    /**
     * How high the ground is at a point, in world units.
     *
     * The floor of the shared room is the Moon unrolled, so the
     * floor jellies stand on, the height morsels rest at and the places
     * newcomers are put down all follow it. Flat where this is not given,
     * which is the lab and every test that does not ask otherwise - and a
     * server whose height asset is missing, which is a worse map and a
     * working room. See `src/world/moonHeight.ts`.
     */
    ground?: (x: number, z: number) => number;
    /**
     * How the world is cut into rooms. The plane by default, which is what
     * the shared room has always been. See `src/shared/partition.ts`.
     */
    partition?: RoomPartition;
  } = {}) {
    this.bounds = options.bounds ?? DEFAULT_SHARED_ROOM_BOUNDS;
    this.ground = options.ground ?? null;
    this.partition = options.partition ?? flatPartition();
    this.session = new SimulationSession();
    // Morsels stay off the rim, where a jelly cannot reach past the wall.
    const reach = Math.max(1, this.bounds.halfExtent - 2);
    // Its own source of chance, not the one that scatters morsels: rolling a
    // room's stock from that would move where the morsels land, and where
    // they land is what a test pins when it asks which jelly grows.
    this.rooms = options.rooms ?? new Rooms();
    this.now = options.now ?? (() => Date.now());
    this.pieces = new JellyPieces({
      extent: reach,
      count: morselsFor(reach),
      tiers: MORSEL_TIERS,
      // Given rather than worked back from the count, which is capped: in a
      // world thousands wide the cap is what makes food vanish, and that cap
      // is about one message's size, not about how thickly a floor is fed.
      density: MORSEL_DENSITY,
      random: options.random,
      // A morsel lies on the ground, not at height zero: one in a mare would
      // be buried and one on a highland would hang in the air.
      floorAt: options.ground,
    });

    const world = this.session.simulation.world;
    // The one place the shape of the ground becomes physics.
    world.floorField = this.ground;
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
  private pickSpawn(view?: { x: number; z: number }): Vector3 | null {
    const edge = Math.max(1, this.bounds.halfExtent - 1);
    const here = view ?? MIDDLE;
    const atTheMiddle = this.partition.keyOf(here) === this.partition.keyOf(MIDDLE);

    // The arena's eight, at the distance the arena itself puts them: anything
    // wider here would move the first jellies a room ever holds. They are
    // places in the middle of the world, so they are only on offer to
    // somebody looking at the middle.
    if (atTheMiddle) {
      const arena = this.firstFreePlace(
        DEMO_JELLY_CENTERS.map((centre) => centre.clone()), edge, SPAWN_SPACING,
      );
      if (arena) return arena;
    }

    // Otherwise it lands where this client is looking. A jelly added from
    // another region belongs to that region: going somewhere else and adding
    // one is how you bring a jelly along.
    const reach = Math.min(edge, SPAWN_SEARCH_REACH);
    for (const spacing of [SPAWN_BREATHING_ROOM, SPAWN_SPACING]) {
      const place = this.firstFreePlace(this.spawnRings(reach, spacing, here), edge, spacing);
      if (place) return place;
    }

    return null;
  }

  /**
   * Where a jelly's middle goes to be standing on the ground here.
   *
   * The same height above the floor the lab starts a jelly at, measured from
   * the ground rather than from zero. Put down at zero on the Moon it would
   * either drop into a crater from the height of the plain or begin inside a
   * highland, and a jelly that starts inside the floor is thrown out of it.
   */
  private standing(x: number, z: number): Vector3 {
    const ground = this.ground?.(x, z) ?? 0;

    return new Vector3(x, (Number.isFinite(ground) ? ground : 0) + DEMO_JELLY_CENTERS[0].y, z);
  }

  /** The first of these places that is inside, empty, and in a cell with room. */
  private firstFreePlace(
    candidates: Iterable<Vector3>,
    edge: number,
    spacing: number,
  ): Vector3 | null {
    for (const candidate of candidates) {
      if (Math.abs(candidate.x) > edge || Math.abs(candidate.z) > edge) continue;
      if (this.isCellFull(this.partition.keyOf(candidate))) continue;
      if (this.isTaken(candidate, spacing)) continue;
      return candidate;
    }

    return null;
  }

  /**
   * Rings of places going outward from a middle, as far apart along each ring
   * as asked. The middle is where the newcomer is looking, so a wide world
   * does not walk somebody back to its centre.
   */
  private *spawnRings(
    edge: number,
    spacing: number,
    middle: { x: number; z: number } = { x: 0, z: 0 },
  ): Generator<Vector3> {
    yield this.standing(middle.x, middle.z);

    const rings = Math.ceil(edge / spacing);
    for (let ring = 1; ring <= rings; ring++) {
      const radius = ring * spacing;
      const around = Math.max(6, Math.round((2 * Math.PI * radius) / spacing));
      for (let step = 0; step < around; step++) {
        const angle = (2 * Math.PI * step) / around;
        yield this.standing(
          middle.x + radius * Math.cos(angle),
          middle.z + radius * Math.sin(angle),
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
      if (this.partition.keyOf(centre) === key) held++;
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
    const landing = this.pickSpawn(this.viewByClient.get(token));
    if (!landing) return null;

    const added = this.session.addJellyAt(landing);
    if (!added) return null;

    // Give the client its number now, so the very next snapshot already
    // shows the jelly in that client's colour.
    this.ownerNumber(token);
    this.ownerByBody.set(added.bodyId, token);
    this.growth.add(added.bodyId, added);
    // A client with one jelly never has to say which one it means.
    this.choose(token, added.bodyId);
    return added.bodyId;
  }

  /**
   * Lets go of a client entirely: its jellies, its hold, its view, and the
   * coins it had saved.
   *
   * For a client the room has given up on after five minutes of silence,
   * which is not the same as somebody taking their own jelly out and
   * carrying on - that keeps the purse.
   */
  forget(token: string): number {
    const removed = this.removeJellies(token);

    this.clearView(token);
    this.coinsByClient.delete(token);
    this.speedByClient.delete(token);
    this.chosenByClient.delete(token);
    this.visitedByClient.delete(token);

    return removed;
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
    this.earnedByBody.delete(bodyId);
    for (const [owner, chosen] of this.chosenByClient) {
      if (chosen === bodyId) this.chosenByClient.delete(owner);
    }
    return true;
  }

  /**
   * Says which of this client's jellies it is moving.
   *
   * Refuses a jelly that is not this client's, which is the whole of what
   * stops somebody steering a stranger's.
   */
  choose(token: string, bodyId: string): boolean {
    if (this.ownerByBody.get(bodyId) !== token) return false;

    this.chosenByClient.set(token, bodyId);
    return true;
  }

  /** Which jelly this client is moving, or null while it has none. */
  chosenBody(token: string): string | null {
    const chosen = this.chosenByClient.get(token);
    if (chosen !== undefined && this.ownerByBody.get(chosen) === token) return chosen;

    // Its chosen jelly is gone, divided away or never set: the oldest one it
    // owns stands in, so a client is never left unable to move anything.
    for (const [id, owner] of this.ownerByBody) if (owner === token) {
      this.chosenByClient.set(token, id);
      return id;
    }

    this.chosenByClient.delete(token);
    return null;
  }

  /**
   * Jumps the jelly this client is moving.
   *
   * Only from the floor. Jumping in the air is how a jelly climbs the sky on
   * a held key, and the room would be a place where people hover.
   */
  jump(token: string): boolean {
    const bodyId = this.chosenBody(token);
    if (bodyId === null) return false;

    const world = this.session.simulation.world;
    const particles = world.getBodyParticles(bodyId);
    if (particles.length === 0) return false;

    // How far off the ground, not how high up: on a floor that is ground, a
    // jelly standing on a highland is three units up and still standing on
    // it, and measuring from zero would leave the highlands a place nobody
    // can jump.
    const lowest = Math.min(...particles.map((particle) => {
      const ground = this.ground?.(particle.position.x, particle.position.z) ?? 0;

      return particle.position.y - (Number.isFinite(ground) ? ground : 0);
    }));
    if (!Number.isFinite(lowest) || lowest > STANDING_HEIGHT) return false;

    for (const particle of particles) particle.velocity.y += JUMP_SPEED;
    world.wakeBody(bodyId);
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

    // The one it is moving, not everything it owns: a key that shoved a
    // crowd steered nothing and woke them all into each other.
    const bodyId = this.chosenBody(token);
    if (bodyId === null) return false;

    const length = Math.hypot(x, z);
    if (length === 0) return false;

    // A direction, whatever was sent: the strength is not the caller's to pick.
    // Speed is bought a step at a time, and it is the client's rather than
    // the jelly's: what they paid for is how fast they get about.
    const bought = 1 + (this.speedByClient.get(token) ?? 0) * SPEED_STEP;
    const dx = (x / length) * PUSH_SPEED * bought;
    const dz = (z / length) * PUSH_SPEED * bought;
    const ceiling = MAX_PUSH_SPEED * bought;
    const world = this.session.simulation.world;

    for (const particle of world.getBodyParticles(bodyId)) {
      particle.velocity.x += dx;
      particle.velocity.z += dz;

      // Held keys would otherwise pile up into a jelly nobody can catch.
      const speed = Math.hypot(particle.velocity.x, particle.velocity.z);
      if (speed <= ceiling) continue;

      particle.velocity.x *= ceiling / speed;
      particle.velocity.z *= ceiling / speed;
    }
    world.wakeBody(bodyId);
    return true;
  }

  /**
   * Paints this client's jelly, so everyone sees the same colour. Bought
   * with coins like everything else: a colour somebody paid a few morsels
   * for is a colour they chose on purpose.
   */
  setColor(token: string, color: number): boolean {
    if (!Number.isSafeInteger(color) || color < 0 || color > 0xffffff) return false;
    if ((this.coinsByClient.get(token) ?? 0) < COLOR_PRICE) return false;

    let painted = false;
    for (const [id, owner] of this.ownerByBody) if (owner === token) {
      this.colorByBody.set(id, color); painted = true;
    }
    // Only a change that happened is paid for.
    if (painted) this.spend(token, COLOR_PRICE);

    return painted;
  }

  /**
   * Takes this client's jelly to the room with this code, for coins.
   *
   * The jelly goes, not the camera: the camera follows the jelly, and a
   * camera that went alone would be somebody watching a room they are not
   * in. The body keeps its shape and its speed - it is the same jelly, put
   * down somewhere else - and the client's view goes with it so the next
   * payload is of the room it arrived in.
   *
   * Refused, with nothing spent, when the code names no room, when there is
   * nowhere free to stand in it, or when the purse is short.
   */
  goTo(token: string, code: string): boolean {
    if (typeof code !== "string" || !/^[A-Z0-9]{5}$/.test(code)) return false;
    if ((this.coinsByClient.get(token) ?? 0) < TRAVEL_PRICE) return false;

    const bodyId = this.chosenBody(token);
    if (bodyId === null) return false;

    const room = this.rooms.ofCode(code);
    if (!room) return false;

    const floor = this.rooms.floorOf(room.key);
    const middle = {
      x: (floor.minX + floor.maxX) / 2,
      z: (floor.minZ + floor.maxZ) / 2,
    };

    const world = this.session.simulation.world;
    const particles = world.getBodyParticles(bodyId);
    if (particles.length === 0) return false;

    // Where it would stand is checked before it is moved: a jelly put down
    // on top of somebody else is worse than a refusal.
    const standing = centreOf(particles);
    const landing = this.firstFreePlace(
      this.spawnRings(Math.min(AOI_CELL_SIZE / 2, SPAWN_SEARCH_REACH), SPAWN_SPACING, middle),
      Math.max(1, this.bounds.halfExtent - 1),
      SPAWN_SPACING,
    );
    if (!landing) return false;

    // Dragging it while it travels would pull it straight back.
    this.endGrab(token);

    const dx = landing.x - standing.x;
    const dz = landing.z - standing.z;
    for (const particle of particles) {
      particle.position.x += dx;
      particle.position.z += dz;
      // The step before it moved has to move with it, or the solver reads the
      // whole journey as this frame's speed and fires the jelly off.
      particle.previousPosition.x += dx;
      particle.previousPosition.z += dz;
    }
    world.wakeBody(bodyId);

    this.setView(token, middle);
    this.spend(token, TRAVEL_PRICE);
    return true;
  }

  /**
   * Where this client's own jelly is, or null if it has none.
   *
   * For a client that has lost sight of it. Payloads are per room and shared
   * by everyone in that room, so a jelly that outran its owner's view report
   * is in a room that owner is not being sent - and then the page cannot
   * follow it, cannot report where it is, and is stuck looking at the room
   * the jelly left. This is the way out: ask, and go there.
   */
  whereIsJelly(token: string): { x: number; z: number } | null {
    const bodyId = this.chosenBody(token);
    if (bodyId === null) return null;

    const particles = this.session.simulation.world.getBodyParticles(bodyId);
    if (particles.length === 0) return null;

    const middle = centreOf(particles);

    return { x: middle.x, z: middle.z };
  }

  /** What this client has to spend, and what it has bought. */
  wallet(token: string): { coins: number; speed: number } {
    return {
      coins: this.coinsByClient.get(token) ?? 0,
      speed: this.speedByClient.get(token) ?? 0,
    };
  }

  /**
   * Spends coins on a bigger or a faster jelly.
   *
   * Size goes to the jelly this client is moving, by the step eating used to
   * give; speed is the client's own. Refused rather than part-spent when
   * there is nothing to apply it to: a jelly already as big as the room
   * allows, or speed already paid up.
   */
  buy(token: string, what: "size" | "speed"): boolean {
    const price = what === "size" ? SIZE_PRICE : SPEED_PRICE;
    if ((this.coinsByClient.get(token) ?? 0) < price) return false;

    if (what === "speed") {
      const steps = this.speedByClient.get(token) ?? 0;
      if (steps >= SPEED_STEPS) return false;

      this.speedByClient.set(token, steps + 1);
      this.spend(token, price);
      return true;
    }

    const bodyId = this.chosenBody(token);
    if (bodyId === null) return false;
    // One morsel's worth of volume, which is the step growth was made of.
    if (!this.growth.addVolume(bodyId, this.pieces.volumeFraction)) return false;

    this.spend(token, price);
    return true;
  }

  private spend(token: string, price: number): void {
    this.coinsByClient.set(token, (this.coinsByClient.get(token) ?? 0) - price);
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
    // Refused, not held to the world as a move is. Taking hold asks "what
    // did you click on", and a click a thousand rooms away is not an answer
    // worth holding to the nearest wall: it is nothing to take hold of.
    if (!isInsideWorld(this.bounds, point, this.ground ?? undefined)) return false;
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

    // A handful, not a pinprick: see `holdBinding`.
    const binding = holdBinding(particles, held);
    if (!binding) return false;

    const middle = { x: 0, y: 0, z: 0 };
    const total = binding.weights.reduce((sum, weight) => sum + weight, 0);
    binding.particles.forEach((particle, index) => {
      const share = binding.weights[index] / total;
      middle.x += share * particle.position.x;
      middle.y += share * particle.position.y;
      middle.z += share * particle.position.z;
    });

    const offset = { x: middle.x - point.x, y: middle.y - point.y, z: middle.z - point.z };
    const target = new Vector3(middle.x, middle.y, middle.z);
    const constraint = new GrabConstraint(binding, target);

    this.session.simulation.world.addConstraint(constraint);
    // Someone pulling is an outside force, so the body keeps the spin it gets.
    this.session.simulation.world.setBodyCorrectionEnabled(bodyId, false);
    // Somebody has hold of it, so it is plainly being watched. The next
    // round of watched cells says so too; this is for the step in between.
    this.session.simulation.world.thawBody(bodyId);
    this.grabs.set(token, { bodyId, constraint, drag, offset });
    // Taking hold of a jelly is how a player says which one they are moving.
    this.choose(token, bodyId);

    return true;
  }

  moveGrab(
    token: string,
    rawPoint: { x: number; y: number; z: number },
    drag?: string,
  ): boolean {
    // A pointer dragged below the floor still means to move the jelly
    // sideways, so the reach is held to the world instead of thrown away
    // along with the rest of the message. See `clampIntoWorld`.
    const point = clampIntoWorld(this.bounds, rawPoint, this.ground ?? undefined);
    if (!point) return false;

    const grab = this.grabs.get(token);
    if (!grab) return false;
    // A straggler from a finished pull must not move the one that replaced it.
    if (drag !== undefined && grab.drag !== undefined && grab.drag !== drag) return false;

    grab.constraint.setTarget(new Vector3(
      point.x + grab.offset.x,
      point.y + grab.offset.y,
      point.z + grab.offset.z,
    ));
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
    this.restock();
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
    const told = [...new Set(cells)].sort();
    // Ground that nobody has moved across and nothing has eaten from needs no
    // restocking, and this runs every tick.
    const moved = this.watchedCells === null
      || told.length !== this.watchedCells.length
      || told.some((key, i) => key !== this.watchedCells?.[i]);

    this.watchedCells = told;
    if (moved) this.restock();

    for (const body of this.session.simulation.bodies) {
      const centre = centreOf(body.lattice.getParticles());
      const seen = told.some(
        (key) => isWithinRoom(this.partition, key, centre, this.bounds.bodyRadius),
      );

      if (seen) world.thawBody(body.bodyId);
      else world.freezeBody(body.bodyId);
    }
  }

  /**
   * Keeps the ground people can see stocked with food.
   *
   * A fixed number of morsels over the whole world is hundreds of paces
   * between them as soon as the world is wide, so food is put out region by
   * region instead, at the thickness the first arena had. The ground somebody
   * can see is several regions of it, not just the one they stand in, or the
   * parts nobody stands in would look swept clean.
   *
   * Regions are clipped to the floor a jelly can actually reach, so no morsel
   * is put out beyond the wall where nothing could ever eat it.
   */
  private restock(): void {
    if (this.watchedCells === null) {
      this.pieces.refill();
      return;
    }

    const reach = Math.max(1, this.bounds.halfExtent - 2);
    const now = this.now();
    const held = this.morselsByRoom();

    const regions = new Map<string, MorselRegion>();

    for (const watched of this.watchedCells) {
      for (const key of this.partition.within(watched, this.bounds.interestRadius)) {
        if (regions.has(key)) continue;

        // Looking into a part of the world nobody has been to makes the room
        // there, with its own floor and its own stock.
        this.rooms.enter(key);

        const cell = cellOf(key);
        const clipped = {
          key,
          minX: Math.max(cell.minX, -reach),
          maxX: Math.min(cell.maxX, reach),
          minZ: Math.max(cell.minZ, -reach),
          maxZ: Math.min(cell.maxZ, reach),
          // What the room holds, including the morsels set aside while
          // nobody was watching: walking away is not eating.
          quota: this.rooms.quotaOf(key, held.get(key) ?? 0, now),
        };
        if (clipped.maxX <= clipped.minX || clipped.maxZ <= clipped.minZ) continue;

        regions.set(key, clipped);
      }
    }

    this.pieces.stock(regions.values());
  }

  /**
   * How many morsels each room is holding at the moment.
   *
   * Counted per region rather than by where a morsel lies, and including
   * the ones set aside while nobody is watching that room: a room does not
   * lose its floor because everybody left.
   */
  private morselsByRoom(): Map<string, number> {
    const held = new Map<string, number>();
    if (this.watchedCells === null) return held;

    for (const watched of this.watchedCells) {
      for (const key of this.partition.within(watched, this.bounds.interestRadius)) {
        held.set(key, this.pieces.heldIn(key));
      }
    }

    return held;
  }

  /**
   * How many rooms this world is made of, which grows as people walk out.
   *
   * Nothing else says: a snapshot carries the world's size but not its
   * rooms, and counting walls on screen cannot tell a room somebody has been
   * to from floor nobody has walked on yet.
   */
  get roomCount(): number {
    return this.rooms.count;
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
    const fed = this.pieces.collect(
      world,
      this.session.simulation.bodies
        .map((body) => body.bodyId)
        // A jelly nobody is watching is not eating either. Checking it would
        // be the larger part of what an unattended region still costs: every
        // morsel against every particle of it.
        //
        // A jelly grown as far as it goes still eats, unlike before: what it
        // gets is money, and money is worth having at any size.
        .filter((bodyId) => !world.isBodyFrozen(bodyId)),
    );

    // Coins, not volume. A morsel is worth its tier.
    for (const { bodyId, tier } of fed) {
      const owner = this.ownerByBody.get(bodyId);
      if (owner === undefined) continue;

      this.coinsByClient.set(owner, (this.coinsByClient.get(owner) ?? 0) + tier);
      this.earnedByBody.set(bodyId, (this.earnedByBody.get(bodyId) ?? 0) + tier);
    }
    if (fed.length > 0) this.restock();
    this.openTheWayOut();
  }

  /**
   * Makes the next room for a jelly that has walked up to the wall.
   *
   * The world grows because somebody goes to its edge, and going somewhere
   * is the jelly moving: a camera follows its own jelly, so a view never
   * wanders out past the wall on its own any more. Without this the nine
   * rooms the world starts with would be all there ever is, and a player who
   * crossed one boundary would find the wall and nothing past it.
   *
   * One room per side, the same as walking out ever did, and only for a
   * jelly that is actually against the wall - the far rooms of a world stay
   * unmade until somebody comes.
   */
  private openTheWayOut(): void {
    // A world narrower than one room is not a world of rooms: the arena the
    // lab runs, and the small rooms the tests pin a wall with. Growing those
    // by a room would be ignoring the size they asked for.
    if (this.bounds.halfExtent < AOI_CELL_SIZE) return;

    for (const body of this.session.simulation.bodies) {
      if (this.session.simulation.world.isBodyFrozen(body.bodyId)) continue;

      const centre = centreOf(body.lattice.getParticles());
      const edge = this.bounds.halfExtent - WALKING_OUT_MARGIN;

      // Sideways and forwards are separate steps: a jelly in a corner opens
      // both, and neither is a diagonal room nobody has been to.
      if (Math.abs(centre.x) > edge) {
        this.makeRoomBeyond({ x: centre.x + Math.sign(centre.x) * AOI_CELL_SIZE, z: centre.z });
      }
      if (Math.abs(centre.z) > edge) {
        this.makeRoomBeyond({ x: centre.x, z: centre.z + Math.sign(centre.z) * AOI_CELL_SIZE });
      }
    }
  }

  /**
   * Where a client is looking, which is where it is.
   *
   * A watcher and its jelly are not the same thing and do not have to be in
   * the same place. Somebody may carry their view off to another part of the
   * world and leave their jelly behind: the jelly then belongs to the region
   * it is standing in, and the region the camera went to does not have it.
   * That is the point of regions rather than a bug to correct.
   *
   * Out-of-bounds is refused rather than clamped, like every other point a
   * client sends: a view at infinity would freeze the whole world.
   */
  setView(token: string, point: { x: number; z: number }): boolean {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.z)) return false;

    const place = { x: point.x, y: 0, z: point.z };
    if (!isInsideWorld(this.bounds, place)) {
      // One room beyond the edge is walking out, which makes the next room.
      // Further than that is not a step, it is a point out of the blue, and
      // the world is not grown to meet it.
      if (!this.makeRoomBeyond(point)) return false;
    }

    this.viewByClient.set(token, { x: point.x, z: point.z });
    this.remember(token, this.partition.keyOf(point));
    return true;
  }

  /**
   * Writes this room down as one this client has been in.
   *
   * Only on arriving: a view is reported every frame, and a list that grew
   * with frames rather than with rooms would be the same code over and over.
   */
  private remember(token: string, key: string): void {
    const code = this.rooms.enter(key).code;
    const been = this.visitedByClient.get(token) ?? [];
    const last = been[been.length - 1];
    // Standing still is not arriving, but the stamp is still of now: a room
    // you are in is a room you were in a moment ago.
    if (last !== undefined && last.code === code) {
      last.at = this.now();
      return;
    }

    // Been here before: it moves to the end rather than being written twice.
    const already = been.findIndex((room) => room.code === code);
    if (already >= 0) been.splice(already, 1);

    been.push({ code, at: this.now() });
    // The oldest fall off the front.
    while (been.length > VISITED_LIMIT) been.shift();
    this.visitedByClient.set(token, been);
  }

  /** The rooms this client has been in, oldest first, newest last. */
  visited(token: string): VisitedRoom[] {
    return (this.visitedByClient.get(token) ?? []).map((room) => ({ ...room }));
  }

  /**
   * A page of the rooms this client has been in, newest first.
   *
   * Asked for a page at a time because the list has no screenful-sized cap
   * any more: five hundred rooms down a channel that is polled twice a
   * second would be more bytes than the room itself sends.
   */
  visitedPage(token: string, from: number, count: number): {
    rooms: VisitedRoom[];
    total: number;
  } {
    const been = this.visitedByClient.get(token) ?? [];
    const start = Number.isFinite(from) ? Math.max(0, Math.floor(from)) : 0;
    const wanted = Number.isFinite(count) ? Math.max(0, Math.min(100, Math.floor(count))) : 0;

    const rooms: VisitedRoom[] = [];
    // Newest first: the room you are looking for is the one you just left.
    for (let at = been.length - 1 - start; at >= 0 && rooms.length < wanted; at--) {
      rooms.push({ ...been[at] });
    }

    return { rooms, total: been.length };
  }

  /**
   * Makes the room just outside the world, and widens the world to hold it.
   *
   * One room at a time: a world that grew to wherever somebody pointed would
   * be a world of empty floor with a wall at the horizon.
   */
  private makeRoomBeyond(point: { x: number; z: number }): boolean {
    const step = AOI_CELL_SIZE;
    if (
      Math.abs(point.x) > this.bounds.halfExtent + step
      || Math.abs(point.z) > this.bounds.halfExtent + step
    ) {
      return false;
    }

    const key = cellKeyOf(point.x, point.z);
    const floor = cellOf(key);
    const corner = Math.max(
      Math.abs(floor.minX), Math.abs(floor.maxX), Math.abs(floor.minZ), Math.abs(floor.maxZ),
    );
    // The floor a jelly can reach stops two short of the wall, so the wall
    // goes that far past the new room's far corner.
    const wanted = Math.min(MAX_WORLD_HALF_EXTENT, corner + 2);
    if (wanted > MAX_WORLD_HALF_EXTENT) return false;

    this.rooms.enter(key);

    if (wanted > this.bounds.halfExtent) {
      this.bounds = createWorldBounds(wanted, {
        walls: this.bounds.walls,
        ceiling: this.bounds.ceiling,
        interestRadius: this.bounds.interestRadius,
        bodyRadius: this.bounds.bodyRadius,
        nearRadius: this.bounds.nearRadius,
        cellCapacity: this.bounds.cellCapacity,
        roomCapacity: this.bounds.roomCapacity,
      });
      this.session.simulation.world.wallHalfExtent = this.bounds.halfExtent;
    }

    return true;
  }

  /** Forgets where a client was looking, so its jelly speaks for it again. */
  clearView(token: string): void {
    this.viewByClient.delete(token);
  }

  /**
   * Which interest cell a client is in: where it last said it was looking,
   * or the middle of its own jellies while it has not said. A client with
   * neither is shown the middle of the world, which is where its first jelly
   * will land.
   */
  cellKeyOf(token: string): string {
    const view = this.viewByClient.get(token);
    if (view) return this.partition.keyOf(view);

    return this.cellOfJellies(token);
  }

  /** The middle of a client's own jellies, rounded to a cell. */
  private cellOfJellies(token: string): string {
    let x = 0;
    let y = 0;
    let z = 0;
    let bodies = 0;

    for (const body of this.session.simulation.bodies) {
      if (this.ownerByBody.get(body.bodyId) !== token) continue;

      const centre = centreOf(body.lattice.getParticles());
      x += centre.x;
      y += centre.y;
      z += centre.z;
      bodies++;
    }

    if (bodies === 0) return this.partition.keyOf(MIDDLE);

    return this.partition.keyOf({ x: x / bodies, y: y / bodies, z: z / bodies });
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
  private bodySnapshots(): { body: SharedBodySnapshot; x: number; y: number; z: number }[] {
    return this.session.simulation.bodies.map((body) => {
      const owner = this.ownerByBody.get(body.bodyId);
      const particles = body.lattice.getParticles();
      const centre = centreOf(particles);

      return {
        x: centre.x,
        y: centre.y,
        z: centre.z,
        body: {
          id: body.bodyId,
          owner: owner === undefined ? 0 : (this.ownerNumbers.get(owner) ?? 0),
          color: this.colorByBody.get(body.bodyId) ?? null,
          positions: particles.flatMap(
            (particle) => [particle.position.x, particle.position.y, particle.position.z],
          ),
          scale: this.growth.scaleOf(body.bodyId),
          // What this jelly has earned, now that eating is earning.
          fed: this.earnedByBody.get(body.bodyId) ?? 0,
        },
      };
    });
  }

  private compose(
    sequence: number,
    bodies: readonly { body: SharedBodySnapshot; x: number; y: number; z: number }[],
    key?: string,
    nearOnly = false,
  ): SharedSnapshot {
    // No cell means the whole world, which is what a room small enough to
    // fit in one interest area sends anyway.
    const room = key ?? null;
    // A room whose near radius is its whole sight has no far ring, so there
    // is nothing to leave out and every message it sends is complete.
    const partial = nearOnly && this.bounds.nearRadius < this.bounds.interestRadius;
    const radius = partial ? this.bounds.nearRadius : this.bounds.interestRadius;
    // A body on its way out of a room reaches further than the room's floor
    // does: it has to be in both rooms for a moment or it blinks out.
    const bodyReach = Math.max(radius, partial ? this.bounds.nearRadius : this.bounds.bodyRadius);

    const snapshot: SharedSnapshot = {
      version: SNAPSHOT_FORMAT,
      epoch: this.epoch,
      sequence,
      step: this.step,
      simulationTime: this.step / 60,
      stepMs: this.stepMs,
      bodies: nearestFirst(
        room === null
          ? bodies
          : bodies.filter((entry) => isWithinRoom(this.partition, room, entry, bodyReach)),
        this.partition,
        room,
      ).slice(0, MAX_VISIBLE_BODIES).map((entry) => entry.body),
      pieces: (room === null
        ? this.pieces.pieces
        : this.pieces.pieces.filter(
          (piece) => isWithinRoom(this.partition, room, piece, radius),
        )
      ).map((piece) => ({ ...piece })),
      piecesToFull: this.growth.piecesToFull(this.pieces.volumeFraction),
      scaleLimit: this.growth.limit,
      halfExtent: this.bounds.halfExtent,
      // Every body in the world, before this payload's room was cut out of
      // it. Not capped by `MAX_VISIBLE_BODIES`: nobody has to draw it.
      all: bodies.length,
    };

    // Named only if this payload is one room. A room nobody has been to has
    // no code yet either: it is made when somebody arrives.
    const code = key === undefined ? undefined : this.rooms.get(key)?.code;
    if (code !== undefined) snapshot.code = code;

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
 && [piece.x, piece.y, piece.z].every((n) => Number.isFinite(n) && Math.abs(n) < limit)
 // A tier the viewer has no look for would be drawn as nothing at all.
 && Number.isInteger(piece.tier) && piece.tier >= 1 && piece.tier <= MORSEL_TIERS
 // A note off the keyboard has no colour, so the morsel would be drawn black.
 && Number.isInteger(piece.note) && piece.note >= 0 && piece.note < PIANO_KEYS;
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

  return snapshot.version === SNAPSHOT_FORMAT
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
 && (snapshot.near === undefined || snapshot.near === true)
 && (snapshot.all === undefined
 || (Number.isSafeInteger(snapshot.all) && snapshot.all >= 0))
 // A name to draw on the floor, so it is spelled the way the floor expects:
 // five letters or digits, and nothing a page would have to escape.
 && (snapshot.code === undefined || /^[A-Z0-9]{5}$/.test(snapshot.code));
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
function centreOf(
  particles: readonly { position: Vector3 }[],
): { x: number; y: number; z: number } {
  let x = 0;
  let y = 0;
  let z = 0;

  for (const particle of particles) {
    x += particle.position.x;
    y += particle.position.y;
    z += particle.position.z;
  }

  // Height is carried as well as the two flat coordinates. The plane has no
  // use for it - which room a jelly is in does not depend on how high it is -
  // but on a ball the direction from the centre is the only thing that says
  // where on the surface it stands, and that needs all three.
  return { x: x / particles.length, y: y / particles.length, z: z / particles.length };
}

/**
 * Sorts bodies by how close they are to the cell being sent.
 *
 * It only matters when there are more in sight than one message may carry:
 * then the nearest are the ones worth drawing. The order is left alone when
 * nothing is being left out, so the room keeps sending them in the order it
 * holds them.
 */
function nearestFirst<T extends Place>(
  entries: readonly T[],
  partition: RoomPartition,
  key: string | null,
): readonly T[] {
  if (key === null || entries.length <= MAX_VISIBLE_BODIES) return entries;

  return [...entries].sort(
    (a, b) => partition.distanceTo(key, a) - partition.distanceTo(key, b),
  );
}
