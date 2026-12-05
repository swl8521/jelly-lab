import { Vector3 } from "../physics/math/Vector3";
import { MOON_SPHERE_RADIUS, latLonOf, towards } from "../world/moon";

/**
 * The geometry a shared room needs once its floor is a ball.
 *
 * The flat room's answers to "which way is up", "where is the floor", "how
 * far off the ground is this" and "which way is forward" are all constants:
 * up is +y, the floor is `ground(x, z)`, forward is whatever the client
 * sent. None of them survives a sphere, and none of them is physics - the
 * solver already handles a round world (`PhysicsWorld.roundWorld`). These
 * are the room's own: spawning, jumping, shoving and taking hold.
 *
 * Height is kept apart from place throughout. Where a jelly is on the ball
 * is the direction from the centre; how high it is is its distance from the
 * centre. A jelly in mid-jump is in the room it is over.
 */
export class RoundRoom {
  /** The nominal radius, before the ground's own ups and downs. */
  readonly radius: number;
  /** The Moon's centre, which is where gravity points. */
  readonly centre = new Vector3(0, 0, 0);
  /** How high above the ground a drag may reach, in units. */
  readonly ceiling: number;

  /**
   * `groundAt` gives the distance from the centre to the surface in a
   * direction - the one place the shape of the Moon becomes the floor, the
   * same role `ground(x, z)` plays in the flat room. Without it the ball is
   * smooth, which is a worse Moon and a working room.
   */
  constructor(options: {
    groundAt?: (x: number, y: number, z: number) => number;
    radius?: number;
    ceiling?: number;
  } = {}) {
    this.radius = options.radius ?? MOON_SPHERE_RADIUS;
    this.ceiling = options.ceiling ?? 16;
    this.surface = options.groundAt ?? (() => this.radius);
  }

  private readonly surface: (x: number, y: number, z: number) => number;

  /** How far the ground is from the centre in this direction. */
  groundAt(x: number, y: number, z: number): number {
    const found = this.surface(x, y, z);

    return Number.isFinite(found) ? found : this.radius;
  }

  /**
   * Which way is up here: out from the centre.
   *
   * At the centre itself there is no such direction, and the honest answer
   * is the one the flat room gave - +y - rather than a zero vector that
   * would silently turn a jump into nothing.
   */
  up(x: number, y: number, z: number): Vector3 {
    const length = Math.hypot(x, y, z);
    if (!(length > 0) || !Number.isFinite(length)) return new Vector3(0, 1, 0);

    return new Vector3(x / length, y / length, z / length);
  }

  /** How far above the ground a point is. Negative inside the Moon. */
  heightOver(x: number, y: number, z: number): number {
    return Math.hypot(x, y, z) - this.groundAt(x, y, z);
  }

  /** The point on the ground at this latitude and longitude. */
  surfaceAt(lat: number, lon: number): Vector3 {
    const out = towards(lat, lon);
    const ground = this.groundAt(
      out.x * this.radius, out.y * this.radius, out.z * this.radius,
    );

    return new Vector3(out.x * ground, out.y * ground, out.z * ground);
  }

  /** The same point, lifted this far clear of the ground. */
  standingAt(lat: number, lon: number, clearance: number): Vector3 {
    const out = towards(lat, lon);
    const ground = this.groundAt(
      out.x * this.radius, out.y * this.radius, out.z * this.radius,
    );
    const far = ground + clearance;

    return new Vector3(out.x * far, out.y * far, out.z * far);
  }

  /**
   * East and south here, as the map is wound.
   *
   * A right-handed east-north-up frame, the one every map measures bearings
   * in: east crossed with north is up. South is returned rather than north
   * because that is the way the map's rows run - down the rows is south - so
   * a direction the client sends means the same thing on screen as it does
   * here. East is flat, leaning neither up nor down the slope.
   *
   * At a pole east is not defined by the geometry, so one is chosen rather
   * than returned as zero: a jelly at the pole can still be shoved.
   */
  basis(x: number, y: number, z: number): { east: Vector3; south: Vector3 } {
    const up = this.up(x, y, z);
    const flat = Math.hypot(up.x, up.z);

    if (flat < 1e-9) {
      // Over a pole. East along +x, and south then follows from the winding.
      const east = new Vector3(1, 0, 0);
      return { east, south: cross(east, up) };
    }

    const east = new Vector3(up.z / flat, 0, -up.x / flat);

    return { east, south: cross(east, up) };
  }

  /**
   * A place `east` and `south` units away along the ground.
   *
   * Walked in the tangent plane and then dropped back onto the ball, which
   * is a step that grows slightly long the further it goes: a 60-unit step
   * on a 174-unit ball lands about 2% further than asked. It is used for
   * spawning, where "about right, and spread out" is the whole requirement,
   * and never for measuring - `groundDistance` measures.
   */
  stepFrom(from: Vector3, east: number, south: number): Vector3 {
    const basis = this.basis(from.x, from.y, from.z);
    const to = new Vector3(
      from.x + basis.east.x * east + basis.south.x * south,
      from.y + basis.east.y * east + basis.south.y * south,
      from.z + basis.east.z * east + basis.south.z * south,
    );
    const where = latLonOf(to.x, to.y, to.z);

    return this.surfaceAt(where.lat, where.lon);
  }

  /** Where on the ball a point is, in degrees. */
  placeOf(x: number, y: number, z: number): { lat: number; lon: number } {
    return latLonOf(x, y, z);
  }

  /**
   * Whether a point is somewhere in this world.
   *
   * A ball has no walls to be inside of, so the only question is height:
   * from the ground - with a little forgiveness underfoot, as the ground
   * floor has, since a jelly resting on a slope sits a touch inside it - up
   * to as far as a drag may reach.
   */
  contains(point: { x: number; y: number; z: number }): boolean {
    if (![point.x, point.y, point.z].every(Number.isFinite)) return false;

    const over = this.heightOver(point.x, point.y, point.z);

    return over >= -UNDERFOOT_SLACK && over <= this.ceiling;
  }

  /**
   * The nearest point of this world to the one asked for.
   *
   * A pointer dragged below the floor still means to move the jelly along
   * the ground, so it is held to the world rather than thrown away: only
   * the height is changed, and the direction - which is the whole of where
   * the player is pointing on a ball - is left alone.
   */
  clamp(point: { x: number; y: number; z: number }): Vector3 | null {
    if (![point.x, point.y, point.z].every(Number.isFinite)) return null;

    const up = this.up(point.x, point.y, point.z);
    const ground = this.groundAt(point.x, point.y, point.z);
    const far = Math.min(
      ground + this.ceiling,
      Math.max(ground, Math.hypot(point.x, point.y, point.z)),
    );

    return new Vector3(up.x * far, up.y * far, up.z * far);
  }
}

/**
 * How far into the ground a point may be and still count as in the world.
 *
 * The same forgiveness the ground floor has: a jelly resting on a slope
 * presses a little way into it, and a grab on its lowest particle must not
 * be refused for that.
 */
const UNDERFOOT_SLACK = 0.5;

function cross(a: Vector3, b: Vector3): Vector3 {
  return new Vector3(
    a.y * b.z - a.z * b.y,
    a.z * b.x - a.x * b.z,
    a.x * b.y - a.y * b.x,
  );
}
