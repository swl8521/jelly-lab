import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { MOON_SPHERE_RADIUS, latLonOf } from "../world/moon";
import { groundDistance } from "./sphereCells";
import { RoundRoom } from "./roundRoom";
import { homePlace, spherePartition } from "./partition";

/** A Moon with hills, so "follows the ground" is a claim with something behind it. */
const hilly = (x: number, y: number, z: number) =>
  MOON_SPHERE_RADIUS + 1.5 * Math.sin(Math.atan2(x, z) * 3) * Math.cos(Math.asin(
    y / Math.max(1e-9, Math.hypot(x, y, z)),
  ) * 4);

const roundWorld = (ground?: typeof hilly) => new SharedWorld({
  ground,
  random: () => 0.5,
});

/** Settles the world for this many seconds of its own time. */
const settle = (world: SharedWorld, seconds: number) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) world.advance(1 / 60);
};

const centreOf = (world: SharedWorld) => {
  const body = world.snapshot().bodies[0];
  const at = { x: 0, y: 0, z: 0 };

  for (let i = 0; i < body.positions.length; i += 3) {
    at.x += body.positions[i];
    at.y += body.positions[i + 1];
    at.z += body.positions[i + 2];
  }

  const count = body.positions.length / 3;
  return { x: at.x / count, y: at.y / count, z: at.z / count };
};

describe("a shared room standing on a ball", () => {
  it("puts a newcomer on the surface, not at the Moon's centre", () => {
    const world = roundWorld();

    expect(world.addJelly("one")).not.toBeNull();

    const at = centreOf(world);
    const far = Math.hypot(at.x, at.y, at.z);

    expect(far).toBeGreaterThan(MOON_SPHERE_RADIUS);
    // Dropped from a little above the ground rather than placed on it: a
    // jelly whose particles start inside the floor is thrown out of it.
    expect(far).toBeLessThan(MOON_SPHERE_RADIUS + 4);
  });

  it("lets it fall to the ground and stay there", () => {
    // The two ways a round world goes wrong: a jelly that falls through the
    // floor and keeps going, and one that is thrown off it. Both show up as
    // a distance from the centre that is nothing like the radius.
    const world = roundWorld();
    world.addJelly("one");
    settle(world, 6);

    const ball = new RoundRoom();
    const at = centreOf(world);
    const over = ball.heightOver(at.x, at.y, at.z);

    expect(over).toBeGreaterThan(0.1);
    expect(over).toBeLessThan(1);
  });

  it("stands on hills at the height the hills are", () => {
    const world = roundWorld(hilly);
    world.addJelly("one");
    settle(world, 6);

    const ball = new RoundRoom({ groundAt: hilly });
    const at = centreOf(world);

    expect(ball.heightOver(at.x, at.y, at.z)).toBeGreaterThan(0.1);
    expect(ball.heightOver(at.x, at.y, at.z)).toBeLessThan(1);
    // And is somewhere the smooth ball is not: this is a hill, not sea level.
    expect(Math.abs(Math.hypot(at.x, at.y, at.z) - MOON_SPHERE_RADIUS))
      .toBeGreaterThan(0.2);
  });

  it("names its rooms as bands of latitude, not squares of a plane", () => {
    const world = roundWorld();
    world.addJelly("one");

    const key = world.cellKeyOf("one");
    const [band, column] = key.split(":").map(Number);

    expect(Number.isInteger(band) && band >= 0).toBe(true);
    expect(Number.isInteger(column) && column >= 0).toBe(true);
    // The payload for that room reaches the jelly standing in it.
    expect(world.snapshot(1, key).bodies).toHaveLength(1);
  });

  it("has no walls and does not grow a room when somebody walks", () => {
    // The flat world grows because a jelly reaches its edge. The whole Moon
    // is here from the first tick, so there is no edge and nothing to make.
    const world = roundWorld();
    world.addJelly("one");
    const rooms = world.roomCount;

    for (let i = 0; i < 600; i++) {
      world.push("one", 1, 0);
      world.advance(1 / 60);
    }

    expect(world.roomCount).toBe(rooms);
    expect(Math.hypot(...Object.values(centreOf(world)))).toBeLessThan(MOON_SPHERE_RADIUS + 4);
  });

  it("shoves a jelly east when the client sends east", () => {
    const world = roundWorld();
    world.addJelly("one");
    settle(world, 3);

    const ball = new RoundRoom();
    const before = centreOf(world);
    const from = ball.placeOf(before.x, before.y, before.z);

    for (let i = 0; i < 180; i++) {
      world.push("one", 1, 0);
      world.advance(1 / 60);
    }

    const after = centreOf(world);
    const to = ball.placeOf(after.x, after.y, after.z);

    // Eastward, and a good way: the key is a shove along the ground, not a
    // nudge that friction swallows.
    expect(to.lon).toBeGreaterThan(from.lon);
    expect(groundDistance(from.lat, from.lon, to.lat, to.lon)).toBeGreaterThan(2);
    // And still on the ground rather than launched off it.
    expect(ball.heightOver(after.x, after.y, after.z)).toBeLessThan(2);
  });

  it("jumps away from the Moon's centre, and only from the ground", () => {
    const world = roundWorld();
    world.addJelly("one");
    settle(world, 6);

    const ball = new RoundRoom();
    const before = centreOf(world);

    expect(world.jump("one")).toBe(true);
    // Straight up is out from the centre: the jelly gets further away.
    settle(world, 0.25);
    const mid = centreOf(world);
    expect(Math.hypot(mid.x, mid.y, mid.z)).toBeGreaterThan(
      Math.hypot(before.x, before.y, before.z) + 0.2,
    );
    // Not twice: a held key would otherwise climb the sky.
    expect(world.jump("one")).toBe(false);

    settle(world, 6);
    const after = centreOf(world);
    expect(ball.heightOver(after.x, after.y, after.z)).toBeLessThan(1);
  });

  it("refuses a view from the Moon's own centre", () => {
    const world = roundWorld();

    // The origin is not a place to look from on a ball: it has no direction
    // at all, and the flat room's own middle is exactly that point.
    expect(world.setView("one", { x: 0, y: 0, z: 0 })).toBe(false);
    expect(world.setView("one", { x: 0, y: MOON_SPHERE_RADIUS + 4, z: 0 })).toBe(true);
    // Straight up the y axis is over the north pole, so the room is in the
    // top band. Which of the cap's three columns depends on where its
    // longitude falls, and a camera over the pole has no meaningful one.
    expect(world.cellKeyOf("one").split(":")[0]).toBe("0");
  });

  it("scatters food on the ball, in the room it belongs to", () => {
    const world = roundWorld(hilly);
    world.addJelly("one");
    const key = world.cellKeyOf("one");
    world.setWatchedCells([key]);
    world.advance(1 / 60);

    const ball = new RoundRoom({ groundAt: hilly });
    const pieces = world.snapshot(1, key).pieces;

    expect(pieces.length).toBeGreaterThan(0);
    for (const piece of pieces) {
      const over = ball.heightOver(piece.x, piece.y, piece.z);

      // Resting on the ground: lifted by its own radius and no more.
      expect(over, `${piece.id}`).toBeGreaterThan(0);
      expect(over, `${piece.id}`).toBeLessThan(0.5);
    }
  });

  it("keeps two rooms on opposite sides of the Moon out of each other's sight", () => {
    const world = roundWorld();
    world.setView("near", { x: 0, y: 0, z: MOON_SPHERE_RADIUS + 2 });
    world.addJelly("near");
    world.setView("far", { x: 0, y: 0, z: -(MOON_SPHERE_RADIUS + 2) });
    world.addJelly("far");

    const here = world.cellKeyOf("near");
    const there = world.cellKeyOf("far");

    expect(here).not.toBe(there);
    expect(world.snapshot(1, here).bodies).toHaveLength(1);
    expect(world.snapshot(2, there).bodies).toHaveLength(1);
    // Both are in the world, even though neither payload holds both.
    expect(world.snapshot().bodies).toHaveLength(2);
  });

  it("takes hold of a jelly on the surface and refuses a click inside the Moon", () => {
    const world = roundWorld();
    world.addJelly("one");
    settle(world, 6);

    const at = centreOf(world);

    expect(world.beginGrab("one", at)).toBe(true);
    expect(world.beginGrab("one", { x: 0, y: 5, z: 0 })).toBe(false);
  });
});

describe("where a newcomer who has not looked anywhere lands", () => {
  it("lands at the home the page aims its camera at", () => {
    // Both read `homePlace`. They did not always: the page pointed at the
    // crossing of the equator and the prime meridian while the room put the
    // jelly in the middle of the room that holds it, twelve units away -
    // which at the distance the camera stands is a jelly off the side of the
    // screen, and a player looking at an empty Moon.
    const world = new SharedWorld();
    expect(world.addJelly("one")).not.toBeNull();

    const at = world.whereIsJelly("one")!;
    const home = homePlace();

    expect(groundDistance(
      ...Object.values(latLonOf(at.x, at.y, at.z)) as [number, number],
      ...Object.values(latLonOf(home.x, home.y ?? 0, home.z)) as [number, number],
    )).toBeLessThan(4);
    // And it is standing on the ground there, not hanging over it.
    expect(Math.hypot(at.x, at.y, at.z) - MOON_SPHERE_RADIUS).toBeGreaterThan(0);
    expect(Math.hypot(at.x, at.y, at.z) - MOON_SPHERE_RADIUS).toBeLessThan(4);
  });

  it("is the middle of a room, not the corner where four meet", () => {
    const rooms = spherePartition();
    const home = homePlace();
    const crossing = { x: 0, y: 0, z: MOON_SPHERE_RADIUS };

    expect(rooms.keyOf(home)).toBe(rooms.keyOf(crossing));
    expect(rooms.distanceTo(rooms.keyOf(home), home)).toBe(0);
    // Far enough from the crossing to matter, which is the whole point.
    expect(Math.hypot(
      home.x - crossing.x, (home.y ?? 0) - crossing.y, home.z - crossing.z,
    )).toBeGreaterThan(8);
  });
});
