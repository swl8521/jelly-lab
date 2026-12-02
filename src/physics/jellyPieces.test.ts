import { describe, expect, it } from "vitest";
import { JellyPieces } from "./JellyPieces";
import { PhysicsWorld } from "./PhysicsWorld";
import { Particle } from "./Particle";
import { Vector3 } from "./math/Vector3";

/** A fixed sequence, so where the morsels land is the same every run. */
function sequence(values: readonly number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length];
}

function emptyWorld(): PhysicsWorld {
  return new PhysicsWorld(new Vector3(0, 0, 0));
}

describe("scattering pieces", () => {
  it("rejects settings that describe nothing", () => {
    expect(() => new JellyPieces({ count: 1.5 })).toThrow("Piece count");
    expect(() => new JellyPieces({ count: -1 })).toThrow("Piece count");
    expect(() => new JellyPieces({ extent: 0 })).toThrow("Piece extent");
    expect(() => new JellyPieces({ radius: 0 })).toThrow("Piece radius");
  });

  it("starts empty and fills to the count", () => {
    const pieces = new JellyPieces({ count: 4, random: sequence([0.5]) });

    expect(pieces.pieces).toHaveLength(0);

    pieces.refill();

    expect(pieces.pieces).toHaveLength(4);
  });

  it("adds no more once it is full", () => {
    const pieces = new JellyPieces({ count: 3, random: sequence([0.5]) });

    pieces.refill();
    pieces.refill();

    expect(pieces.pieces).toHaveLength(3);
  });

  it("keeps them inside the extent and resting on the floor", () => {
    const pieces = new JellyPieces({
      count: 20, extent: 5, radius: 0.2,
      random: sequence([0, 0.25, 0.5, 0.75, 1]),
    });

    pieces.refill();

    for (const piece of pieces.pieces) {
      expect(Math.abs(piece.x)).toBeLessThanOrEqual(5);
      expect(Math.abs(piece.z)).toBeLessThanOrEqual(5);
      expect(piece.y).toBe(0.2);
    }
  });

  it("gives each one an id of its own, including after a refill", () => {
    const pieces = new JellyPieces({ count: 3, random: sequence([0.5]) });

    pieces.refill();
    const first = pieces.pieces.map((piece) => piece.id);
    pieces.clear();
    pieces.refill();
    const second = pieces.pieces.map((piece) => piece.id);

    expect(new Set([...first, ...second]).size).toBe(6);
  });
});

describe("eating pieces", () => {
  function worldWithParticleAt(x: number): PhysicsWorld {
    const world = emptyWorld();
    world.addParticle(new Particle(new Vector3(x, 0.2, 0)), "jelly");
    return world;
  }

  it("takes the one within reach and leaves the rest", () => {
    // Two places: the middle of the floor, then the far corner.
    const pieces = new JellyPieces({
      count: 2, radius: 0.2, extent: 4, random: sequence([0.5, 0.5, 1, 1]),
    });
    pieces.refill();
    const world = worldWithParticleAt(0);

    expect(pieces.collect(world, ["jelly"])).toEqual(["jelly"]);
    expect(pieces.pieces).toHaveLength(1);
    expect(pieces.pieces[0].x).toBeCloseTo(4, 9);
  });

  it("feeds the body whose particle touches a piece", () => {
    const pieces = new JellyPieces({
      count: 1, radius: 0.2, extent: 1, random: sequence([0.5, 0.5]),
    });
    pieces.refill();
    const piece = pieces.pieces[0];
    const world = emptyWorld();
    world.addParticle(new Particle(new Vector3(piece.x, piece.y, piece.z)), "jelly");

    expect(pieces.collect(world, ["jelly"])).toEqual(["jelly"]);
    expect(pieces.pieces).toHaveLength(0);
  });

  it("leaves a piece nobody is near", () => {
    const pieces = new JellyPieces({
      count: 1, radius: 0.2, extent: 1, random: sequence([0.5, 0.5]),
    });
    pieces.refill();
    const piece = pieces.pieces[0];
    const world = emptyWorld();
    world.addParticle(new Particle(new Vector3(piece.x + 4, piece.y, piece.z)), "jelly");

    expect(pieces.collect(world, ["jelly"])).toEqual([]);
    expect(pieces.pieces).toHaveLength(1);
  });

  it("reaches further for a body with a wider radius", () => {
    const pieces = new JellyPieces({
      count: 1, radius: 0.2, extent: 1, random: sequence([0.5, 0.5]),
    });
    pieces.refill();
    const piece = pieces.pieces[0];
    const world = emptyWorld();
    world.addParticle(new Particle(new Vector3(piece.x + 0.8, piece.y, piece.z)), "jelly");

    expect(pieces.collect(world, ["jelly"])).toEqual([]);

    world.setBodyCollisionRadius("jelly", 0.7);

    expect(pieces.collect(world, ["jelly"])).toEqual(["jelly"]);
  });

  it("gives one piece to one body only", () => {
    const pieces = new JellyPieces({
      count: 1, radius: 0.2, extent: 1, random: sequence([0.5, 0.5]),
    });
    pieces.refill();
    const piece = pieces.pieces[0];
    const world = emptyWorld();
    world.addParticle(new Particle(new Vector3(piece.x, piece.y, piece.z)), "a");
    world.addParticle(new Particle(new Vector3(piece.x, piece.y, piece.z)), "b");

    const fed = pieces.collect(world, ["a", "b"]);

    expect(fed).toHaveLength(1);
  });

  it("ignores a body it knows nothing about", () => {
    const pieces = new JellyPieces({
      count: 1, radius: 0.2, extent: 1, random: sequence([0.5, 0.5]),
    });
    pieces.refill();

    expect(pieces.collect(emptyWorld(), ["nobody"])).toEqual([]);
    expect(pieces.pieces).toHaveLength(1);
  });

  it("clears the floor on demand", () => {
    const pieces = new JellyPieces({ count: 3, random: sequence([0.5]) });

    pieces.refill();
    pieces.clear();

    expect(pieces.pieces).toHaveLength(0);
  });
});
