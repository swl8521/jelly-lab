import { describe, expect, it } from "vitest";
import { Particle } from "../physics/Particle";
import { Vector3 } from "../physics/math/Vector3";
import { PhysicsWorld } from "../physics/PhysicsWorld";
import { BondConstraint, defaultBondSettings } from "../physics/constraints/BondConstraint";
import { ParticleColorField, type Rgb } from "./ParticleColorField";
import { Color, mix } from "spectral.js";

const DELTA_TIME = 1 / 60;

const RED: Rgb = { r: 1, g: 0, b: 0 };
const BLUE: Rgb = { r: 0, g: 0, b: 1 };

function reference(redFraction: number): number[] {
  return mix([new Color("#ff0000"), Math.sqrt(redFraction)],
    [new Color("#0000ff"), Math.sqrt(1 - redFraction)]).lRGB;
}

function sum(field: ParticleColorField, particles: readonly Particle[]): number[] {
  const total = Array<number>(field.pigmentOf(particles[0])!.length).fill(0);

  for (const particle of particles) {
    const color = field.pigmentOf(particle);
    if (!color) continue;
    color.forEach((value, i) => { total[i] += value; });
  }

  return total;
}

/**
 * Two coloured particles joined by a bond, with no physics attached.
 * The bond matures instantly unless a longer maturity time is asked for.
 */
function createBondedPair(mixSeconds = 2, bondMaturitySeconds = 0.001) {
  const first = new Particle(new Vector3(0, 0, 0));
  const second = new Particle(new Vector3(0.2, 0, 0));
  const field = new ParticleColorField(
    [{ particles: [first], color: RED }, { particles: [second], color: BLUE }],
    mixSeconds,
  );
  const bond = new BondConstraint(first, second, {
    ...defaultBondSettings, maturitySeconds: bondMaturitySeconds,
  });

  bond.advance(DELTA_TIME);

  return { field, bond, first, second };
}

describe("particle colour field", () => {
  it("should give every particle of a jelly its own colour", () => {
    const particles = [
      new Particle(new Vector3(0, 0, 0)),
      new Particle(new Vector3(1, 0, 0)),
    ];
    const field = new ParticleColorField([{ particles, color: RED }]);

    for (const particle of particles) {
      expect(field.colorOf(particle)).toEqual(RED);
    }
    expect(field.colorOf(new Particle(new Vector3()))).toBeUndefined();
  });

  it("should not share the assigned colour object", () => {
    const particle = new Particle(new Vector3());
    const color = { ...RED };
    const field = new ParticleColorField([{ particles: [particle], color }]);

    color.g = 1;

    expect(field.colorOf(particle)?.g).toBe(0);
  });

  it("should reject a mix time that is not positive", () => {
    expect(() => new ParticleColorField([], 0)).toThrow("mix seconds");
    expect(() => new ParticleColorField([], -1)).toThrow("mix seconds");
  });

  it("should interpolate a binding with its position weights", () => {
    const first = new Particle(new Vector3(0, 0, 0));
    const second = new Particle(new Vector3(1, 0, 0));
    const field = new ParticleColorField([
      { particles: [first], color: RED },
      { particles: [second], color: BLUE },
    ]);

    const target = { r: 0, g: 0, b: 0 };
    field.evaluate({ particles: [first, second], weights: [0.25, 0.75] }, target);

    const expected = reference(0.25);
    expect(target.r).toBeCloseTo(expected[0], 6);
    expect(target.b).toBeCloseTo(expected[2], 6);
  });

  it("should average a jelly's colours", () => {
    const first = new Particle(new Vector3(0, 0, 0));
    const second = new Particle(new Vector3(1, 0, 0));
    const field = new ParticleColorField([
      { particles: [first], color: RED },
      { particles: [second], color: BLUE },
    ]);

    const target = { r: 0, g: 0, b: 0 };
    field.mean([first, second], target);

    const expected = reference(0.5);
    expect(target.r).toBeCloseTo(expected[0], 6);
    expect(target.b).toBeCloseTo(expected[2], 6);
  });
});

describe("mixing across bonds", () => {
  it("should move two colours toward each other", () => {
    const { field, bond, first, second } = createBondedPair();

    field.diffuse([bond], DELTA_TIME);

    const a = field.colorOf(first)!;
    const b = field.colorOf(second)!;

    expect(a.b).toBeGreaterThan(0);
    expect(a.r).toBeLessThan(1);
    expect(b.r).toBeGreaterThan(0);
    expect(b.b).toBeLessThan(1);
  });

  it("should conserve pigment coefficients rather than decoded RGB", () => {
    const { field, bond, first, second } = createBondedPair();
    const before = sum(field, [first, second]);

    for (let i = 0; i < 300; i++) field.diffuse([bond], DELTA_TIME);

    const after = sum(field, [first, second]);

    before.forEach((value, i) => expect(Math.abs(after[i] - value) / Math.max(1, Math.abs(value))).toBeLessThan(1e-12));
  });

  it("should settle on the pigment mixture of what went in", () => {
    const { field, bond, first, second } = createBondedPair(0.2);

    for (let i = 0; i < 600; i++) field.diffuse([bond], DELTA_TIME);

    for (const particle of [first, second]) {
      const color = field.colorOf(particle)!;
      const expected = reference(0.5);
      expect(color.r).toBeCloseTo(expected[0], 6);
      expect(color.b).toBeCloseTo(expected[2], 6);
    }
  });

  it("should not mix through a bond that has not started maturing", () => {
    const first = new Particle(new Vector3(0, 0, 0));
    const second = new Particle(new Vector3(0.2, 0, 0));
    const field = new ParticleColorField([
      { particles: [first], color: RED },
      { particles: [second], color: BLUE },
    ]);
    const bond = new BondConstraint(first, second, defaultBondSettings);

    expect(bond.maturity).toBe(0);

    field.diffuse([bond], DELTA_TIME);

    expect(field.colorOf(first)).toEqual(RED);
    expect(field.version).toBe(0);
  });

  it("should mix slower through a half matured bond than a full one", () => {
    const young = createBondedPair(2, 5);
    const old = createBondedPair(2, 5);

    // Drive one bond to full maturity, leave the other barely started.
    for (let i = 0; i < 300; i++) old.bond.advance(DELTA_TIME);
    expect(old.bond.maturity).toBe(1);
    expect(young.bond.maturity).toBeLessThan(1);

    young.field.diffuse([young.bond], DELTA_TIME);
    old.field.diffuse([old.bond], DELTA_TIME);

    const youngShift = young.field.colorOf(young.first)!.b;
    const oldShift = old.field.colorOf(old.first)!.b;

    expect(oldShift).toBeGreaterThan(youngShift);
  });

  it("should report no change when there is nothing to mix", () => {
    // A short mix time so the pair reaches an even colour quickly.
    const { field, bond } = createBondedPair(0.05);

    field.diffuse([], DELTA_TIME);
    expect(field.version).toBe(0);

    for (let i = 0; i < 300; i++) field.diffuse([bond], DELTA_TIME);
    const settled = field.version;

    // Once even, further steps must not keep marking the mesh as dirty.
    for (let i = 0; i < 50; i++) field.diffuse([bond], DELTA_TIME);
    expect(field.version).toBe(settled);
  });

  it("should reject a delta time that is not positive", () => {
    const { field, bond } = createBondedPair();

    expect(() => field.diffuse([bond], 0)).toThrow("Delta time");
  });
});

describe("mixing inside one jelly", () => {
  /** A line of particles, linked like a lattice row. */
  function createRow(length: number, mixSeconds = 0.3) {
    const particles = Array.from(
      { length },
      (_, i) => new Particle(new Vector3(i * 0.333, 0, 0)),
    );
    const field = new ParticleColorField([
      { particles: [particles[0]], color: RED },
      { particles: particles.slice(1), color: BLUE },
    ], mixSeconds);
    const links = particles.slice(1).map((particle, i) => ({
      particleA: particles[i],
      particleB: particle,
    }));

    return { particles, field, links };
  }

  it("should carry colour away from the surface into the inside", () => {
    const { particles, field, links } = createRow(5);

    // Only the first particle is red, and it is linked to the second only.
    const deepest = particles.at(-1)!;
    expect(field.colorOf(deepest)).toEqual(BLUE);

    for (let i = 0; i < 600; i++) field.diffuseWithin(links, DELTA_TIME);

    // Without this the red would stay in the outer layer for ever.
    expect(field.colorOf(deepest)!.r).toBeGreaterThan(0.01);
  });

  it("should even a jelly out to its conserved pigment composition", () => {
    const { particles, field, links } = createRow(4);

    for (let i = 0; i < 3000; i++) field.diffuseWithin(links, DELTA_TIME);

    for (const particle of particles) {
      const expected = reference(0.25);
      expect(field.colorOf(particle)!.r).toBeCloseTo(expected[0], 4);
      expect(field.colorOf(particle)!.b).toBeCloseTo(expected[2], 4);
    }
  });

  it("should conserve pigment coefficients inside a jelly", () => {
    const { particles, field, links } = createRow(5);
    const before = sum(field, particles);

    for (let i = 0; i < 500; i++) field.diffuseWithin(links, DELTA_TIME);

    const after = sum(field, particles);

    before.forEach((value, i) => expect(Math.abs(after[i] - value) / Math.max(1, Math.abs(value))).toBeLessThan(1e-12));
  });

  it("should not need a bond to spread inside a jelly", () => {
    const { field, links } = createRow(3);

    field.diffuseWithin(links, DELTA_TIME);

    expect(field.version).toBe(1);
  });

  it("should leave a jelly of one colour alone", () => {
    const particles = [
      new Particle(new Vector3(0, 0, 0)),
      new Particle(new Vector3(0.333, 0, 0)),
    ];
    const field = new ParticleColorField([{ particles, color: RED }]);

    field.diffuseWithin(
      [{ particleA: particles[0], particleB: particles[1] }],
      DELTA_TIME,
    );

    expect(field.version).toBe(0);
    expect(field.colorOf(particles[0])).toEqual(RED);
  });

  it("should reject a delta time that is not positive", () => {
    const { field, links } = createRow(3);

    expect(() => field.diffuseWithin(links, 0)).toThrow("Delta time");
  });
});

describe("mixing in a world", () => {
  it("should spread colour between two bonded bodies", () => {
    const world = new PhysicsWorld(new Vector3(0, 0, 0));

    world.bodyCollisionEnabled = true;
    world.bodyCollisionRadius = 0.1;
    world.bodyBondingEnabled = true;
    world.bondSettings = { ...defaultBondSettings, maturitySeconds: 0.2 };

    const left = new Particle(new Vector3(-0.0995, 1, 0));
    const right = new Particle(new Vector3(0.0995, 1, 0));

    world.addParticle(left, "a");
    world.addParticle(right, "b");

    const field = new ParticleColorField([
      { particles: [left], color: RED },
      { particles: [right], color: BLUE },
    ], 0.3);

    for (let i = 0; i < 120; i++) {
      world.step(DELTA_TIME);
      field.diffuse(world.getBonds(), DELTA_TIME);
    }

    expect(world.bondCount).toBe(1);
    const expected = reference(0.5);
    expect(field.colorOf(left)!.b).toBeCloseTo(expected[2], 2);
    expect(field.colorOf(right)!.r).toBeCloseTo(expected[0], 2);
  });
});
