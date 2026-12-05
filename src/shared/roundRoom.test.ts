import { describe, expect, it } from "vitest";
import { RoundRoom } from "./roundRoom";
import { MOON_SPHERE_RADIUS } from "../world/moon";
import { groundDistance } from "./sphereCells";

/** A ball whose ground rises with longitude, so "follows the ground" has something to follow. */
const bumpy = () => new RoundRoom({
  groundAt: (x, _y, z) => MOON_SPHERE_RADIUS + 2 * Math.sin(Math.atan2(x, z)),
});

describe("which way is up on a ball", () => {
  const ball = new RoundRoom();

  it("points out from the centre, and is one unit long", () => {
    for (const place of [[0, 1, 0], [1, 0, 0], [3, -4, 12], [-1, -1, -1]]) {
      const up = ball.up(place[0], place[1], place[2]);
      const length = Math.hypot(up.x, up.y, up.z);

      expect(length).toBeCloseTo(1, 12);
      // Parallel to the place itself, which is what "out from the centre" is.
      expect(up.x * place[1] - up.y * place[0]).toBeCloseTo(0, 12);
    }
  });

  it("falls back to the flat room's up at the centre, rather than nothing", () => {
    // A zero vector here would turn a jump into no jump at all, silently.
    expect(ball.up(0, 0, 0)).toEqual({ x: 0, y: 1, z: 0 });
    expect(ball.up(Number.NaN, 0, 0)).toEqual({ x: 0, y: 1, z: 0 });
  });

  it("makes a right-handed east-north-up frame", () => {
    // East, north and up in that order, which is the frame every map
    // measures bearings in: east crossed with north is up. Said with south
    // instead it reads backwards - east crossed with south points *into* the
    // ground - so it is written the way round that is true.
    for (const place of [[0, 0, 1], [1, 1, 1], [0, 1, 0], [0, -1, 0], [-5, 2, -3]]) {
      const [x, y, z] = place;
      const { east, south } = ball.basis(x, y, z);
      const up = ball.up(x, y, z);
      const north = { x: -south.x, y: -south.y, z: -south.z };
      const out = {
        x: east.y * north.z - east.z * north.y,
        y: east.z * north.x - east.x * north.z,
        z: east.x * north.y - east.y * north.x,
      };

      expect(out.x * up.x + out.y * up.y + out.z * up.z, `${place}`).toBeGreaterThan(0.99);
      expect(Math.hypot(east.x, east.y, east.z), `${place}`).toBeCloseTo(1, 9);
      expect(Math.hypot(south.x, south.y, south.z), `${place}`).toBeCloseTo(1, 9);
      // Flat as a direction: east never leans up or down the slope.
      expect(east.y, `${place}`).toBe(0);
    }
  });

  it("points south at the south pole, from the equator", () => {
    const { south } = ball.basis(0, 0, MOON_SPHERE_RADIUS);

    expect(south.y).toBeCloseTo(-1, 9);
  });
});

describe("where the ground is", () => {
  it("is the nominal radius on a smooth ball", () => {
    const ball = new RoundRoom();

    expect(ball.groundAt(0, MOON_SPHERE_RADIUS, 0)).toBe(MOON_SPHERE_RADIUS);
    expect(ball.heightOver(0, MOON_SPHERE_RADIUS + 3, 0)).toBeCloseTo(3, 9);
  });

  it("is whatever the Moon's own shape says, where that is given", () => {
    const ball = bumpy();
    const east = ball.surfaceAt(0, 90);
    const west = ball.surfaceAt(0, -90);

    expect(Math.hypot(east.x, east.y, east.z)).toBeCloseTo(MOON_SPHERE_RADIUS + 2, 6);
    expect(Math.hypot(west.x, west.y, west.z)).toBeCloseTo(MOON_SPHERE_RADIUS - 2, 6);
    // On the ground is on the ground, however high the ground is.
    expect(ball.heightOver(east.x, east.y, east.z)).toBeCloseTo(0, 6);
    expect(ball.heightOver(west.x, west.y, west.z)).toBeCloseTo(0, 6);
  });

  it("shrugs at a ground that answers with nonsense", () => {
    const ball = new RoundRoom({ groundAt: () => Number.NaN });

    expect(ball.groundAt(0, 1, 0)).toBe(MOON_SPHERE_RADIUS);
  });

  it("stands a jelly clear of the ground, never inside it", () => {
    // A jelly started below the surface is thrown out of it at the
    // penetration depth over one step - about 42 units a second, measured in
    // docs/SPHERE_MOON.md. Spawning has to land above the ground.
    const ball = bumpy();

    for (const lon of [-180, -90, -17, 0, 45, 179]) {
      const place = ball.standingAt(12, lon, 0.6);

      expect(ball.heightOver(place.x, place.y, place.z), `${lon}`).toBeCloseTo(0.6, 6);
      expect(ball.heightOver(place.x, place.y, place.z), `${lon}`).toBeGreaterThan(0);
    }
  });
});

describe("walking along the ground", () => {
  const ball = new RoundRoom();

  it("goes about as far as asked, and eastward when asked for east", () => {
    const from = ball.surfaceAt(0, 0);
    const to = ball.stepFrom(from, 12, 0);
    const where = ball.placeOf(to.x, to.y, to.z);

    expect(where.lon).toBeGreaterThan(0);
    expect(where.lat).toBeCloseTo(0, 6);
    // Stepped in the tangent plane and dropped back on, so a step lands a
    // little long. Spreading newcomers out is all it is for.
    expect(groundDistance(0, 0, where.lat, where.lon)).toBeGreaterThan(11.5);
    expect(groundDistance(0, 0, where.lat, where.lon)).toBeLessThan(12.5);
  });

  it("goes south when asked for south", () => {
    const from = ball.surfaceAt(20, 40);
    const to = ball.stepFrom(from, 0, 12);

    expect(ball.placeOf(to.x, to.y, to.z).lat).toBeLessThan(20);
  });

  it("can be walked away from a pole without coming out as nothing", () => {
    const from = ball.surfaceAt(90, 0);
    const to = ball.stepFrom(from, 8, 0);

    expect(Number.isFinite(to.x) && Number.isFinite(to.y) && Number.isFinite(to.z)).toBe(true);
    expect(Math.hypot(to.x, to.y, to.z)).toBeCloseTo(MOON_SPHERE_RADIUS, 6);
    expect(ball.placeOf(to.x, to.y, to.z).lat).toBeLessThan(90);
  });

  it("stays on the ground it stepped onto", () => {
    const ball = bumpy();
    const to = ball.stepFrom(ball.surfaceAt(0, 0), 20, 5);

    expect(ball.heightOver(to.x, to.y, to.z)).toBeCloseTo(0, 6);
  });
});

describe("what counts as in this world", () => {
  const ball = new RoundRoom({ ceiling: 16 });

  it("has no walls, only a floor and a reach above it", () => {
    expect(ball.contains(ball.surfaceAt(0, 0))).toBe(true);
    expect(ball.contains(ball.surfaceAt(89, 170))).toBe(true);
    expect(ball.contains({ x: 0, y: MOON_SPHERE_RADIUS + 8, z: 0 })).toBe(true);
    expect(ball.contains({ x: 0, y: MOON_SPHERE_RADIUS + 40, z: 0 })).toBe(false);
    // Well inside the Moon is not a place in this world.
    expect(ball.contains({ x: 0, y: 10, z: 0 })).toBe(false);
    expect(ball.contains({ x: Number.NaN, y: 0, z: 0 })).toBe(false);
  });

  it("forgives a little way underfoot, as the ground floor does", () => {
    // A jelly resting on a slope presses into it, and a grab on its lowest
    // particle must not be refused for that.
    expect(ball.contains({ x: 0, y: MOON_SPHERE_RADIUS - 0.2, z: 0 })).toBe(true);
    expect(ball.contains({ x: 0, y: MOON_SPHERE_RADIUS - 4, z: 0 })).toBe(false);
  });

  it("holds a point to the world by its height, leaving where it points alone", () => {
    const below = ball.clamp({ x: 0, y: 5, z: 0 });
    const above = ball.clamp({ x: 0, y: MOON_SPHERE_RADIUS + 900, z: 0 });

    expect(below?.y).toBeCloseTo(MOON_SPHERE_RADIUS, 6);
    expect(above?.y).toBeCloseTo(MOON_SPHERE_RADIUS + 16, 6);
    // Dragging below the floor still means to move the jelly along the
    // ground, so the direction - the whole of where a player is pointing on
    // a ball - survives.
    const sideways = ball.clamp({ x: 3, y: 4, z: 0 });
    expect(sideways && sideways.x / sideways.y).toBeCloseTo(3 / 4, 9);
    expect(ball.clamp({ x: 0, y: Number.NaN, z: 0 })).toBe(null);
  });
});
