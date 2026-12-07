import { describe, expect, it } from "vitest";
import { PhysicsWorld } from "./PhysicsWorld";
import { createDemoSimulation } from "./createDemoSimulation";
import { scaleRest } from "./JellyGrowth";
import { PhysicsDiagnostics } from "./diagnostics/PhysicsDiagnostics";

const DELTA_TIME = 1 / 60;

function span(world: PhysicsWorld, pick: (spot: { x: number; y: number }) => number): number {
  const values = world.getParticles().map((one) => pick(one.position));

  return Math.max(...values) - Math.min(...values);
}

function restLengthSum(world: PhysicsWorld): number {
  return world
    .getConstraints()
    .reduce((all, one) => all + ("restLength" in one ? (one.restLength as number) : 0), 0);
}

function run(world: PhysicsWorld, steps: number): void {
  for (let i = 0; i < steps; i++) world.step(DELTA_TIME);
}

/**
 * A body left to sit on the floor under its own weight, for ten seconds.
 *
 * Its own weight is the deformation these tests use. Teleporting the
 * particles into a squashed shape measures something else: the solver pulls
 * the body back within a few steps, long before rest lengths that creep a few
 * percent a step have written any of it down. Clay keeps what is pressed into
 * it slowly, which is how a hand or gravity presses.
 */
function slump(memory: number) {
  const { world, bodyId } = createDemoSimulation("standard", 1);
  world.shapeRelaxationEnabled = true;
  world.shapeMemory = memory;
  run(world, 600);

  return { world, bodyId };
}

describe("shape memory", () => {
  it("should default to clay and refuse values outside the dial", () => {
    const world = new PhysicsWorld();

    expect(world.shapeMemory).toBe(0);
    expect(world.shapeYield).toBe(0);
    expect(() => { world.shapeMemory = -0.1; }).toThrow();
    expect(() => { world.shapeMemory = 1.1; }).toThrow();
    expect(() => { world.shapeYield = -1; }).toThrow();
    world.shapeMemory = 1;
    world.shapeYield = 10;
    expect(world.shapeMemory).toBe(1);
    expect(world.shapeYield).toBe(10);
  });

  it("should settle into a puddle when it remembers nothing", () => {
    const { world } = slump(0);

    // A unit cube, spread wide and pressed down by nothing but gravity.
    expect(span(world, (spot) => spot.y)).toBeLessThan(0.8);
    expect(span(world, (spot) => spot.x)).toBeGreaterThan(1.4);
  }, 20000);

  it("should hold itself up when it remembers", () => {
    const flowing = slump(0);
    const holding = slump(1);

    expect(span(holding.world, (spot) => spot.y))
      .toBeGreaterThan(span(flowing.world, (spot) => spot.y) + 0.08);
    expect(span(holding.world, (spot) => spot.x))
      .toBeLessThan(span(flowing.world, (spot) => spot.x) - 0.08);
  }, 20000);

  it("should flow without swelling or turning inside out", () => {
    for (const memory of [0, 0.5, 1]) {
      const { world } = slump(memory);
      const volume = PhysicsDiagnostics.calculateVolumeConstraintErrors(world.getConstraints());

      expect(volume.totalCurrentSignedVolume / volume.totalRestVolume).toBeGreaterThan(0.95);
      expect(volume.invertedTetrahedronCount).toBe(0);
    }
  }, 30000);

  it("should forget along the diagonals too", () => {
    const { world } = createDemoSimulation("standard", 1);
    const diagonals = [...world.getConstraints()]
      .filter((one): one is typeof one & { restLength: number } => "restLength" in one);
    world.shapeRelaxationEnabled = true;
    run(world, 30);

    const before = diagonals.map((one) => one.restLength);
    run(world, 570);

    // Every length the body is held in shape by has to be able to give. Left
    // out, the shear and bending network alone springs it back to the cube.
    const moved = diagonals.filter((one, i) => Math.abs(one.restLength - before[i]) > 0.01);
    expect(moved.length).toBeGreaterThan(diagonals.length / 2);
  }, 20000);

  it("should refuse a spread limit under one", () => {
    const world = new PhysicsWorld();

    expect(world.shapeStretchMost).toBe(Infinity);
    expect(() => { world.shapeStretchMost = 0.9; }).toThrow();
    expect(() => { world.shapeStretchMost = Number.NaN; }).toThrow();
    world.shapeStretchMost = 2;
    expect(world.shapeStretchMost).toBe(2);
  });

  it("should stop spreading at the limit, and keep more of its volume for it", () => {
    // Twenty times gravity: a load no jelly meets in the lab, picked because
    // it is where a body with nothing to stop it thins out far enough to lose
    // a seventh of its volume.
    function squashed(most: number) {
      const { world } = createDemoSimulation("soft", 1);
      world.shapeRelaxationEnabled = true;
      world.shapeStretchMost = most;
      world.gravity.y = -9.81 * 20;
      const links = [...world.getConstraints()]
        .filter((one): one is typeof one & { restLength: number } => "restLength" in one);
      const origins = links.map((one) => one.restLength);
      run(world, 1800);

      return {
        world,
        stretch: Math.max(...links.map((one, i) => one.restLength / origins[i])),
      };
    }

    const free = squashed(Infinity);
    const capped = squashed(1.5);

    expect(free.stretch).toBeGreaterThan(3);
    expect(capped.stretch).toBeLessThanOrEqual(1.5 + 1e-9);
    expect(span(capped.world, (spot) => spot.y))
      .toBeGreaterThan(span(free.world, (spot) => spot.y) + 0.1);

    const left = (world: PhysicsWorld) => {
      const volume = PhysicsDiagnostics.calculateVolumeConstraintErrors(world.getConstraints());

      return volume.totalCurrentSignedVolume / volume.totalRestVolume;
    };
    expect(left(capped.world)).toBeGreaterThan(left(free.world) + 0.03);
  }, 60000);

  it("should flow only the body that was named", () => {
    const { world, bodies } = createDemoSimulation("soft", 2);
    world.setBodyFlowing(bodies[0].bodyId, true);
    expect(world.isBodyFlowing(bodies[0].bodyId)).toBe(true);
    expect(world.isBodyFlowing(bodies[1].bodyId)).toBe(false);

    const height = (bodyId: string) => {
      const ys = world.getBodyParticles(bodyId).map((one) => one.position.y);

      return Math.max(...ys) - Math.min(...ys);
    };
    run(world, 600);

    // One of them is a puddle and the one beside it is unchanged jelly.
    expect(height(bodies[0].bodyId)).toBeLessThan(0.8);
    expect(height(bodies[1].bodyId)).toBeGreaterThan(0.85);
  }, 20000);

  it("should forget the body it named once that body is gone", () => {
    const { world, bodies } = createDemoSimulation("standard", 2);
    world.setBodyFlowing(bodies[1].bodyId, true);
    world.removeBody(bodies[1].bodyId);

    expect(world.isBodyFlowing(bodies[1].bodyId)).toBe(false);
  });

  it("should forget nothing while the strain stays under the yield", () => {
    const { world } = createDemoSimulation("standard", 1);
    world.shapeRelaxationEnabled = true;
    world.shapeYield = 0.2;

    run(world, 240);
    const before = restLengthSum(world);
    run(world, 120);

    // Sagging under its own weight is nowhere near a fifth of a link.
    expect(Math.abs(restLengthSum(world) - before) / before).toBeLessThan(0.001);
  });

  it("should hand the shape back when the flow is switched off", () => {
    const { world } = createDemoSimulation("standard", 1);
    run(world, 120);
    const built = restLengthSum(world);

    world.shapeRelaxationEnabled = true;
    run(world, 600);
    // Ten seconds of clay under its own weight writes the slump down.
    expect(Math.abs(restLengthSum(world) - built) / built).toBeGreaterThan(0.01);

    world.shapeRelaxationEnabled = false;

    // Off again, and the rest shape is the one it was built in: springy
    // means it springs home, not that it keeps the dent.
    expect(restLengthSum(world)).toBeCloseTo(built, 6);
    run(world, 120);
    expect(restLengthSum(world)).toBeCloseTo(built, 6);
  }, 20000);

  it("should hand back the shape at the size it has grown to", () => {
    const { world, bodies } = createDemoSimulation("standard", 1);
    run(world, 120);
    const built = restLengthSum(world);

    world.shapeRelaxationEnabled = true;
    run(world, 600);
    // It eats while it is flowing: rest lengths are scaled, not re-measured.
    scaleRest(bodies[0], 1.5);
    world.shapeRelaxationEnabled = false;

    // Home is the shape it was built in, at the size it is now - not the
    // size it hatched at.
    expect(restLengthSum(world)).toBeCloseTo(built * 1.5, 6);
  }, 20000);

  it("should park a body that has stopped flowing, and only that one", () => {
    const settling = createDemoSimulation("standard", 1);
    settling.world.shapeRelaxationEnabled = true;
    settling.world.shapeYield = 0.2;
    run(settling.world, 600);

    expect(settling.world.isBodySleeping(settling.bodyId)).toBe(true);

    const flowing = createDemoSimulation("standard", 1);
    flowing.world.shapeRelaxationEnabled = true;
    run(flowing.world, 600);

    // No yield: every step of leftover error is written down as flow.
    expect(flowing.world.isBodySleeping(flowing.bodyId)).toBe(false);
  }, 20000);
});
