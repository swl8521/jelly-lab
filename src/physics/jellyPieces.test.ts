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

  it("floats them over the floor by the same amount, however they are put out", () => {
    // A morsel lying on an uneven floor can be under the whole underside of a
    // jelly that bridges a dip, and so never within reach of a particle. The
    // lift is one number for every way of putting a morsel out, so a scattered
    // morsel and a chosen one are the same height over the ground they are on.
    const pieces = new JellyPieces({
      count: 4, extent: 5, radius: 0.2, hover: 0.3, tiers: 1,
      random: sequence([0.5]),
    });

    pieces.refill();
    for (const piece of pieces.pieces) expect(piece.y).toBeCloseTo(0.5, 10);

    pieces.stock([{
      key: "patch", minX: 20, maxX: 21, minZ: 0, maxZ: 1, quota: 1,
      place: () => ({ x: 20.5, y: 7, z: 0.5, up: { x: 0, y: 1, z: 0 } }),
    }]);
    const stocked = pieces.pieces.find((piece) => piece.x === 20.5);
    expect(stocked?.y).toBeCloseTo(7.5, 10);

    pieces.layNote({ x: -3, y: 2, z: 1 }, { x: 0, y: 1, z: 0 }, 39);
    const laid = pieces.pieces.find((piece) => piece.x === -3);
    expect(laid?.y).toBeCloseTo(2.5, 10);

    // Not given, a morsel lies on the floor as it always did.
    const lying = new JellyPieces({ count: 1, extent: 5, radius: 0.2, random: sequence([0.5]) });
    lying.refill();
    expect(lying.pieces[0].y).toBe(0.2);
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

    expect(pieces.collect(world, ["jelly"])).toEqual([{ bodyId: "jelly", tier: 1 }]);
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

    expect(pieces.collect(world, ["jelly"])).toEqual([{ bodyId: "jelly", tier: 1 }]);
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

    expect(pieces.collect(world, ["jelly"])).toEqual([{ bodyId: "jelly", tier: 1 }]);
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

describe("stocking one region at a time", () => {
  /** An eight-wide square of floor, like the regions a room is divided into. */
  function region(key: string, x: number, z: number, size = 8) {
    return { key, minX: x, maxX: x + size, minZ: z, maxZ: z + size };
  }

  it("puts out as many as the region's size and the density come to", () => {
    const pieces = new JellyPieces({ density: 0.0625, random: sequence([0.5]) });

    pieces.stock([region("a", 0, 0)]);

    // 0.0625 a square over 64 squares of floor is four.
    expect(pieces.pieces).toHaveLength(4);
    for (const piece of pieces.pieces) {
      expect(piece.x).toBeGreaterThanOrEqual(0);
      expect(piece.x).toBeLessThanOrEqual(8);
      expect(piece.y).toBe(pieces.radius);
    }
  });

  it("holds its stock rather than piling more on", () => {
    const pieces = new JellyPieces({ density: 0.0625, random: sequence([0.5]) });

    pieces.stock([region("a", 0, 0)]);
    pieces.stock([region("a", 0, 0)]);

    expect(pieces.pieces).toHaveLength(4);
  });

  it("takes away what is in a region it is no longer asked for", () => {
    const pieces = new JellyPieces({ density: 0.0625, random: sequence([0.5]) });

    pieces.stock([region("a", 0, 0), region("b", 80, 0)]);
    expect(pieces.pieces).toHaveLength(8);

    // Nobody is in `b` any more. Keeping its morsels would make the list grow
    // with everywhere anyone has ever been.
    pieces.stock([region("a", 0, 0)]);

    expect(pieces.pieces).toHaveLength(4);
    for (const piece of pieces.pieces) expect(piece.x).toBeLessThanOrEqual(8);
  });

  it("fills the gap where one was eaten, in the region it was eaten from", () => {
    const world = emptyWorld();
    const pieces = new JellyPieces({ density: 0.0625, random: sequence([0.5]) });
    pieces.stock([region("a", 0, 0)]);

    // A body right where the morsels are, so it eats them.
    const eaten = pieces.pieces[0];
    world.addParticle(new Particle(new Vector3(eaten.x, eaten.y, eaten.z)), "mine");
    world.setBodyCollisionRadius("mine", 0.2);

    expect(pieces.collect(world, ["mine"]).length).toBeGreaterThan(0);
    const left = pieces.pieces.length;

    pieces.stock([region("a", 0, 0)]);

    expect(left).toBeLessThan(4);
    expect(pieces.pieces).toHaveLength(4);
  });

  it("puts out fewer in a sliver of a region than in a whole one", () => {
    const pieces = new JellyPieces({ density: 0.0625, random: sequence([0.5]) });

    // What a region clipped to the wall looks like: a quarter of the floor.
    pieces.stock([region("rim", 0, 0, 4)]);

    expect(pieces.pieces).toHaveLength(1);
  });

  it("rejects a density that describes nothing", () => {
    expect(() => new JellyPieces({ density: -1 })).toThrow("Piece density");
    expect(() => new JellyPieces({ density: Number.NaN })).toThrow("Piece density");
  });

  it("takes its density from the count and extent when it is not given", () => {
    const pieces = new JellyPieces({ count: 6, extent: 5 });

    // Six over a floor ten wide, which is what the first arena scattered.
    expect(pieces.density).toBeCloseTo(0.06, 10);
  });
});
