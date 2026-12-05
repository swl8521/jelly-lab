import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { ParticleLattice } from "../physics/ParticleLattice";
import { Vector3 } from "../physics/math/Vector3";
import { MOON_SPHERE_RADIUS } from "../world/moon";
import { JELLY_ROUNDNESS } from "../physics/createDemoSimulation";

/** How far apart every pair of a jelly's particles is when it is left alone. */
const REST_PAIRS = (() => {
  // The body the room actually builds: a jelly is rounder than the cube
  // the lattice starts from, and measuring it against a cube would read
  // the rounding itself as being out of shape.
  const particles = new ParticleLattice(
    4, 1, new Vector3(), 1, JELLY_ROUNDNESS,
  ).getParticles();
  const apart: number[] = [];

  for (let i = 0; i < particles.length; i++) {
    for (let j = i + 1; j < particles.length; j++) {
      apart.push(Math.hypot(
        particles[i].position.x - particles[j].position.x,
        particles[i].position.y - particles[j].position.y,
        particles[i].position.z - particles[j].position.z,
      ));
    }
  }

  return apart;
})();

/**
 * How far out of shape a jelly is: the worst any pair of its particles is
 * from where it belongs, as a fraction.
 *
 * Pairs rather than the box it fills, because a jelly lying at an angle
 * fills a bigger box without being any more squashed, and this question is
 * about squashing.
 */
function outOfShape(world: SharedWorld): number {
  const { positions } = world.snapshot().bodies[0];
  const count = positions.length / 3;
  let worst = 0;
  let pair = 0;

  for (let i = 0; i < count; i++) {
    for (let j = i + 1; j < count; j++) {
      const apart = Math.hypot(
        positions[i * 3] - positions[j * 3],
        positions[i * 3 + 1] - positions[j * 3 + 1],
        positions[i * 3 + 2] - positions[j * 3 + 2],
      );
      worst = Math.max(worst, Math.abs(apart / REST_PAIRS[pair] - 1));
      pair++;
    }
  }

  return worst;
}

function middle(world: SharedWorld): { x: number; y: number; z: number } {
  const { positions } = world.snapshot().bodies[0];
  const at = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < positions.length; i += 3) {
    at.x += positions[i];
    at.y += positions[i + 1];
    at.z += positions[i + 2];
  }
  const count = positions.length / 3;

  return { x: at.x / count, y: at.y / count, z: at.z / count };
}

function roomWithJelly(): SharedWorld {
  const world = new SharedWorld({ random: () => 0.5 });
  world.addJelly("mine");
  // Let it land first, so what the pull does to its shape is not confused
  // with it settling.
  for (let i = 0; i < 120; i++) world.advance(1 / 60);

  return world;
}

describe("a jelly dragged by the pointer", () => {
  it("does not jump when it is taken hold of", () => {
    const world = roomWithJelly();
    const before = middle(world);

    expect(world.beginGrab("mine", { ...before, y: before.y + 0.5 }, "drag")).toBe(true);
    world.advance(1 / 60);

    // The hold is a handful of particles, so its middle is inside the
    // surface the pointer is on. Pulling that middle to the pointer instead
    // of to where it already is would snatch the jelly upwards.
    expect(Math.abs(middle(world).y - before.y)).toBeLessThan(0.05);
  });

  it("keeps its shape while it is pulled about", () => {
    const world = roomWithJelly();
    const rest = outOfShape(world);
    const from = middle(world);
    let worst = 0;

    world.beginGrab("mine", { ...from, y: from.y + 0.5 }, "drag");

    // A pointer crossing the room at a tenth of a jelly a step, which is
    // faster than a hand drags: the hold is being asked for the worst case.
    for (let i = 1; i <= 90; i++) {
      world.moveGrab("mine", {
        x: from.x + i * 0.1,
        // Lifted as it goes, rather than jumped there: a pointer moves from
        // where it was.
        y: from.y + 0.5 + Math.min(i * 0.05, 1.5),
        z: from.z,
      }, "drag");
      world.advance(1 / 60);
      worst = Math.max(worst, outOfShape(world));
    }

    // Held by its nearest particle alone this reached 1.25 - a pair of
    // particles at well over twice the distance it belongs at, which is the
    // crease people were seeing. It reads higher on a rounded body than it
    // did on the cube: the pairs the rounding pulled in are shorter, so the
    // same stretch is a bigger share of what they belong at.
    expect(worst).toBeLessThan(0.7);

    world.endGrab("mine", "drag");
    for (let i = 0; i < 300; i++) world.advance(1 / 60);

    // And it comes back to itself once it is let go of - a jelly's own
    // resting squash, not the handful of a shape the pull left it in.
    // Against a share of the worst rather than the shape it rested in
    // before: it is put down nine units from where it was taken up, on its
    // own piece of Moon, and the ground it rests on is its own as well.
    expect(outOfShape(world)).toBeLessThan(worst / 4);
    expect(outOfShape(world)).toBeLessThan(rest * 1.5);
  });
});

describe("a jelly dragged downwards", () => {
  it("keeps going sideways when the pointer passes under the floor", () => {
    const world = roomWithJelly();
    const from = middle(world);

    world.beginGrab("mine", { ...from, y: from.y + 0.5 }, "down");

    // The plane a pointer draws on is tilted with the camera, so dragging
    // down the screen asks for a point under the floor almost at once. It
    // used to refuse the whole message there - sideways and all - and the
    // jelly stopped dead while the pointer carried on.
    for (let i = 1; i <= 60; i++) {
      const moved = world.moveGrab(
        "mine",
        { x: from.x + i * 0.1, y: from.y + 0.5 - i * 0.1, z: from.z },
        "down",
      );

      expect(moved).toBe(true);
      world.advance(1 / 60);
    }

    world.endGrab("mine", "down");

    // Six units asked for, and it should have gone most of the way rather
    // than the half a jelly it managed before.
    expect(middle(world).x - from.x).toBeGreaterThan(4);
  });

  it("does not push the jelly under the floor", () => {
    const world = roomWithJelly();
    const from = middle(world);

    world.beginGrab("mine", from, "down");
    // Dragged a fifth of the way to the Moon's centre, which is what "down"
    // is on a ball: the whole way under the floor and then some.
    const under = { x: from.x * 0.2, y: from.y * 0.2, z: from.z * 0.2 };
    for (let i = 0; i < 60; i++) {
      world.moveGrab("mine", under, "down");
      world.advance(1 / 60);
    }

    const { positions } = world.snapshot().bodies[0];
    let lowest = Infinity;
    for (let i = 0; i < positions.length; i += 3) {
      lowest = Math.min(
        lowest, Math.hypot(positions[i], positions[i + 1], positions[i + 2]),
      );
    }

    expect(lowest).toBeGreaterThan(MOON_SPHERE_RADIUS - 0.3);
  });

  it("still refuses a pull that is not a place", () => {
    const world = roomWithJelly();
    const from = middle(world);

    world.beginGrab("mine", { ...from, y: from.y + 0.5 }, "bad");

    expect(world.moveGrab("mine", { x: NaN, y: 1, z: 0 }, "bad")).toBe(false);
  });
});
