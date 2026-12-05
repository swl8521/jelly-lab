import { describe, expect, it } from "vitest";
import { PhysicsWorld } from "./PhysicsWorld";
import { Particle } from "./Particle";
import { Vector3 } from "./math/Vector3";
import {
  bondSettingsFor, createDemoSimulation, DEMO_BODY_COLLISION_RADIUS,
  DEMO_BOND_MATURITY_SECONDS, DEMO_JELLY_CENTERS, DEMO_JELLY_VOLUME,
} from "./createDemoSimulation";
import { materialOf } from "./materialPresets";
import { BondConstraint, defaultBondSettings } from "./constraints/BondConstraint";
import { PhysicsDiagnostics } from "./diagnostics/PhysicsDiagnostics";

const DELTA_TIME = 1 / 60;

/**
 * How far along x the second demo jelly is moved to be just barely against
 * the first: their nearest particles a hair inside the reach of contact, so
 * the pair bonds without the pop that resolving a deep overlap would give.
 *
 * Worked out from the body rather than written down. It came to 1.21 while a
 * jelly was a cube - the two centres start 2.4 apart, and contact holds the
 * surfaces half a width plus the contact diameter apart - and a jelly's
 * surface has moved in since: the lattice is pulled towards the ball it fits
 * inside, so the front of it is nearer the middle than half a width.
 */
const BARELY_TOUCHING = (() => {
  const { bodies } = createDemoSimulation("standard", 1);
  const particles = bodies[0].lattice.getParticles();
  const middle = particles.reduce((all, one) => all + one.position.x, 0) / particles.length;
  const front = Math.max(...particles.map((one) => one.position.x)) - middle;
  const apart = DEMO_JELLY_CENTERS[0].x - DEMO_JELLY_CENTERS[1].x;

  return apart - (2 * front + 2 * DEMO_BODY_COLLISION_RADIUS - 0.01);
})();


/**
 * Two just-touching particles of different bodies, with no gravity in the way.
 *
 * The overlap is deliberately tiny. Resolving an overlap moves the particles,
 * and PBD turns that move into velocity, so a deep overlap flings the pair
 * apart fast enough to tear a fresh bond. Jellies that meet gradually only
 * ever overlap by a little per step.
 */
function createTouchingPair(settings = defaultBondSettings) {
  const world = new PhysicsWorld(new Vector3(0, 0, 0));

  world.bodyCollisionEnabled = true;
  world.bodyCollisionRadius = 0.1;
  world.bodyBondingEnabled = true;
  world.bondSettings = settings;

  const left = new Particle(new Vector3(-0.0995, 1, 0));
  const right = new Particle(new Vector3(0.0995, 1, 0));

  world.addParticle(left, "a");
  world.addParticle(right, "b");

  return { world, left, right };
}

/**
 * Pushes a pair back into overlap so a new contact is registered. The drift
 * velocity left over from the previous separation is cleared, or it would
 * carry them back apart before the contact check runs.
 */
function nudgeTogether(left: Particle, right: Particle): void {
  left.position.x += 0.005;
  right.position.x -= 0.005;
  left.velocity.set(0, 0, 0);
  right.velocity.set(0, 0, 0);
  left.predictedPosition.copy(left.position);
  right.predictedPosition.copy(right.position);
}

describe("bond settings", () => {
  it("should be off by default on a bare world", () => {
    const world = new PhysicsWorld();

    expect(world.bodyBondingEnabled).toBe(false);
    expect(world.bondCount).toBe(0);
    expect(world.bondMaturity).toBe(0);
  });

  it("should be derived from the jelly's own compliance", () => {
    const material = materialOf("standard");
    const settings = bondSettingsFor(material);

    // Fully matured means as stiff as the jelly itself: that is "merged".
    expect(settings.maturedCompliance).toBe(material.structural);
    // A fresh bond is softer, like capillary adhesion against the bulk gel.
    expect(settings.initialCompliance).toBeGreaterThan(material.structural);
    expect(settings.maturitySeconds).toBe(DEMO_BOND_MATURITY_SECONDS);
  });

  it("should follow a custom material", () => {
    const settings = bondSettingsFor({
      structural: 0.004, shear: 0.008, bending: 0.04, volume: 0,
    });

    expect(settings.maturedCompliance).toBe(0.004);
  });

  it("should reject settings that cannot describe a bond", () => {
    const base = { ...defaultBondSettings };
    const a = new Particle(new Vector3(0, 0, 0));
    const b = new Particle(new Vector3(1, 0, 0));

    expect(() => new BondConstraint(a, b, { ...base, maturitySeconds: 0 }))
      .toThrow("maturitySeconds");
    expect(() => new BondConstraint(a, b, { ...base, initialCompliance: -1 }))
      .toThrow("initialCompliance");
    expect(() => new BondConstraint(a, b, { ...base, initialBreakStretch: 0.5 }))
      .toThrow("initialBreakStretch");
    expect(() => new BondConstraint(a, b, { ...base, maturedBreakStretch: 1.2 }))
      .toThrow("maturedBreakStretch");
  });

  it("should accept an unbreakable matured bond", () => {
    const a = new Particle(new Vector3(0, 0, 0));
    const b = new Particle(new Vector3(1, 0, 0));

    expect(() => new BondConstraint(a, b, defaultBondSettings)).not.toThrow();
    expect(defaultBondSettings.maturedBreakStretch).toBe(Infinity);
  });

  it("should enable bonding in the demo", () => {
    const { world } = createDemoSimulation("standard", 2);

    expect(world.bodyBondingEnabled).toBe(true);
  });
});

describe("bond lifecycle", () => {
  it("should bond a touching pair once, not once per step", () => {
    const { world } = createTouchingPair();

    world.step(DELTA_TIME);
    expect(world.bondCount).toBe(1);

    for (let i = 0; i < 20; i++) world.step(DELTA_TIME);
    expect(world.bondCount).toBe(1);
  });

  it("should not bond particles that never touch", () => {
    const world = new PhysicsWorld(new Vector3(0, 0, 0));

    world.bodyCollisionEnabled = true;
    world.bodyBondingEnabled = true;
    world.addParticle(new Particle(new Vector3(-1, 1, 0)), "a");
    world.addParticle(new Particle(new Vector3(1, 1, 0)), "b");
    world.step(DELTA_TIME);

    expect(world.bondCount).toBe(0);
  });

  it("should not bond particles of the same body", () => {
    const world = new PhysicsWorld(new Vector3(0, 0, 0));

    world.bodyCollisionEnabled = true;
    world.bodyBondingEnabled = true;
    world.addBody("one", [
      new Particle(new Vector3(0, 1, 0)),
      new Particle(new Vector3(0.01, 1, 0)),
    ]);
    world.step(DELTA_TIME);

    expect(world.bondCount).toBe(0);
  });

  it("should stiffen from the fresh value to the jelly's own over the maturity time", () => {
    const settings = { ...defaultBondSettings, maturitySeconds: 1 };
    const { world } = createTouchingPair(settings);

    world.step(DELTA_TIME);

    const bond = world.getBonds()[0];
    // A bond is made after the positions are final, so it is newborn here.
    expect(bond.compliance).toBeCloseTo(settings.initialCompliance, 6);
    expect(bond.maturity).toBe(0);

    world.step(DELTA_TIME);
    expect(bond.maturity).toBeGreaterThan(0);
    expect(bond.maturity).toBeLessThan(1);

    for (let i = 0; i < 70; i++) world.step(DELTA_TIME);

    expect(bond.maturity).toBe(1);
    expect(bond.compliance).toBeCloseTo(settings.maturedCompliance, 9);
    expect(bond.breakStretch).toBeCloseTo(settings.maturedBreakStretch, 9);
    expect(world.bondMaturity).toBe(1);
  });

  it("should break when pulled past the break stretch", () => {
    const { world, left, right } = createTouchingPair();

    world.step(DELTA_TIME);
    expect(world.bondCount).toBe(1);

    const contactLength = world.getBonds()[0].contactLength;

    // Move one particle well past the fresh break threshold and settle.
    right.position.x = left.position.x + contactLength * 3;
    right.predictedPosition.copy(right.position);
    world.step(DELTA_TIME);

    expect(world.bondCount).toBe(0);
  });

  it("should never break once fully matured", () => {
    const settings = { ...defaultBondSettings, maturitySeconds: 0.5 };
    const { world, left, right } = createTouchingPair(settings);

    world.step(DELTA_TIME);
    for (let i = 0; i < 40; i++) world.step(DELTA_TIME);

    const bond = world.getBonds()[0];
    expect(bond.maturity).toBe(1);
    // The lattice's own constraints cannot break either, so an interface that
    // matches the bulk must not be the weak point.
    expect(bond.breakStretch).toBe(Infinity);

    right.position.x = left.position.x + bond.contactLength * 50;
    right.predictedPosition.copy(right.position);

    expect(bond.isBroken()).toBe(false);

    world.step(DELTA_TIME);
    expect(world.bondCount).toBe(1);
  });

  it("should raise the break threshold smoothly while maturing", () => {
    const settings = { ...defaultBondSettings, maturitySeconds: 1 };
    const { world } = createTouchingPair(settings);

    world.step(DELTA_TIME);

    const bond = world.getBonds()[0];
    expect(bond.breakStretch).toBe(settings.initialBreakStretch);

    const thresholds: number[] = [];
    for (let i = 0; i < 50; i++) {
      world.step(DELTA_TIME);
      thresholds.push(bond.breakStretch);
    }

    // Never a jump straight to unbreakable: it grows step by step.
    for (let i = 1; i < thresholds.length; i++) {
      expect(thresholds[i]).toBeGreaterThan(thresholds[i - 1]);
      expect(Number.isFinite(thresholds[i])).toBe(true);
    }
    expect(thresholds.at(-1)).toBeGreaterThan(settings.initialBreakStretch * 2);
  });

  it("should still honour a finite matured threshold when configured", () => {
    const settings = { ...defaultBondSettings, maturitySeconds: 0.5, maturedBreakStretch: 2.5 };
    const { world, left, right } = createTouchingPair(settings);

    world.step(DELTA_TIME);
    for (let i = 0; i < 40; i++) world.step(DELTA_TIME);

    const bond = world.getBonds()[0];
    expect(bond.breakStretch).toBeCloseTo(2.5, 9);

    right.position.x = left.position.x + bond.contactLength * 3;
    right.predictedPosition.copy(right.position);

    expect(bond.isBroken()).toBe(true);
  });

  it("should release every bond on request, and bond again on a new contact", () => {
    const { world, left, right } = createTouchingPair();

    world.step(DELTA_TIME);
    expect(world.bondCount).toBe(1);

    world.clearBonds();
    expect(world.bondCount).toBe(0);

    // Separated to exactly one diameter the pair no longer overlaps, so a new
    // bond needs a new contact rather than mere proximity.
    world.step(DELTA_TIME);
    expect(world.bondCount).toBe(0);

    nudgeTogether(left, right);
    world.step(DELTA_TIME);
    expect(world.bondCount).toBe(1);
  });

  it("should make no bond while bonding is off", () => {
    const { world, left, right } = createTouchingPair();

    world.bodyBondingEnabled = false;
    world.step(DELTA_TIME);
    expect(world.bondCount).toBe(0);

    nudgeTogether(left, right);
    world.step(DELTA_TIME);
    expect(world.bondCount).toBe(0);
  });

  it("should drop bonds that belong to a removed particle", () => {
    const { world, right } = createTouchingPair();

    world.step(DELTA_TIME);
    expect(world.bondCount).toBe(1);

    world.removeParticle(right);

    expect(world.bondCount).toBe(0);
  });
});

describe("closing the seam", () => {
  it("should shorten the bond toward flush as it matures", () => {
    const settings = { ...defaultBondSettings, maturitySeconds: 1 };
    const { world } = createTouchingPair(settings);

    world.step(DELTA_TIME);

    const bond = world.getBonds()[0];
    const contact = bond.contactLength;

    expect(contact).toBeGreaterThan(0);
    expect(bond.restLength).toBeCloseTo(contact, 9);

    for (let i = 0; i < 70; i++) world.step(DELTA_TIME);

    expect(bond.maturity).toBe(1);
    expect(bond.restLength).toBeCloseTo(0, 9);
  });

  it("should honour a configured matured rest length", () => {
    const settings = {
      ...defaultBondSettings, maturitySeconds: 0.5, maturedRestLengthRatio: 0.5,
    };
    const { world } = createTouchingPair(settings);

    world.step(DELTA_TIME);
    for (let i = 0; i < 40; i++) world.step(DELTA_TIME);

    const bond = world.getBonds()[0];
    expect(bond.restLength).toBeCloseTo(bond.contactLength * 0.5, 9);
  });

  it("should reject a rest length ratio outside zero to one", () => {
    const a = new Particle(new Vector3(0, 0, 0));
    const b = new Particle(new Vector3(1, 0, 0));

    expect(() => new BondConstraint(a, b, {
      ...defaultBondSettings, maturedRestLengthRatio: -0.1,
    })).toThrow("maturedRestLengthRatio");
    expect(() => new BondConstraint(a, b, {
      ...defaultBondSettings, maturedRestLengthRatio: 1.5,
    })).toThrow("maturedRestLengthRatio");
  });

  it("should hold a young bond apart instead of letting it pass through", () => {
    const settings = { ...defaultBondSettings, maturitySeconds: 1000 };
    const { world, left, right } = createTouchingPair(settings);

    world.step(DELTA_TIME);
    expect(world.bondCount).toBe(1);

    const reach = world.getBonds()[0].restLength;

    // Drive them together hard. A bond that simply ignored contact would let
    // one particle pass straight through the other.
    for (let i = 0; i < 120; i++) {
      left.velocity.x = 2;
      right.velocity.x = -2;
      world.step(DELTA_TIME);
      expect(Math.abs(right.position.x - left.position.x)).toBeGreaterThan(reach * 0.9);
    }
  });

  it("should weld more pairs as more surface comes into contact", () => {
    const { world, bodies } = createDemoSimulation("standard", 2);

    for (let i = 0; i < 120; i++) world.step(DELTA_TIME);

    // Press one jelly into the other and hold.
    for (let i = 0; i < 60 * 3; i++) {
      for (const particle of bodies[0].lattice.getParticles()) {
        particle.velocity.x = -2;
      }
      world.step(DELTA_TIME);
    }

    // Pressing spreads the weld over more of the surface rather than leaving
    // the first contact layer as the only joined part.
    expect(world.bondCount).toBeGreaterThan(16);

    const snapshot = PhysicsDiagnostics.capture(world.getParticles(), world.getConstraints());
    expect(snapshot.invertedTetrahedronCount).toBe(0);
  }, 20000);

  it("should let a bonded pair come closer than contact alone allows", () => {
    const settings = { ...defaultBondSettings, maturitySeconds: 0.5 };
    const { world, left, right } = createTouchingPair(settings);

    world.step(DELTA_TIME);
    for (let i = 0; i < 120; i++) world.step(DELTA_TIME);

    const distance = Math.abs(right.position.x - left.position.x);

    // Contact would hold them one diameter apart; the bond overrides that for
    // the pair it joins, which is what closes a seam.
    expect(distance).toBeLessThan(world.bodyCollisionRadius);
    expect(world.bondCount).toBe(1);
  });

  it("should close the seam of a merged pair without losing volume", () => {
    const { world, bodies } = createDemoSimulation("standard", 2);

    for (const particle of bodies[1].lattice.getParticles()) {
      particle.position.x += BARELY_TOUCHING;
      particle.predictedPosition.x += BARELY_TOUCHING;
    }

    const spanAndGap = () => {
      const a = bodies[0].lattice.getParticles().map((p) => p.position.x);
      const b = bodies[1].lattice.getParticles().map((p) => p.position.x);
      const [lo, hi] = Math.min(...a) < Math.min(...b) ? [a, b] : [b, a];
      return {
        gap: Math.min(...hi) - Math.max(...lo),
        span: Math.max(...hi) - Math.min(...lo),
      };
    };

    for (let i = 0; i < 60; i++) world.step(DELTA_TIME);
    const early = spanAndGap();
    expect(early.gap).toBeGreaterThan(0.05);

    for (let i = 0; i < 60 * 6; i++) world.step(DELTA_TIME);
    const settled = spanAndGap();

    // The surfaces end up flush, so the pair measures about two jellies rather
    // than two jellies plus a gap.
    expect(settled.gap).toBeLessThan(0.02);
    expect(settled.span).toBeLessThan(early.span - 0.1);
    expect(settled.span).toBeLessThan(2.1);

    const snapshot = PhysicsDiagnostics.capture(world.getParticles(), world.getConstraints());
    // Volume is the sum of the two jellies, as it was before they met.
    expect(snapshot.totalCurrentSignedVolume).toBeCloseTo(2 * DEMO_JELLY_VOLUME, 2);
    expect(snapshot.invertedTetrahedronCount).toBe(0);
  }, 20000);
});

describe("bonded bodies and the angular momentum correction", () => {
  it("should treat bonded bodies as one component", () => {
    const { world } = createTouchingPair();

    expect(world.componentIdOf("a")).not.toBe(world.componentIdOf("b"));

    world.step(DELTA_TIME);
    // The component is rebuilt at the start of a step, so step once more.
    world.step(DELTA_TIME);

    expect(world.componentIdOf("a")).toBe(world.componentIdOf("b"));
  });

  it("should correct a merged pair as a single body", () => {
    const { world, bodies } = createDemoSimulation("standard", 2);

    world.floorCollisionEnabled = false;

    // Park the second jelly just barely against the first, so they bond
    // without the pop that resolving a deep overlap would produce.
    for (const particle of bodies[1].lattice.getParticles()) {
      particle.position.x += BARELY_TOUCHING;
      particle.predictedPosition.x += BARELY_TOUCHING;
    }

    for (let i = 0; i < 60; i++) world.step(DELTA_TIME);
    expect(world.bondCount).toBeGreaterThan(0);

    const all = world.getParticles();
    const target = PhysicsDiagnostics.calculateAngularMomentum(all).y;

    // Once bonded the bond forces are internal, so the pair's own angular
    // momentum is conserved and the correction holds it steady again. This is
    // what the contact exception alone could not give back.
    for (let i = 0; i < 120; i++) world.step(DELTA_TIME);

    expect(PhysicsDiagnostics.calculateAngularMomentum(all).y).toBeCloseTo(target, 6);
  }, 15000);

  it("should survive a hard pull on a merged pair without blowing up", () => {
    const { world, bodies } = createDemoSimulation("standard", 2);

    for (const particle of bodies[1].lattice.getParticles()) {
      particle.position.x += BARELY_TOUCHING;
      particle.predictedPosition.x += BARELY_TOUCHING;
    }

    // Six seconds against a maturity of three. A curved surface comes into
    // contact a little at a time, so bonds keep being made well after the
    // first ones: the mean maturity only climbs once that has stopped.
    for (let i = 0; i < 60 * 6; i++) world.step(DELTA_TIME);

    const matured = [...world.getBonds()];
    expect(matured.length).toBeGreaterThan(0);
    // Not exactly 1: bonds form as the surfaces settle, so the newest ones are
    // still maturing. The pair is merged for the purpose of this test.
    expect(world.bondMaturity).toBeGreaterThan(0.9);

    // A matured bond cannot break, so the pull has to go somewhere. Drag one
    // jelly away hard for two seconds, then let the pair settle.
    for (let i = 0; i < 60 * 2; i++) {
      for (const particle of bodies[0].lattice.getParticles()) {
        particle.velocity.set(8, 2, 0);
      }
      world.step(DELTA_TIME);
    }
    for (let i = 0; i < 60 * 3; i++) world.step(DELTA_TIME);

    // Every bond that had matured is still there. The count itself grows,
    // because the pull deforms the jellies and brings more surface into contact.
    const live = new Set(world.getBonds());
    for (const bond of matured) expect(live.has(bond)).toBe(true);

    for (const particle of world.getParticles()) {
      expect(Number.isFinite(particle.position.x)).toBe(true);
      expect(Number.isFinite(particle.position.y)).toBe(true);
      expect(Number.isFinite(particle.position.z)).toBe(true);
    }

    const snapshot = PhysicsDiagnostics.capture(world.getParticles(), world.getConstraints());
    expect(snapshot.invertedTetrahedronCount).toBe(0);
  }, 20000);

  it("should exclude the whole component while one of its bodies is grabbed", () => {
    const { world } = createTouchingPair();

    world.step(DELTA_TIME);
    world.step(DELTA_TIME);
    world.setBodyCorrectionEnabled("a", false);

    expect(world.correctionActiveForAllBodies).toBe(false);
    expect(world.isBodyCorrectionEnabled("b")).toBe(true);
    // Grabbing is external to the component, so the pair is left alone.
    expect(() => world.step(DELTA_TIME)).not.toThrow();
  });
});
