import { describe, expect, it } from "vitest";
import { hasLeftRoom, spherePartition } from "./partition";
import { bandCount, columnCount, sphereCellCount, groundDistance } from "./sphereCells";
import { MOON_SPHERE_RADIUS, latLonOf } from "../world/moon";

describe("the ball, through the partition", () => {
  const ball = spherePartition();
  /** A point on the surface at this latitude and longitude. */
  const at = (lat: number, lon: number, height = 0) => {
    const radius = MOON_SPHERE_RADIUS + height;
    const phi = (lat * Math.PI) / 180;
    const lambda = (lon * Math.PI) / 180;

    return {
      x: radius * Math.cos(phi) * Math.sin(lambda),
      y: radius * Math.sin(phi),
      z: radius * Math.cos(phi) * Math.cos(lambda),
    };
  };

  it("puts a place in a room that place is inside", () => {
    for (const lat of [-89, -45, -0.5, 0, 12, 60, 89]) {
      for (const lon of [-179, -90, -0.5, 0, 37, 179]) {
        const key = ball.keyOf(at(lat, lon));

        expect(ball.distanceTo(key, at(lat, lon)), `${lat},${lon} -> ${key}`).toBe(0);
      }
    }
  });

  it("does not care how high something is either", () => {
    // A jelly in mid-jump, and a camera well above the ground, are both in
    // the room they are over. Only the direction from the centre counts.
    const key = ball.keyOf(at(31, -14));

    expect(ball.keyOf(at(31, -14, 40))).toBe(key);
    expect(ball.distanceTo(key, at(31, -14, 40))).toBe(0);
  });

  it("names every room of the whole Moon, and each keys back to itself", () => {
    let rooms = 0;

    for (let band = 0; band < bandCount(); band++) {
      for (let column = 0; column < columnCount(band); column++) {
        const key = `${band}:${column}`;
        const centre = ball.centreOf(key);

        expect(ball.keyOf(centre), key).toBe(key);
        rooms++;
      }
    }

    expect(rooms).toBe(sphereCellCount());
  });

  it("puts a room's middle on the ground, not at the centre of the Moon", () => {
    const centre = ball.centreOf("17:34");

    expect(Math.hypot(centre.x, centre.y ?? 0, centre.z)).toBeCloseTo(MOON_SPHERE_RADIUS, 6);
  });

  it("sees across the seam, where 180 meets -180", () => {
    // The flat map's two edges are the same meridian drawn twice, and a
    // player walking east off one of them used to find nothing. On the ball
    // a band's columns tile the whole way round, so the last is simply next
    // to the first - and neighbours have to say so.
    const east = ball.keyOf(at(0, 179.9));
    const west = ball.keyOf(at(0, -179.9));

    expect(east).not.toBe(west);
    expect(ball.within(east, 24)).toContain(west);
    expect(ball.within(west, 24)).toContain(east);
  });

  it("sees its own room and nothing beyond the reach asked for", () => {
    const key = ball.keyOf(at(-22, 61));
    const seen = ball.within(key, 24);

    expect(seen).toContain(key);
    for (const other of seen) {
      expect(ball.distanceTo(other, ball.centreOf(key)), other).toBeLessThanOrEqual(24);
    }
  });

  it("holds rooms near the pole that a jelly cannot cross in one step", () => {
    // What drove the band design: keying by the flat map's longitude made a
    // room 0.14 units wide at 89.5 degrees, a seventh of a jelly. Measured
    // here as the room a pole-side place is in, walked across.
    const key = ball.keyOf(at(89.5, 20));
    const cell = ball.centreOf(key);
    const where = latLonOf(cell.x, cell.y ?? 0, cell.z);
    const west = ball.keyOf(at(where.lat, where.lon - 30));

    expect(groundDistance(where.lat, where.lon, where.lat, where.lon - 30))
      .toBeGreaterThan(1);
    // Thirty degrees of longitude from the middle of a polar room is still
    // the same room: the cap is a ring of three, not a sliver.
    expect(west === key || ball.within(key, 24).includes(west)).toBe(true);
  });
});

describe("telling the room a viewer has moved", () => {
  const home = { x: 0, y: 0, z: MOON_SPHERE_RADIUS };

  it("says so on the first look, before anything has been reported", () => {
    expect(hasLeftRoom(null, home)).toBe(true);
  });

  it("stays quiet while the camera drifts inside one room", () => {
    // A step of a unit on a sixteen-unit room, and the same place a little
    // higher off the ground: neither changes which room is being watched,
    // and a message four times a second to say so is a message for nothing.
    expect(hasLeftRoom(home, { x: 1, y: 0, z: MOON_SPHERE_RADIUS })).toBe(false);
    expect(hasLeftRoom(home, { x: 0, y: 0, z: MOON_SPHERE_RADIUS + 5 })).toBe(false);
  });

  it("speaks up when the camera crosses into another room", () => {
    const rooms = spherePartition();
    const away = { x: 0, y: 0, z: -MOON_SPHERE_RADIUS };

    expect(rooms.keyOf(away)).not.toBe(rooms.keyOf(home));
    expect(hasLeftRoom(home, away)).toBe(true);
  });

  it("says nothing about a camera that has gone nowhere real", () => {
    // Worth refusing here rather than sending the room a point it will only
    // refuse itself.
    expect(hasLeftRoom(home, { x: Number.NaN, y: 0, z: 0 })).toBe(false);
    expect(hasLeftRoom(null, { x: Number.POSITIVE_INFINITY, y: 0, z: 0 })).toBe(false);
  });
});
