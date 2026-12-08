import { SimulationSession } from "../engine/SimulationSession";
import {
  DEMO_BODY_COLLISION_RADIUS, DEMO_JELLY_CENTERS,
} from "../physics/createDemoSimulation";
import { FLOW_MEMORY, FLOW_SOFTNESS, FLOW_SPREAD, FLOW_YIELD } from "../physics/flowRecipe";
import { JellyGrowth } from "../physics/JellyGrowth";
import { JellyPieces, type JellyPiece, type MorselRegion } from "../physics/JellyPieces";
import {
  DEFAULT_SHARED_ROOM_BOUNDS, DEFAULT_WORLD_BOUNDS,
  MAX_VISIBLE_BODIES, MAX_VISIBLE_PIECES, MAX_WORLD_HALF_EXTENT,
  coordinateLimitFor, createWorldBounds,
  type WorldBounds,
} from "../physics/WorldBounds";
import { GrabConstraint } from "../physics/constraints/GrabConstraint";
import { holdBinding } from "./grabHold";
import { Vector3 } from "../physics/math/Vector3";
import {
  homePlace, isWithinRoom, spherePartition, type Place, type RoomPartition,
} from "./partition";
import { RoundRoom } from "./roundRoom";
import { SPHERE_CELL_SIZE, sphereCellOf } from "./sphereCells";
import type { Particle } from "../physics/Particle";
import { MORSEL_TIERS, Rooms } from "./Rooms";
import {
  KEYBOARD_LAYOUT, type TuneNote, gapAfter, handOffsets, keysOf, tuneById,
} from "./tunes";
import { PIANO_KEYS } from "./piano";
import { SNAPSHOT_FORMAT } from "./snapshotCodec";

// The server sends snapshots as bytes, and loads this module as one bundle.
export { decodeSnapshot, encodeSnapshot } from "./snapshotCodec";
// The server reads the height asset off disk and hands the bytes back here:
// one copy of the height reading for the whole process, and no `node:fs` in
// a module the browser also builds. See `server/moon-ground.mjs`.
//
// The **round** one, and this module exports no other. A room's floor is a
// ball now, and `ground` is asked how far the surface is from the middle of
// the Moon along a direction - not how high it is over a flat map. The flat
// builder is still in `moonHeight` for `PhysicsWorld.floorField`, and a
// server handed that one by mistake floors its room near the Moon's centre,
// which is where every jelly in it then goes. Leaving a server one name to
// reach for is what stops that happening twice.
export { roundGroundFrom } from "../world/moonHeight";

/**
 * One tune laid out on the floor, and where it lies.
 *
 * `cells` is every region its morsels landed in, which is what stops those
 * regions growing food of their own; `pieces` is what it laid, so taking
 * this tune away leaves anybody else's standing.
 */
interface Stage {
  what: string;
  back: boolean;
  /** The region it was laid from, which is the room the player was in. */
  from: string;
  cells: Set<string>;
  pieces: Set<number>;
}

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
  /** What to call its owner, drawn over the jelly. Absent for a stranger. */
  name?: string;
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
 * How fast a jelly leaves the floor when it jumps.
 *
 * Enough to get a jelly's own height off the ground and no more. A jump is
 * for seeing over your own jelly and hopping a morsel, not for flying.
 */
const JUMP_SPEED = 5;

/** How close to the floor the lowest part of a jelly must be to jump. */
const STANDING_HEIGHT = 0.35;

/**
 * How fast a walking jelly may be rising, before the walk stops lifting it.
 *
 * Walking is along the floor. The floor is not flat, so a jelly shoved over
 * a rise is also shoved up it, and at the speeds the dial now allows that is
 * a jelly that leaves the ground: at the top step it was spending a tenth of
 * its time airborne and getting more than two units up, and a jelly in the
 * air eats nothing - the morsels it is walking over pass under it. Measured
 * on the real height grid with a tune laid across it.
 *
 * So the rise a shove gains is taken back, down to this, and nothing else
 * is: falling is untouched, a jump is untouched, and so is being knocked
 * about by somebody else. Not zero, because a jelly walking up a hill really
 * is rising, and taking all of it away is a jelly that cannot climb.
 */
const WALK_RISE = 1;

/** How long after a jump a jelly is allowed to be going up. */
const JUMP_GRACE_MS = 1200;

/**
 * How long after a shove a jelly is still held to the floor.
 *
 * A little longer than the 50 ms between shoves, so a held key or finger
 * holds it down without a gap, and short enough that letting go hands the
 * jelly straight back to the ordinary physics.
 */
const WALK_HOLD_MS = 120;

/**
 * How far off the floor a walking jelly is pulled back down from, and how
 * hard.
 *
 * Capping the rise took away every launch - measured on the Moon's own
 * ground, the rise at the moment a walking jelly was off the floor came to
 * zero everywhere - and left the other half of flying: walk off a lip at
 * nine units a second and the ground drops away underneath while the jelly
 * carries straight on. Nothing lifted it; it was simply not followed.
 *
 * So a walking jelly is pulled towards the floor it is walking on, at a
 * speed that grows with the gap, up to a walking pace of its own. Only
 * within reach of the ground: past that it is falling off something, and a
 * jelly dropped down a crater wall should fall the way everything else does.
 *
 * Measured over five places on the real ground, a tune laid across each and
 * walked at the top speed step, 60 s apiece:
 *
 * | pull | out of eating reach | airborne | highest | eaten |
 * |------|--------------------|----------|---------|-------|
 * | none | 0.7%               | 1.6%     | 1.12    | 409/410 |
 * | 3    | 0.0%               | 0.2%     | 0.83    | 410/410 |
 * | 6    | 0.0%               | 0.1%     | 0.53    | 410/410 |
 * | 12   | 0.0%               | 0.0%     | 0.49    | 410/410 |
 *
 * Six: the first that misses nothing without yanking the jelly down faster
 * than it walks.
 */
const WALK_STICK_REACH = 1.5;
const WALK_STICK_FROM = 0.15;
const WALK_STICK_RATE = 24;
const WALK_STICK_MOST = 6;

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
 * How far apart the keys of the test keyboard are laid, in units.
 *
 * Wider than a jelly can eat from, which is its own width plus the morsel's -
 * under a unit - so the keys go down one at a time and are heard as a scale
 * rather than as a chord. Eighty-eight of them in a line is a hundred and
 * thirteen units long, which is several rooms.
 */
export const NOTE_TEST_SPACING = 1.3;

/** Where a client with nowhere of its own is shown. See `homePlace`. */
const MIDDLE: Place = homePlace();

/**
 * How high over the Moon a drag may reach, in units.
 *
 * The flat room's ceiling is its own half-width, which on a ball would be
 * a reach of 174 units - most of the way to the far side. A jelly is one
 * unit, so this is about as high as anybody could want to lift one.
 */
const ROUND_CEILING = 16;

/**
 * The box a round world is held in.
 *
 * A ball has no walls, but the world still has a coordinate limit, which is
 * what refuses a point sent from nowhere. The box is the ball plus the reach
 * above it plus a little air, and nothing ever touches it: containment on a
 * ball is decided by height over the ground, in `RoundRoom`.
 */
function roundBounds(round: RoundRoom): WorldBounds {
  return createWorldBounds(
    Math.min(MAX_WORLD_HALF_EXTENT, round.radius + round.ceiling + 8),
    {
      walls: false,
      ceiling: round.ceiling,
      // How far a client is sent is about rooms, not about how wide the
      // world is: a room and a hand's width past its boundary, as the shared
      // room has always worked. Left to the defaults it would be 24 units -
      // a room and a half each way - and every payload would carry food and
      // jellies from rooms nobody is looking at.
      interestRadius: DEFAULT_SHARED_ROOM_BOUNDS.interestRadius,
      nearRadius: DEFAULT_SHARED_ROOM_BOUNDS.nearRadius,
      bodyRadius: DEFAULT_SHARED_ROOM_BOUNDS.bodyRadius,
      cellCapacity: DEFAULT_SHARED_ROOM_BOUNDS.cellCapacity,
      roomCapacity: DEFAULT_SHARED_ROOM_BOUNDS.roomCapacity,
    },
  );
}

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
const SPAWN_SEARCH_REACH = SPHERE_CELL_SIZE * 4;

/**
 * Morsels per square of floor: six over the first arena's floor, which was
 * ten wide. A wider room scatters more of them rather than the same six, so
 * widening the room does not quietly make growing slower.
 */
const MORSEL_DENSITY = 6 / 10 ** 2;

/** However wide a room is, this many morsels at most: a message carries them all. */
const MAX_MORSELS = 48;

/**
 * How far over the ground a morsel floats, on top of its own radius.
 *
 * The Moon's floor is not flat, and a morsel lying on it can be out of reach:
 * a jelly is a unit wide and its underside bridges anything narrower than
 * that, so food in a dip passes below the body without ever coming within
 * reach of a particle. A fifth of a unit puts the middle of a morsel at about
 * a third of a jelly's height, which is both reachable from standing on it
 * and tolerant of standing that much above it. Only this round floor floats
 * its food: the lab's floor is flat, so there is nothing to tolerate.
 */
const MORSEL_HOVER = 0.2;

/** How many morsels a floor of this reach holds, at the density above. */
function morselsFor(extent: number): number {
  const spread = Math.round(MORSEL_DENSITY * (2 * extent) ** 2);
  return Math.min(MAX_MORSELS, Math.max(1, spread));
}

/** Speed one keyboard push adds, and the most a jelly can be pushed to. */
/**
 * Nothing is earned and nothing is paid for.
 *
 * It went the other way twice. Eating used to make a jelly bigger, then it
 * paid coins and the coins bought size, speed and colour. Both made the
 * floor of food into the price of the controls, and a player who wanted a
 * slower walk for a slow tune had to go and eat for it first. So the dials
 * are simply open now (the user's decision): size and speed are set to
 * whatever the room allows, colour is free, and a morsel is a note to
 * sound and nothing else.
 */

/** How many steps of speed the dial has. */
export const SPEED_STEPS = 4;

/** How much faster each step of speed makes a jelly. */
export const SPEED_STEP = 0.25;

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

/** The shapes a body in the room can be in: springy jelly, or a flowing blob. */
export type JellyForm = "jelly" | "blob";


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
  /**
   * When each body last jumped, so a shove does not undo the jump.
   *
   * By body rather than by client: what jumped is the jelly, and a client
   * may own more than one.
   */
  private readonly jumpedAt = new Map<string, number>();
  /**
   * When each body was last shoved, so the floor can be held onto for as
   * long as somebody is walking and no longer.
   */
  private readonly walkedAt = new Map<string, number>();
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
  private readonly viewByClient = new Map<string, { x: number; y: number; z: number }>();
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
  private readonly seedRooms = new Map<string, { key: string; inside: Map<string, number[]> }>();

  /** The local trial asks the server to keep physical travel inside its room. */
  setSeedRoom(token: string, key: string | null): boolean {
    if (key === null) { this.seedRooms.delete(token); return true; }
    const bodyId = this.chosenBody(token);
    if (!bodyId) return false;
    const particles = this.session.simulation.world.getBodyParticles(bodyId);
    if (this.partition.keyOf(centreOf(particles)) !== key) return false;
    if (this.seedRooms.get(token)?.key !== key) {
      this.seedRooms.set(token, { key, inside: new Map([[bodyId,
        particles.flatMap((p) => [p.position.x, p.position.y, p.position.z])]]) });
    }
    return true;
  }

  private holdSeedRooms(): void {
    const world = this.session.simulation.world;
    for (const [token, room] of this.seedRooms) {
      for (const [id, owner] of this.ownerByBody) {
        if (owner !== token) continue;
        const particles = world.getBodyParticles(id);
        if (!particles.length) continue;
        if (this.partition.keyOf(centreOf(particles)) === room.key) {
          room.inside.set(id, particles.flatMap((p) => [p.position.x, p.position.y, p.position.z]));
          continue;
        }
        const last = room.inside.get(id);
        if (!last || last.length !== particles.length * 3) continue;
        this.restedBodies.delete(id);
        particles.forEach((p, i) => {
          p.position.set(last[i * 3], last[i * 3 + 1], last[i * 3 + 2]);
          p.previousPosition.copy(p.position);
          p.velocity.set(0, 0, 0);
        });
      }
    }
  }
  private readonly restedBodies = new Map<string, { until: number; positions: number[] }>();

  /** Short owner-requested rest, refreshed while a seed is being awakened. */
  rest(token: string): boolean {
    const id = this.chosenBody(token);
    if (!id) return false;
    const particles = this.session.simulation.world.getBodyParticles(id);
    if (!particles.length) return false;
    const held = this.restedBodies.get(id);
    this.restedBodies.set(id, { until: this.now() + 250,
      positions: held && held.until > this.now() ? held.positions
        : particles.flatMap((p) => [p.position.x, p.position.y, p.position.z]) });
    for (const p of particles) {
      p.velocity.set(0, 0, 0);
      p.previousPosition.copy(p.position);
    }
    return true;
  }

  private holdRestingBodies(): void {
    const world = this.session.simulation.world;
    for (const [id, held] of this.restedBodies) {
      const particles = world.getBodyParticles(id);
      if (held.until <= this.now() || particles.length * 3 !== held.positions.length) {
        this.restedBodies.delete(id);
        continue;
      }
      particles.forEach((p, i) => {
        p.position.set(held.positions[i * 3], held.positions[i * 3 + 1], held.positions[i * 3 + 2]);
        p.previousPosition.copy(p.position);
        p.velocity.set(0, 0, 0);
      });
    }
  }
  /**
   * Which test is laid out on the floor, or null for a room playing as
   * usual. While it is set the rooms do not stock: see `layTest`.
   */
  /**
   * The tunes laid out, one entry per player who has laid one.
   *
   * It was a single world-wide switch: laying a tune swept every room's
   * food away and stopped stocking everywhere, so one player in play mode
   * emptied the floor under everybody (the user's report). A tune is laid
   * in a place, so what it holds is the regions it actually covers - and
   * those are the only ones whose floors stop.
   */
  private readonly stages: Stage[] = [];
  /** Whether what is laid was laid back to front. */


  /**
   * Steps of speed in use, where a client has turned itself up.
   *
   * Absent means none of them: a new jelly starts at the slow walk the
   * room was tuned around, and winding it up is the client's own doing.
   */
  private readonly speedUsedByClient = new Map<string, number>();
  /** What each jelly has earned in its life, so the viewer can show it. */
  private readonly earnedByBody = new Map<string, number>();
  /**
   * What each client is called, for the name drawn over its jellies.
   *
   * The room does not keep records - whoever runs it does (`server/
   * players.mjs`) - so this is told to the room rather than looked up: a
   * client that has claimed an id has its name set, and one that has not is
   * nameless and is drawn without a label.
   */
  private readonly nameByClient = new Map<string, string>();
  /**
   * Who is a blob. Absent is jelly, which is nearly everybody.
   *
   * Kept per client rather than per body so that a jelly taken out and put
   * back - by travelling, or by being pushed out and let in again - comes
   * back in the shape its owner chose.
   */
  private readonly formByClient = new Map<string, JellyForm>();
  /**
   * The rooms somebody is watching, or null while the room has never been
   * told.
   *
   * Told nothing, the world stocks the rooms its jellies are standing in.
   * It used to scatter food over its whole floor instead, which a ball
   * cannot do: its whole floor is the Moon, and stocking 1,478 rooms would
   * be twenty thousand morsels nobody can see. Where somebody is, is where
   * the food is.
   */
  private watchedCells: string[] | null = null;
  /**
   * The rooms this world is made of. Nine to begin with, and one more every
   * time somebody looks into a part of the world nobody has been to.
   */
  private readonly rooms: Rooms;
  /** The clock the rooms grow their food back on, which tests replace. */
  private readonly now: () => number;
  /**
   * How this world is cut into rooms.
   *
   * One for the life of the world. Room codes, the visited list and the
   * morsel stock are all held by key, so swapping the partition under a
   * running world would hand a room somebody else's contents.
   */
  private readonly partition: RoomPartition;
  /**
   * The ball this room stands on.
   *
   * Not a choice any more. The shared room's floor is the Moon, and the Moon
   * is a ball: everything the plane used to answer with a constant - up is
   * +y, the floor is `ground(x, z)`, there are walls at the edge - comes
   * from here. The lab is still flat, and the lab does not use this class.
   * See `src/shared/roundRoom.ts` and docs/SPHERE_MOON.md.
   */
  private readonly round: RoundRoom;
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
     * How far the Moon's surface is from its centre in a direction.
     *
     * The one place the shape of the Moon becomes the floor: what jellies
     * stand on, what morsels rest on, and where newcomers are put down all
     * follow it. `src/world/moonHeight.ts`'s `roundGroundFrom` builds it
     * from the height asset. Left out the ball is smooth, which is a worse
     * Moon and a working room - and is what every test that does not ask
     * otherwise gets.
     */
    ground?: (x: number, y: number, z: number) => number;
  } = {}) {
    this.round = new RoundRoom({ groundAt: options.ground, ceiling: ROUND_CEILING });
    this.bounds = options.bounds ?? roundBounds(this.round);
    // Not a choice of its own: the shape of the floor decides how the floor
    // is cut into rooms. A setting would be a way of saying something the
    // floor already says, and a mismatched pair - square rooms over a ball -
    // would be a world whose rooms are nowhere near its jellies.
    this.partition = spherePartition();
    this.session = new SimulationSession();
    // Only for `refill`, which a round room never uses: its food is stocked
    // a region at a time, and a region of a ball is no box.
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
      hover: MORSEL_HOVER,
      random: options.random,
    });

    const world = this.session.simulation.world;
    // Gravity towards the Moon's centre, and the floor at its surface. From
    // here on the solver does the rest: see `PhysicsWorld.roundWorld`.
    world.roundWorld = {
      centre: this.round.centre,
      radiusAt: (x, y, z) => this.round.groundAt(x, y, z),
    };
    // A ball has no edge, so there is nothing for a wall to be at - and no
    // next room to make when somebody reaches one.
    world.wallHalfExtent = this.bounds.halfExtent;
    world.wallCollisionEnabled = false;

    // The room is elastic jelly: they bump into each other and do not stick.
    // The factory leaves bonding on, and unlike the lab there is no material
    // choice here to turn it off, so it is set once up front.
    this.session.setBondingEnabled(false);
    this.session.setShapeRelaxationEnabled(false);
    // Nobody flows unless they ask to, one body at a time. The recipe is set
    // up front because it is the room's, not something a client sends.
    this.session.setShapeMemory(FLOW_MEMORY);
    this.session.setShapeYield(FLOW_YIELD);
    this.session.setShapeStretchMost(FLOW_SPREAD);
    // The room belongs to whoever is in it: it starts with nothing of its
    // own - no jellies, and so no food either, since food follows people.
    this.session.removeJelly(0);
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
  private pickSpawn(view?: Place): Vector3 | null {
    // Where this client is looking, or the middle of the near side for one
    // that has not looked anywhere. A jelly added from another region
    // belongs to that region: going somewhere else and adding one is how you
    // bring a jelly along.
    const here = view ?? MIDDLE;

    for (const spacing of [SPAWN_BREATHING_ROOM, SPAWN_SPACING]) {
      const place = this.firstFreePlace(
        this.spawnRings(SPAWN_SEARCH_REACH, spacing, here), spacing,
      );
      if (place) return place;
    }

    return null;
  }

  /**
   * The first of these places that is empty and in a room with space left.
   *
   * There is no "inside" to check. A ball has no walls, every point of its
   * surface can be walked to, and what would be out of bounds is a height -
   * which `spawnRings` never produces.
   */
  private firstFreePlace(
    candidates: Iterable<Vector3>,
    spacing: number,
  ): Vector3 | null {
    for (const candidate of candidates) {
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
    middle: Place = MIDDLE,
  ): Generator<Vector3> {
    yield* this.roundSpawnRings(this.round, edge, spacing, middle);
  }

  /**
   * Rings of places going outward from a middle, walked along the ground.
   *
   * Each place is stepped out from the middle in the tangent plane and
   * dropped back onto the surface, then lifted clear of the ground. Lifted,
   * not placed on it: a jelly whose particles start *inside* the floor is
   * thrown out of it at the penetration depth over one step - about 42 units
   * a second, measured in docs/SPHERE_MOON.md - so a newcomer begins in the
   * air and falls, which is what the lab does too.
   *
   * A view that is not a place on the ball - the origin, which is the Moon's
   * centre, or a point sent before anybody has looked anywhere - starts at
   * where the two zero lines cross, which is the middle of the near side.
   */
  private *roundSpawnRings(
    round: RoundRoom,
    edge: number,
    spacing: number,
    middle: Place,
  ): Generator<Vector3> {
    const at = round.placeOf(middle.x, middle.y ?? 0, middle.z);
    const from = Math.hypot(middle.x, middle.y ?? 0, middle.z) > 1
      ? round.surfaceAt(at.lat, at.lon)
      : round.surfaceAt(0, 0);
    const clearance = DEMO_JELLY_CENTERS[0].y;

    yield lifted(round, from, clearance);

    // Not past the far side: rings wider than a quarter of the way round
    // would wrap and offer the same ground twice.
    const reach = Math.min(edge, (Math.PI * round.radius) / 2);
    const rings = Math.ceil(reach / spacing);

    for (let ring = 1; ring <= rings; ring++) {
      const radius = ring * spacing;
      const around = Math.max(6, Math.round((2 * Math.PI * radius) / spacing));

      for (let step = 0; step < around; step++) {
        const angle = (2 * Math.PI * step) / around;

        yield lifted(
          round,
          round.stepFrom(from, radius * Math.cos(angle), radius * Math.sin(angle)),
          clearance,
        );
      }
    }
  }

  /** Whether a jelly is already standing close enough to overlap this place. */
  private isTaken(place: Vector3, spacing: number): boolean {
    for (const body of this.session.simulation.bodies) {
      const centre = centreOf(body.lattice.getParticles());

      // Straight-line distance, which over the few units a jelly is wide is
      // the distance along the ground of a 174-unit ball to within a
      // thousandth. The plane used to drop the height, so that two jellies
      // one above the other were not in each other's way; there is no pair
      // of coordinates to drop here.
      const apart = Math.hypot(
        centre.x - place.x, centre.y - place.y, centre.z - place.z,
      );
      if (apart < spacing) return true;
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

  /**
   * How many morsels this client's jellies have taken between them.
   *
   * A jelly that goes takes its tally with it, so this falls back to zero
   * when somebody's jelly is swept away. Whoever keeps a running total of
   * it has to notice that and count from there.
   */
  fedBy(token: string): number {
    let fed = 0;
    for (const [id, owner] of this.ownerByBody) {
      if (owner === token) fed += this.earnedByBody.get(id) ?? 0;
    }
    return fed;
  }

  /**
   * Says what to call this client, or forgets the name for an empty one.
   *
   * Capped and stripped of control characters here as well as where it is
   * stored: this goes in a payload everybody in the room reads, and a name
   * that is a page long would push the rest of the message off.
   */
  setName(token: string, name: string): boolean {
    // Control characters out by code rather than by a character class: a
    // regular expression that holds them is one nobody can read, and the
    // linter will not have it either.
    const tidy = [...name]
      .map((letter) => {
        const code = letter.codePointAt(0) ?? 0;
        return code < 0x20 || code === 0x7f ? " " : letter;
      })
      .join("")
      .trim()
      .slice(0, 24);

    if (tidy.length === 0) {
      this.nameByClient.delete(token);
      return false;
    }

    this.nameByClient.set(token, tidy);
    return true;
  }

  /** What this client is called, or null for one that has not said. */
  nameOf(token: string): string | null {
    return this.nameByClient.get(token) ?? null;
  }

  /** Whether this room knows a layout by this name. */
  knowsTest(what: string): boolean {
    return what === KEYBOARD_LAYOUT || tuneById(what) !== null;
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
    // A blob's owner asked once, not once per body.
    if (this.formByClient.get(token) === "blob") this.shapeBody(added.bodyId, "blob");
    // A client with one jelly never has to say which one it means.
    this.choose(token, added.bodyId);
    // Food follows people, so a room that has just gained its first jelly
    // has a floor to stock. It costs nothing where somebody has already
    // said what they are watching: the rooms are the same ones.
    this.restock();
    return added.bodyId;
  }

  /**
   * Lets go of a client entirely: its jellies, its hold, its view, and the
   * coins it had saved.
   *
   * For a client the room has given up on after five minutes of silence,
   * which is not the same as somebody taking their own jelly out and
   * carrying on - that keeps where it has been and how it was dialled.
   */
  forget(token: string): number {
    const removed = this.removeJellies(token);

    this.clearView(token);
    this.nameByClient.delete(token);
    this.formByClient.delete(token);
    this.speedUsedByClient.delete(token);
    this.chosenByClient.delete(token);
    this.visitedByClient.delete(token);

    return removed;
  }

  /** Removes the jellies this token owns. Returns how many went. */
  removeJellies(token: string): number {
    this.seedRooms.delete(token);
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
    this.jumpedAt.delete(bodyId);
    this.walkedAt.delete(bodyId);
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
    this.restedBodies.delete(bodyId);

    const world = this.session.simulation.world;
    const particles = world.getBodyParticles(bodyId);
    if (particles.length === 0) return false;

    // How far off the ground, not how high up: on a floor that is ground, a
    // jelly standing on a highland is three units up and still standing on
    // it, and measuring from zero would leave the highlands a place nobody
    // can jump.
    const round = this.round;
    const lowest = Math.min(...particles.map(
      (one) => round.heightOver(one.position.x, one.position.y, one.position.z),
    ));
    if (!Number.isFinite(lowest) || lowest > STANDING_HEIGHT) return false;

    // Away from the Moon's centre, which is the only "up" there is. Taken
    // once for the whole jelly rather than per particle: each particle leans
    // a hair differently, and a jump that pushed them apart would stretch
    // the jelly instead of lifting it.
    const centre = centreOf(particles);
    const up = round.up(centre.x, centre.y, centre.z);

    for (const particle of particles) {
      particle.velocity.x += up.x * JUMP_SPEED;
      particle.velocity.y += up.y * JUMP_SPEED;
      particle.velocity.z += up.z * JUMP_SPEED;
    }
    // So the next shove does not take the jump straight back off it.
    this.jumpedAt.set(bodyId, this.now());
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
    this.restedBodies.delete(bodyId);

    // A direction, whatever was sent: the strength is not the caller's to pick.
    // Speed is bought a step at a time, and it is the client's rather than
    // the jelly's: what they paid for is how fast they get about.
    const bought = 1 + this.speedStepsUsed(token) * SPEED_STEP;
    const ceiling = MAX_PUSH_SPEED * bought;
    const world = this.session.simulation.world;
    // Walking does not lift a jelly off the floor, unless it has just jumped.
    this.walkedAt.set(bodyId, this.now());
    const rise = this.risingAllowed(bodyId);
    this.shoveRound(this.round, world.getBodyParticles(bodyId),
      x / length, z / length, bought, ceiling, rise);
    world.wakeBody(bodyId);
    return true;
  }

  /**
   * The same shove, along the ground of a ball.
   *
   * What the client sends is unchanged: a flat pair, `x` across and `z` down
   * the rows, which on the unrolled map was already east and south. Here it
   * is read as east and south in the tangent plane where the jelly stands,
   * so the wire says the same thing it always did and the keys point the way
   * they look on screen.
   *
   * One direction for the whole jelly, worked out at its middle, for the
   * reason a jump is: a per-particle direction would shove the near side
   * differently from the far side and squeeze the jelly rather than move it.
   *
   * The speed held down is the part along the ground. Falling and jumping
   * are not what the key did, and capping the whole speed would have a shove
   * quietly slow a jelly's fall.
   */
  private shoveRound(
    round: RoundRoom,
    particles: readonly Particle[],
    east: number,
    south: number,
    bought: number,
    ceiling: number,
    riseMost: number = Infinity,
  ): void {
    const middle = centreOf(particles);
    const frame = round.basis(middle.x, middle.y, middle.z);
    const up = round.up(middle.x, middle.y, middle.z);
    const step = PUSH_SPEED * bought;
    const along = {
      x: frame.east.x * east + frame.south.x * south,
      y: frame.east.y * east + frame.south.y * south,
      z: frame.east.z * east + frame.south.z * south,
    };

    for (const particle of particles) {
      const speed = particle.velocity;
      speed.x += along.x * step;
      speed.y += along.y * step;
      speed.z += along.z * step;

      // The part of the speed that is along the ground: everything but the
      // part going straight up or down.
      const rising = speed.x * up.x + speed.y * up.y + speed.z * up.z;
      const flat = {
        x: speed.x - up.x * rising,
        y: speed.y - up.y * rising,
        z: speed.z - up.z * rising,
      };
      const across = Math.hypot(flat.x, flat.y, flat.z);
      if (across <= ceiling) continue;

      const held = ceiling / across;
      speed.x = up.x * rising + flat.x * held;
      speed.y = up.y * rising + flat.y * held;
      speed.z = up.z * rising + flat.z * held;
    }

    if (riseMost === Infinity) return;

    // What the whole jelly is doing, not each particle: taking the rise off
    // one particle at a time would flatten the wobble a walk is made of, and
    // on a slope the near side rises while the far side falls. One number for
    // the body keeps its shape and takes away only the launch.
    let lifting = 0;
    for (const particle of particles) {
      const speed = particle.velocity;
      lifting += (speed.x * up.x + speed.y * up.y + speed.z * up.z) / particles.length;
    }
    if (lifting <= riseMost) return;

    const take = lifting - riseMost;
    for (const particle of particles) {
      const speed = particle.velocity;
      speed.x -= up.x * take;
      speed.y -= up.y * take;
      speed.z -= up.z * take;
    }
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
   * Takes this client's jelly to the room with this code, for coins.
   *
   * The jelly goes, not the camera: the camera follows the jelly, and a
   * camera that went alone would be somebody watching a room they are not
   * in. The body keeps its shape and its speed - it is the same jelly, put
   * down somewhere else - and the client's view goes with it so the next
   * payload is of the room it arrived in.
   *
   * Free, and only to a room this client has already walked to. It cost
   * fifty, because a free way to skip the floor between rooms would make
   * that floor scenery - but what the price charged for was the walk back,
   * which is a walk somebody has already done once. Somewhere nobody has
   * been is still reached by walking there.
   *
   * Refused when the code names no room, when this client has not been in
   * it, or when there is nowhere free to stand in it.
   */
  goTo(token: string, code: string): boolean {
    if (typeof code !== "string" || !/^[A-Z0-9]{5}$/.test(code)) return false;
    // Any room that exists, not only the ones this client has been to: a
    // code is how one player tells another where they are, and that is the
    // use the user asked for. A room comes into being when somebody looks
    // at it, so a code nobody has ever been to answers to nothing - which
    // is refused below, by `ofCode`.

    const bodyId = this.chosenBody(token);
    if (bodyId === null) return false;
    this.restedBodies.delete(bodyId);

    const room = this.rooms.ofCode(code);
    if (!room) return false;
    const seedRoom = this.seedRooms.get(token);
    if (seedRoom && seedRoom.key !== room.key) return false;

    const middle = this.partition.centreOf(room.key);

    const world = this.session.simulation.world;
    const particles = world.getBodyParticles(bodyId);
    if (particles.length === 0) return false;

    // Where it would stand is checked before it is moved: a jelly put down
    // on top of somebody else is worse than a refusal.
    const standing = centreOf(particles);
    const landing = this.firstFreePlace(
      this.spawnRings(SPHERE_CELL_SIZE / 2, SPAWN_SPACING, middle),
      SPAWN_SPACING,
    );
    if (!landing) return false;

    // Dragging it while it travels would pull it straight back.
    this.endGrab(token);

    // All three axes. It moved in x and z alone, which is a flat world's
    // idea of travel: on a ball the ground's height is which way it leans,
    // and a trip to the far side left the jelly at half the Moon's radius -
    // underground. Nearby rooms hid it, their floors being nearly level
    // with this one.
    const dx = landing.x - standing.x;
    const dy = landing.y - standing.y;
    const dz = landing.z - standing.z;
    for (const particle of particles) {
      particle.position.x += dx;
      particle.position.y += dy;
      particle.position.z += dz;
      // The step before it moved has to move with it, or the solver reads the
      // whole journey as this frame's speed and fires the jelly off.
      particle.previousPosition.x += dx;
      particle.previousPosition.y += dy;
      particle.previousPosition.z += dz;
    }
    world.wakeBody(bodyId);

    this.setView(token, middle);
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
  whereIsJelly(token: string): { x: number; y: number; z: number } | null {
    const bodyId = this.chosenBody(token);
    if (bodyId === null) return null;

    const particles = this.session.simulation.world.getBodyParticles(bodyId);
    if (particles.length === 0) return null;

    const middle = centreOf(particles);

    // All three, because the page uses this to point its camera at the
    // jelly, and on a ball no pair of coordinates says where that is.
    return { x: middle.x, y: middle.y, z: middle.z };
  }

  /**
   * Lays a test on the floor beside this client, and says how many morsels.
   *
   * A morsel's note comes from its id, so the floor a room grows on its own
   * offers whatever notes it happened to offer: a note that never sounds is
   * indistinguishable from a note that never came up. A test lays chosen
   * notes instead - the whole keyboard, or a tune.
   *
   * **It puts the rooms' own floors away while it runs.** Food scattered
   * between the test's morsels would be heard as part of it, and a wrong
   * note in a tune everybody knows is exactly the thing this is for
   * finding. The floors come back when the test is let go: a room grows
   * its own on its own clock, and nothing of it was spent.
   *
   * **Laid in one line, running east.** A ring round the player held the
   * whole keyboard inside one room, but the order of it was only the order
   * the rings were laid in, so a key heard out of place said nothing about
   * which key it was. In a line a player walks the order. The line is
   * longer than a room - each room sends the part of it that room holds, so
   * the far end arrives as the player gets to it.
   *
   * The gaps are the test's own. The keyboard is evenly spaced; a tune's
   * gaps are **the rhythm** (`gapAfter`), because the morsels have no clock
   * and the sound is struck when one is eaten. Walk at a steady pace and
   * the tune comes out in time.
   *
   * Laid step by step rather than all measured from one point: a step out
   * along the tangent and back down to the ball shortens as it goes, and
   * measured from one end the far morsels would land under a unit apart and
   * be eaten in handfuls.
   *
   * It starts from the **middle of the room** this client is in rather than
   * from the client itself, so the start is somewhere a player can find
   * again. Anything an earlier test laid goes first.
   */
  layTest(token: string, what: string = KEYBOARD_LAYOUT, back = false): number {
    const tune = tuneById(what);
    if (tune === null && what !== KEYBOARD_LAYOUT) return -1;

    const written: readonly TuneNote[] = tune
      ? tune.notes
      : Array.from({ length: PIANO_KEYS }, (_, key) => ({ key, beats: 0 }));
    // Back to front, which is a retrograde and not a mirror: the gap after
    // a note is that note's own length, so reversing the list carries each
    // note's length with it and the rhythm comes out backwards too. For the
    // keyboard it is the eighty-eight walked downhill instead of up.
    const notes = back ? [...written].reverse() : written;

    const from = this.cellKeyOf(token);
    const middle = this.partition.centreOf(from);
    const at = this.round.placeOf(middle.x, middle.y ?? 0, middle.z);

    // Whatever this player had out goes first, wherever they left it.
    this.endTest(token);

    const stage: Stage = { what, back, from, cells: new Set([from]), pieces: new Set() };
    // On the list before the morsels go down: laying is the thing that
    // turns the mode on, and `restock` must already be held off for these
    // regions when it does. The regions the tune reaches are added as it
    // is laid - a long tune runs well past the room it starts in.
    this.stages.push(stage);

    let ground = this.round.surfaceAt(at.lat, at.lon);
    let laid = 0;

    for (const note of notes) {
      const keys = keysOf(note);
      const across = handOffsets(keys.length);

      for (let hand = 0; hand < keys.length; hand++) {
        // A chord goes across the line, not along it: distance along the
        // line is time, and these are meant to sound together. The whole
        // handful is inside a jelly's width, so one pass takes them all.
        const spot = keys.length === 1
          ? ground
          : this.round.stepFrom(ground, 0, across[hand]);

        const piece = this.pieces.layNote(
          spot, this.round.up(spot.x, spot.y, spot.z), keys[hand],
        );

        if (piece !== null) {
          stage.pieces.add(piece);
          stage.cells.add(this.partition.keyOf(spot));
          laid++;
        }
      }

      ground = this.round.stepFrom(
        ground, tune ? gapAfter(note.beats) : NOTE_TEST_SPACING, 0,
      );
    }

    // The rooms the tune lies across give up their own floors, and only
    // those: a note of the room's own between two notes of the tune reads
    // as the tune being wrong, and anywhere else it is just the floor.
    this.pieces.clearGrown(stage.cells);

    return laid;
  }

  /** The tune laid out where this client is, or null for an ordinary room. */
  private stageFor(token: string): Stage | null {
    const key = this.cellKeyOf(token);

    for (const stage of this.stages) if (stage.cells.has(key)) return stage;

    return null;
  }

  /**
   * Which test is laid out where this client is standing.
   *
   * By client rather than by world: a tune is laid in a place now, and a
   * player in another part of the Moon is in a room playing as usual.
   */
  testLaidFor(token: string): { what: string; back: boolean } | null {
    const stage = this.stageFor(token);

    return stage === null ? null : { what: stage.what, back: stage.back };
  }

  /** Whether any tune is laid out anywhere. For tests and for tidying up. */
  get testLaid(): string | null {
    return this.stages.length === 0 ? null : this.stages[0].what;
  }

  /**
   * Takes the test away and lets the rooms grow their floors again.
   *
   * The morsels the test laid go with it. What a player ate of them is
   * theirs - the coins were paid when it was eaten - and the rooms start
   * from whatever they were holding when the test began.
   */
  endTest(token?: string): number {
    // One client's own tune, or - told nothing - every tune out there,
    // which is what starting the room over wants.
    const ending = token === undefined
      ? [...this.stages]
      : [this.stageFor(token)].filter((one): one is Stage => one !== null);

    if (ending.length === 0) return 0;

    let gone = 0;
    for (const stage of ending) {
      const at = this.stages.indexOf(stage);
      if (at >= 0) this.stages.splice(at, 1);
      gone += this.pieces.clearLaid(stage.pieces);
    }

    this.restock();

    return gone;
  }

  /** Steps of speed this client is actually moving at. */
  private speedStepsUsed(token: string): number {
    const used = this.speedUsedByClient.get(token);

    return used === undefined
      ? 0
      : Math.min(SPEED_STEPS, Math.max(0, used));
  }

  /**
   * Where this client's two dials stand, and how far they go.
   *
   * It was a purse, and the name stuck to the route (`/api/shared/wallet`)
   * when the coins went: what a client asks for here is still its own
   * business rather than the room's, which is why it is not in the
   * snapshot - that is a packed byte format everybody in the room shares.
   */
  wallet(token: string): {
    speedSteps: number;
    speedUsing: number;
    size: number;
    sizeLimit: number;
    form: JellyForm;
  } {
    const bodyId = this.chosenBody(token);

    return {
      speedSteps: SPEED_STEPS,
      speedUsing: this.speedStepsUsed(token),
      size: bodyId === null ? 1 : this.growth.scaleOf(bodyId),
      sizeLimit: this.growth.limit,
      form: this.formOf(token),
    };
  }

  /**
   * Turns this client's jelly into a blob, or back into jelly.
   *
   * Only this client's. The room's floor is shared and its food is shared,
   * but what somebody is made of is their own: `PhysicsWorld.setBodyFlowing`
   * names the body rather than the world, so a blob flowing in one place
   * leaves everyone else springy.
   */
  setForm(token: string, form: JellyForm): boolean {
    if (form !== "jelly" && form !== "blob") return false;

    if (form === "blob") this.formByClient.set(token, form);
    else this.formByClient.delete(token);

    for (const [id, owner] of this.ownerByBody) {
      if (owner === token) this.shapeBody(id, form);
    }

    return true;
  }

  /** Puts one body into a shape: flowing and soft, or springy jelly again. */
  private shapeBody(bodyId: string, form: JellyForm): void {
    this.session.simulation.world.setBodyFlowing(bodyId, form === "blob");
    this.session.setBodySoftness(bodyId, form === "blob" ? FLOW_SOFTNESS : 1);
  }

  /** What this client is made of. Jelly until it says otherwise. */
  formOf(token: string): JellyForm {
    return this.formByClient.get(token) ?? "jelly";
  }

  /**
   * Sets this client's speed, anywhere from a standstill's worth to the
   * fastest the room pushes.
   *
   * A tune is played by walking it at the right pace, so the pace is the
   * player's to pick - it is not something to earn first.
   */
  setSpeed(token: string, steps: number): boolean {
    if (!Number.isFinite(steps)) return false;

    this.speedUsedByClient.set(
      token, Math.min(SPEED_STEPS, Math.max(0, Math.round(steps))),
    );
    return true;
  }

  /**
   * Sets this client's jelly anywhere between its built size and the
   * biggest the room allows.
   *
   * A smaller jelly reaches less far, which is the point of being able to
   * turn it down - a big one takes two morsels of a close-laid tune in the
   * pass where a small one takes only the note it is standing on.
   */
  setSize(token: string, scale: number): boolean {
    const bodyId = this.chosenBody(token);
    if (bodyId === null) return false;

    return this.growth.setScale(bodyId, scale);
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
    if (!this.round.contains(point)) return false;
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
    this.restedBodies.delete(bodyId);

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
    const point = this.round.clamp(rawPoint);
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
    this.seedRooms.clear();
    this.restedBodies.clear();
    this.grabs.clear();
    this.colorByBody.clear();
    this.growth.clear();
    this.pieces.clear();
    // The rooms go with the floor they held. A room that remembered its
    // stock would read the reset as somebody having eaten it.
    this.rooms.clear();
    // Empty again, not back to one jelly nobody asked for.
    this.session.setJellyCount(1);
    this.session.removeJelly(0);
    this.ownerByBody.clear();
    this.jumpedAt.clear();
    this.walkedAt.clear();
    // Stocked last, because food follows people: asked before the jellies
    // were taken out, it would lay a floor for rooms nobody is in any more.
    this.restock();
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
    // Test mode holds a floor where it is: what is on the ground under a
    // tune has to be what the tune laid, or a note heard between two of its
    // notes is the room's own food and reads as the tune being wrong. Only
    // the rooms a tune lies across - the rest of the Moon goes on eating.
    const staged = this.stagedCells();

    const now = this.now();
    const held = this.morselsByRoom();

    const regions = new Map<string, MorselRegion>();
    // Told nothing, the rooms the jellies are in: see `watchedCells`.
    const watching = this.watchedCells ?? this.roomsWithJellies();

    for (const watched of watching) {
      for (const key of this.partition.within(watched, this.bounds.interestRadius)) {
        if (regions.has(key) || staged.has(key)) continue;

        // Looking into a part of the world nobody has been to makes the room
        // there, with its own floor and its own stock.
        this.rooms.enter(key);

        // What the room holds, including the morsels set aside while
        // nobody was watching: walking away is not eating.
        const quota = this.rooms.quotaOf(key, held.get(key) ?? 0, now);

        regions.set(key, this.roundRegion(this.round, key, quota));
      }
    }

    this.pieces.stock(regions.values());
  }

  /** Every region a tune is laid across, so its floor is left alone. */
  private stagedCells(): Set<string> {
    const cells = new Set<string>();

    for (const stage of this.stages) for (const key of stage.cells) cells.add(key);

    return cells;
  }

  /**
   * The rooms this world's jellies are standing in.
   *
   * What a world that has never been told who is watching stocks. A ball has
   * no "whole floor" to scatter food over, and the honest reading of nobody
   * having said is that the people in the room are what there is to go on.
   */
  private roomsWithJellies(): string[] {
    const rooms = new Set<string>();

    for (const body of this.session.simulation.bodies) {
      rooms.add(this.partition.keyOf(centreOf(body.lattice.getParticles())));
    }

    return [...rooms];
  }

  /**
   * A room's worth of ground on the ball, for the food to be scattered over.
   *
   * There is nothing to clip. The flat room holds its food back from the
   * walls, because a morsel past the wall is one nothing could ever reach;
   * a ball has no walls and every part of it can be walked to.
   *
   * A place is drawn uniformly in latitude and longitude rather than by
   * area, so a room's food leans very slightly poleward inside it. A room is
   * about five degrees of latitude tall, over which the lean is under half a
   * percent - and the polar cap, where it would matter, is a ring of three
   * rooms nobody is likely to stand in.
   */
  private roundRegion(round: RoundRoom, key: string, quota: number): MorselRegion {
    const cell = sphereCellOf(key);

    return {
      key,
      // The box is not used when a region places its own morsels. It is
      // still filled in honestly, as the patch's own corners on the map, so
      // anything that reads it is not reading zeros.
      minX: cell.minLon,
      maxX: cell.maxLon,
      minZ: cell.minLat,
      maxZ: cell.maxLat,
      quota,
      place: (random) => {
        const lat = cell.minLat + random() * (cell.maxLat - cell.minLat);
        const lon = cell.minLon + random() * (cell.maxLon - cell.minLon);
        const ground = round.surfaceAt(lat, lon);

        return {
          x: ground.x,
          y: ground.y,
          z: ground.z,
          up: round.up(ground.x, ground.y, ground.z),
        };
      },
    };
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

    for (const watched of this.watchedCells ?? this.roomsWithJellies()) {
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

  /**
   * How fast this body is allowed to be rising while it is walked.
   *
   * No limit at all for a moment after a jump: a jump is a rise somebody
   * asked for, and the walk they are holding down would take it straight
   * back off.
   */
  private risingAllowed(bodyId: string): number {
    const jumped = this.jumpedAt.get(bodyId) ?? -Infinity;

    return this.now() - jumped < JUMP_GRACE_MS ? Infinity : WALK_RISE;
  }

  /**
   * Keeps whoever is walking on the floor, every step rather than every
   * shove.
   *
   * The shove arrives every 50 ms and the world is solved every 16, and the
   * launch is not the shove's doing: the ground rises under a jelly moving
   * fast and the floor pushes its particles out. Taking the rise off only
   * where the shove lands leaves two steps in three to be thrown by a bump,
   * which is a jelly that still flies - measured, after capping the shove.
   */
  private holdWalkersDown(): void {
    if (this.walkedAt.size === 0) return;

    const world = this.session.simulation.world;
    const now = this.now();

    for (const [bodyId, when] of this.walkedAt) {
      // Only while somebody is actually walking: let go of a jelly that was
      // last shoved a moment ago, or a thrown jelly would never fly again.
      if (now - when > WALK_HOLD_MS) {
        this.walkedAt.delete(bodyId);
        continue;
      }

      const rising = this.risingAllowed(bodyId);
      if (rising === Infinity) continue;

      const particles = world.getBodyParticles(bodyId);
      if (particles.length === 0) {
        this.walkedAt.delete(bodyId);
        continue;
      }
      // Standing on the floor, not falling into a crater: a jelly on its way
      // down is not being lifted by anything.
      const middle = centreOf(particles);
      const up = this.round.up(middle.x, middle.y, middle.z);
      let lifting = 0;
      for (const particle of particles) {
        const speed = particle.velocity;
        lifting += (speed.x * up.x + speed.y * up.y + speed.z * up.z) / particles.length;
      }
      // Up to the cap while walking, and no further.
      let take = lifting > rising ? lifting - rising : 0;

      // And then held to the floor: a gap this walk did not ask for is
      // closed at a speed that grows with it.
      const clear = Math.min(...particles.map(
        (one) => this.round.heightOver(one.position.x, one.position.y, one.position.z),
      ));
      if (Number.isFinite(clear) && clear > WALK_STICK_FROM && clear < WALK_STICK_REACH) {
        const wanted = Math.min(
          WALK_STICK_MOST, (clear - WALK_STICK_FROM) * WALK_STICK_RATE,
        );
        // What it is already doing counts: a jelly on its way down fast
        // enough needs no help.
        const falling = take - lifting;
        if (falling < wanted) take = lifting + wanted;
      }
      if (take <= 0) continue;

      for (const particle of particles) {
        const speed = particle.velocity;
        speed.x -= up.x * take;
        speed.y -= up.y * take;
        speed.z -= up.z * take;
      }
    }
  }

  advance(seconds: number): void {
    this.session.advance(seconds, (dt) => {
      this.step++;
      this.growth.advance(this.session.simulation.world, dt, DEMO_BODY_COLLISION_RADIUS);
      this.holdWalkersDown();
      this.holdRestingBodies();
      this.holdSeedRooms();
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

    // Nothing is earned by it. What eating does is sound the morsel's note
    // and take it off the floor; the tally is kept so the room can say how
    // many a jelly has taken.
    for (const { bodyId, tier } of fed) {
      if (!this.ownerByBody.has(bodyId)) continue;

      this.earnedByBody.set(bodyId, (this.earnedByBody.get(bodyId) ?? 0) + tier);
    }
    if (fed.length > 0) this.restock();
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
   *
   * All three coordinates matter now that the floor is a ball: which way a
   * camera lies from the Moon's centre is the whole of where it is looking,
   * and no pair of them says it. A client that sends two is taken at its
   * word - height zero - which puts its view on the equator, and is refused
   * outright if it sends the origin.
   */
  setView(token: string, point: { x: number; y?: number; z: number }): boolean {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.z)) return false;
    const height = point.y ?? 0;
    if (!Number.isFinite(height)) return false;

    const place = { x: point.x, y: height, z: point.z };

    // There are no walls to be outside of and no world to grow: the whole
    // Moon is here. What is refused is a view with no direction at all - the
    // Moon's own centre, which is not a place anybody can look from - and one
    // beyond the coordinate limit, which is a number out of the blue rather
    // than a camera.
    const far = Math.hypot(place.x, place.y, place.z);
    if (far < 1 || far > this.bounds.coordinateLimit) return false;

    this.viewByClient.set(token, place);
    this.remember(token, this.partition.keyOf(place));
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
          // What to call whoever owns it, where they have said. Left out
          // rather than sent empty: most of a room's jellies have no name,
          // and an absent field is a byte instead of a field.
          ...(owner !== undefined && this.nameByClient.has(owner)
            ? { name: this.nameByClient.get(owner) }
            : {}),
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
      // Cut to what a message may carry, so a room that somehow holds more
      // sends fewer morsels rather than a payload the page throws away
      // whole. It once did throw them away, and the page stopped dead.
      pieces: (room === null
        ? this.pieces.pieces
        : this.pieces.pieces.filter(
          (piece) => isWithinRoom(this.partition, room, piece, radius),
        )
      ).slice(0, MAX_VISIBLE_PIECES).map((piece) => ({ ...piece })),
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
 && Number.isSafeInteger(body.fed) && body.fed >= 0
 && (body.name === undefined
 || (typeof body.name === "string" && body.name.length > 0 && body.name.length <= 24));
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
 && Array.isArray(snapshot.pieces) && snapshot.pieces.length <= MAX_VISIBLE_PIECES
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
/**
 * A point on the ground, lifted this far clear of it.
 *
 * Where a jelly's middle goes to be standing here, which is `standing`'s job
 * on the plane. The direction is kept and only the distance from the centre
 * changes, so a jelly is put down over the ground it was offered and not
 * over somewhere else.
 */
function lifted(round: RoundRoom, ground: Vector3, clearance: number): Vector3 {
  const up = round.up(ground.x, ground.y, ground.z);
  const far = Math.hypot(ground.x, ground.y, ground.z) + clearance;

  return new Vector3(up.x * far, up.y * far, up.z * far);
}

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
