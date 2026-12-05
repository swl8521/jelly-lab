/**
 * How big the world is.
 *
 * Three questions used to share one constant: how far the simulation keeps
 * bodies in, how far a client may name a point, and how far the renderer
 * draws. They are not the same question — a large world needs no walls and
 * still needs a coordinate limit — so they are separated here and the
 * renderer is told the size rather than compiling it in.
 *
 * See docs/MULTIPLAYER_DESIGN.md, stage 1.
 */
export interface WorldBounds {
  /** Half the width of the simulated area, in jelly widths. */
  readonly halfExtent: number;
  /** Whether the simulation keeps bodies inside that area with walls. */
  readonly walls: boolean;
  /** The highest point a client may name. */
  readonly ceiling: number;
  /**
   * A coordinate past this is refused whatever it claims to be. Kept well
   * clear of the world itself: a body that has been flung may be outside the
   * walls for a step, and refusing the snapshot it appears in would blank the
   * whole room over one jelly.
   */
  readonly coordinateLimit: number;
  /**
   * How far from a client the world is sent. Smaller means less traffic and a
   * shorter sight; the default takes in the whole of the arena, so the room
   * this project started with sends everything to everyone as it always did.
   */
  readonly interestRadius: number;
  /**
   * How far from a client the world is sent at the full rate.
   *
   * Between this and `interestRadius` a body is still sent, but only in every
   * fourth message: a jelly at the edge of sight wobbling a fifth as often is
   * not what anyone is looking at. The default equals `interestRadius`, so
   * the room this project started with has no far ring at all and every
   * message it sends is complete.
   */
  readonly nearRadius: number;
  /**
   * How far from a client a body is sent, where that is further than the
   * floor is.
   *
   * Bodies move and floors do not. A room's floor is its own, but a jelly
   * on its way out of a room has to be in both for a moment. The default
   * equals `interestRadius`, so a world that does not care sends both the
   * same distance.
   */
  readonly bodyRadius: number;
  /**
   * How many jellies the whole world may hold.
   *
   * The cell cap bounds one place; this bounds the server's own step, which
   * is one thread however widely the jellies are spread. A world with
   * watchers in a few far-apart places can afford more, because the parts
   * nobody is in are not stepped at all.
   */
  readonly roomCapacity: number;
  /**
   * How many jellies one cell may hold.
   *
   * A world can be made as wide as you like, but what costs is how many
   * bodies end up in the same place: everyone crowding one spot is the worst
   * case for both the solver and the payload. This caps that spot rather than
   * the world. The default equals the room's own cap, so the arena behaves as
   * it always has.
   */
  readonly cellCapacity: number;
}

/** The arena this project started with: one table, for the lab's own jellies. */
export const DEFAULT_WORLD_HALF_EXTENT = 7;

/**
 * How wide a shared room is, which is not the lab's arena any more.
 *
 * Three rooms across, each one the size of the arena people already know
 * (`AOI_CELL_SIZE`): the nine a world starts with. More are made as people
 * walk out of them.
 *
 * It is also what measurement wanted. A room's step cost follows how many
 * jellies are *awake*, and a jelly shoved by its neighbour wakes up, so what
 * costs is how close together people stand. Sixteen in the lab's arena cannot
 * stand at arm's length - there is no floor for it - and dragging one wakes
 * 7.5 of them for 4.5ms a step. The same sixteen with room to spread wake 2.8
 * for 1.6ms, less than eight cost in the old arena.
 * See `docs/physics/spawn-spread-2026-12-03.json`.
 */
export const SHARED_ROOM_HALF_EXTENT = 24;

/**
 * How far past its own boundary a room's floor is shown.
 *
 * A hand's width, so the food on screen is this room's food: a room is
 * stocked with what that room holds, and handing out the next room's
 * morsels would be two rooms' floor in one payload.
 */
export const ROOM_OVERLAP = 3;

/**
 * How far past a boundary a *body* is still shown.
 *
 * Wider than the floor's overlap, and for a different reason: a jelly
 * crossing a line must be in both rooms for a moment rather than in
 * neither, or a player's own jelly blinks out at the very moment it leaves
 * and the camera has nothing left to follow.
 *
 * Eight, not the three this started at. Three was reasoned from a walking
 * jelly - "it cannot cross that in the quarter second between one view
 * report and the next" - and a **thrown** one can: a fling has no speed cap
 * the way a shove does. The cost is the bodies within eight of a boundary
 * going to both rooms, which is a few jellies' worth of width.
 */
export const ROOM_BODY_OVERLAP = 8;

/**
 * The smallest coordinate limit, so the default room keeps the 1000 it has
 * always used and a small world does not become stricter than that.
 */
export const MIN_COORDINATE_LIMIT = 1000;

/** The largest world this build accepts, as a guard on what a server claims. */
export const MAX_WORLD_HALF_EXTENT = 2000;

export interface WorldBoundsOptions {
  walls?: boolean;
  ceiling?: number;
  coordinateLimit?: number;
  interestRadius?: number;
  bodyRadius?: number;
  nearRadius?: number;
  cellCapacity?: number;
  roomCapacity?: number;
}

/**
 * How far a client is sent by default, in jelly widths. The arena's far corner
 * is about 20 from the opposite one, so the default room is entirely inside a
 * single interest area.
 */
export const DEFAULT_INTEREST_RADIUS = 24;

/**
 * How many jellies one cell holds by default.
 *
 * Measured rather than inherited from the lab's eight slots: shoulder to
 * shoulder in one cell, 16 jellies run a p95 of 11.3ms against a 16.67ms
 * budget, 20 run 14.8ms and 24 run 19.3ms - and repeat runs vary by several
 * milliseconds, so the ceiling sits between 20 and 24 depending on the run.
 * 16 keeps a third of the budget in hand. A world that spreads its watchers
 * out can raise it, because the parts nobody is in are not stepped.
 * See docs/MULTIPLAYER_DESIGN.md stage 5 and
 * docs/physics/crowd-stage5-2026-12-03.json.
 */
export const DEFAULT_CELL_CAPACITY = 16;

/**
 * How many jellies a world holds by default.
 *
 * The room used to stop at eight, which was what the lab's slots offered
 * rather than anything about the world. The ceiling measures at 24 in one
 * place, but a full room of 20 all awake runs a p95 of 14-15ms against a
 * 16.67ms budget, and repeat runs vary by several milliseconds. A full room
 * of 16 runs 11.6ms, which keeps a third of the budget in hand while still
 * holding twice what it used to.
 * See docs/MULTIPLAYER_DESIGN.md stage 5.
 */
export const DEFAULT_ROOM_CAPACITY = 16;

/** A guard on what a server may claim, not a budget. */
export const MAX_ROOM_CAPACITY = 1024;

/**
 * The most bodies one message may carry, whatever the world holds.
 *
 * A jelly is a transmissive material and costs the renderer an extra pass
 * each, so this is a limit on what a client is asked to draw rather than on
 * what the world may contain. A cell with more than this in sight sends the
 * nearest.
 */
export const MAX_VISIBLE_BODIES = 64;

/**
 * The most morsels one message may carry.
 *
 * Not the same budget as a jelly: a morsel is one opaque instance of a shared
 * mesh, so a hundred cost the renderer about as much as one. The number is
 * set by what a room can actually hold at once - its own scattered food plus
 * a hand-laid keyboard of `PIANO_KEYS` for the note test - with room to
 * spare. A payload over this used to be thrown away whole by the snapshot
 * check, which stopped the page dead rather than drawing fewer morsels.
 */
export const MAX_VISIBLE_PIECES = 192;

export function coordinateLimitFor(halfExtent: number): number {
  return Math.max(MIN_COORDINATE_LIMIT, halfExtent * 2);
}

export function createWorldBounds(
  halfExtent: number = DEFAULT_WORLD_HALF_EXTENT,
  options: WorldBoundsOptions = {},
): WorldBounds {
  if (!Number.isFinite(halfExtent) || halfExtent <= 0 || halfExtent > MAX_WORLD_HALF_EXTENT) {
    throw new Error(
      `World half extent must be a finite number from 0 to ${MAX_WORLD_HALF_EXTENT}`,
    );
  }

  // The ceiling is the arena's own height by default, which is what the room
  // has always allowed a drag to reach.
  const ceiling = options.ceiling ?? halfExtent;
  const coordinateLimit = options.coordinateLimit ?? coordinateLimitFor(halfExtent);

  if (!Number.isFinite(ceiling) || ceiling <= 0) {
    throw new Error("World ceiling must be a finite positive number");
  }

  if (!Number.isFinite(coordinateLimit) || coordinateLimit < halfExtent) {
    throw new Error("Coordinate limit must be a finite number no smaller than the world");
  }

  const interestRadius = options.interestRadius ?? DEFAULT_INTEREST_RADIUS;

  // Zero is a room that sends the room you are standing in and nothing else,
  // which is what a world divided into rooms wants. Below zero is not a
  // smaller sight, it is a client that can see nothing at all.
  if (!Number.isFinite(interestRadius) || interestRadius < 0) {
    throw new Error("Interest radius must be a finite number of at least zero");
  }

  const bodyRadius = options.bodyRadius ?? interestRadius;

  if (!Number.isFinite(bodyRadius) || bodyRadius < interestRadius) {
    throw new Error("Body radius must be a finite number no smaller than the interest radius");
  }

  const nearRadius = options.nearRadius ?? interestRadius;

  if (!Number.isFinite(nearRadius) || nearRadius < 0 || nearRadius > interestRadius) {
    throw new Error("Near radius must be a finite number from zero to the interest radius");
  }

  const cellCapacity = options.cellCapacity ?? DEFAULT_CELL_CAPACITY;

  if (!Number.isInteger(cellCapacity) || cellCapacity < 1) {
    throw new Error("Cell capacity must be a whole number of at least one");
  }

  const roomCapacity = options.roomCapacity ?? DEFAULT_ROOM_CAPACITY;

  if (
    !Number.isInteger(roomCapacity) || roomCapacity < 1 || roomCapacity > MAX_ROOM_CAPACITY
  ) {
    throw new Error(`Room capacity must be a whole number from 1 to ${MAX_ROOM_CAPACITY}`);
  }

  return {
    halfExtent,
    walls: options.walls ?? true,
    ceiling,
    coordinateLimit,
    interestRadius,
    bodyRadius,
    nearRadius,
    cellCapacity,
    roomCapacity,
  };
}

/** The room every existing client and test assumes. */
export const DEFAULT_WORLD_BOUNDS: WorldBounds = createWorldBounds();

/**
 * The room everyone shares, which is wider than the lab's arena.
 *
 * The lab is one person's table and stays the size it was; a room is a place
 * sixteen jellies have to stand apart in.
 */
export const DEFAULT_SHARED_ROOM_BOUNDS: WorldBounds = createWorldBounds(
  SHARED_ROOM_HALF_EXTENT,
  // A room sends the room you are standing in and a hand's width past its
  // boundary. The world is made of rooms, so what you can see is one of them
  // - but a jelly that steps over a boundary must not blink out of existence
  // on the way: with nothing past the line, a player's own jelly is lost at
  // the very moment it crosses, and the camera has nothing left to follow.
  // The overlap is a jelly or two wide, so it costs only the bodies that are
  // actually standing on a boundary.
  // Bodies reach further than the floor does: a thrown jelly crosses three
  // before the next view report and would vanish.
  { interestRadius: ROOM_OVERLAP, nearRadius: ROOM_OVERLAP, bodyRadius: ROOM_BODY_OVERLAP },
);

/**
 * The nearest point inside the world to the one a client asked for.
 *
 * Null only when the point is not a point at all. A coordinate outside the
 * world is not nonsense, it is a reach: a player dragging a jelly downwards
 * asks for somewhere under the floor long before they mean to stop, because
 * the plane the pointer draws on is tilted with the camera and a low camera
 * makes it nearly upright. Throwing the whole message away there also threw
 * away the sideways part of it, so the jelly stopped dead half a jelly's
 * width down while the pointer went on without it.
 *
 * Still not trusting what arrived: the answer is built from this world's own
 * limits, so nothing a client sends can reach past them.
 */
export function clampIntoWorld(
  bounds: WorldBounds,
  point: { x: number; y: number; z: number },
  groundAt?: (x: number, z: number) => number,
): { x: number; y: number; z: number } | null {
  if (![point.x, point.y, point.z].every(Number.isFinite)) return null;

  const within = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value));
  const x = within(point.x, bounds.halfExtent);
  const z = within(point.z, bounds.halfExtent);
  // Where the floor is depends on where you are once the floor is ground.
  // Worked out at the held point rather than the asked-for one: a pointer
  // reaching past the wall must not be given the height of somewhere outside
  // the world, which is nowhere and reads as zero.
  const ground = groundAt?.(x, z) ?? 0;

  return {
    x,
    // The floor is the floor; there is no under it to drag to. On the Moon
    // the floor is at the height of the ground underfoot, so a jelly in a
    // crater can be dragged along its bottom instead of stopping at the
    // height of the plain above.
    y: Math.min(bounds.ceiling, Math.max(Number.isFinite(ground) ? ground : 0, point.y)),
    z,
  };
}

/**
 * How far under the ground a point may still count as being in the world.
 *
 * A click is a ray cast against what the player can see, and what they can
 * see is a surface drawn from the same height grid the floor is made of, so
 * the two agree to within rounding. The slack is for the rounding and for
 * the body itself: the nearest part of a jelly resting in a crater is a
 * little below the ground its middle stands on. One jelly width.
 */
const UNDERFOOT_SLACK = 1;

/**
 * Whether a point a client sent may be acted on. The point arrives from a
 * browser, so it is not trusted: without this a client could ask for a jelly
 * to be dragged to infinity and take the room down with it.
 *
 * `groundAt` is how high the floor is where the point is. Without it the
 * floor is flat at zero, which is the lab and every test; with it, a click
 * on the bottom of a mare is inside the world rather than under it.
 */
export function isInsideWorld(
  bounds: WorldBounds,
  point: { x: number; y: number; z: number },
  groundAt?: (x: number, z: number) => number,
): boolean {
  if (![point.x, point.y, point.z].every(Number.isFinite)) return false;

  const ground = groundAt?.(point.x, point.z) ?? 0;
  const floor = Number.isFinite(ground) ? ground : 0;
  // Only where the floor is ground. On a flat floor zero is exactly the
  // floor and there is no rounding to forgive, so a point below it stays
  // what it has always been: not a place in this world.
  const slack = groundAt ? UNDERFOOT_SLACK : 0;

  return Math.abs(point.x) <= bounds.halfExtent && Math.abs(point.z) <= bounds.halfExtent
 && point.y >= floor - slack && point.y <= bounds.ceiling;
}
