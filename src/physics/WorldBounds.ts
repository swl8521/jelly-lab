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

/** The arena this project started with, and still the default room. */
export const DEFAULT_WORLD_HALF_EXTENT = 7;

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
  nearRadius?: number;
  cellCapacity?: number;
}

/**
 * How far a client is sent by default, in jelly widths. The arena's far corner
 * is about 20 from the opposite one, so the default room is entirely inside a
 * single interest area.
 */
export const DEFAULT_INTEREST_RADIUS = 24;

/**
 * How many jellies one cell holds by default: the whole room's cap, so the
 * single-cell arena is not made stricter than it was.
 *
 * Written out rather than read from `MAX_DEMO_JELLY_COUNT`, which lives in a
 * module that reads this one - a cycle would leave it undefined here at load.
 * worldBounds.test.ts keeps the two in step.
 */
export const DEFAULT_CELL_CAPACITY = 8;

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

  if (!Number.isFinite(interestRadius) || interestRadius <= 0) {
    throw new Error("Interest radius must be a finite positive number");
  }

  const nearRadius = options.nearRadius ?? interestRadius;

  if (!Number.isFinite(nearRadius) || nearRadius <= 0 || nearRadius > interestRadius) {
    throw new Error("Near radius must be a finite positive number no larger than the interest radius");
  }

  const cellCapacity = options.cellCapacity ?? DEFAULT_CELL_CAPACITY;

  if (!Number.isInteger(cellCapacity) || cellCapacity < 1) {
    throw new Error("Cell capacity must be a whole number of at least one");
  }

  return {
    halfExtent,
    walls: options.walls ?? true,
    ceiling,
    coordinateLimit,
    interestRadius,
    nearRadius,
    cellCapacity,
  };
}

/** The room every existing client and test assumes. */
export const DEFAULT_WORLD_BOUNDS: WorldBounds = createWorldBounds();

/**
 * Whether a point a client sent may be acted on. The point arrives from a
 * browser, so it is not trusted: without this a client could ask for a jelly
 * to be dragged to infinity and take the room down with it.
 */
export function isInsideWorld(
  bounds: WorldBounds,
  point: { x: number; y: number; z: number },
): boolean {
  return [point.x, point.y, point.z].every(Number.isFinite)
 && Math.abs(point.x) <= bounds.halfExtent && Math.abs(point.z) <= bounds.halfExtent
 && point.y >= 0 && point.y <= bounds.ceiling;
}
