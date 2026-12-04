import { describe, expect, it } from "vitest";
import { PhysicsWorld } from "./PhysicsWorld";
import { Particle } from "./Particle";
import { Vector3 } from "./math/Vector3";
import { PhysicsDiagnostics } from "./diagnostics/PhysicsDiagnostics";

/** A ball the size of the Moon at ten kilometres to the unit. */
const MOON = 173.74;

function ballWorld(radiusAt: (x: number, y: number, z: number) => number) {
  const world = new PhysicsWorld();
  world.floorCollisionEnabled = true;
  world.roundWorld = { centre: new Vector3(0, 0, 0), radiusAt };
  return world;
}

/** A smooth ball of one radius, the simplest round ground there is. */
function smoothBall(radius = MOON) {
  return ballWorld(() => radius);
}

/** A point on the ball, `up` units out from the surface. */
function pointOn(
  latitude: number,
  longitude: number,
  up = 0,
  radius = MOON,
): Vector3 {
  const lat = (latitude * Math.PI) / 180;
  const lon = (longitude * Math.PI) / 180;
  const out = radius + up;

  return new Vector3(
    out * Math.cos(lat) * Math.sin(lon),
    out * Math.sin(lat),
    out * Math.cos(lat) * Math.cos(lon),
  );
}

describe("a world that is a ball", () => {
  it("pulls a particle toward the centre, not toward -y", () => {
    // Standing on the equator on the far side of the ball, "down" is +x.
    // A flat world would have dropped this particle along -y, straight past
    // the ground it is supposed to land on.
    const world = smoothBall();
    const particle = new Particle(pointOn(0, -90, 20));
    world.addParticle(particle);

    world.step(1 / 60);

    expect(particle.velocity.x).toBeGreaterThan(0);
    expect(Math.abs(particle.velocity.y)).toBeLessThan(1e-9);
    expect(Math.abs(particle.velocity.z)).toBeLessThan(1e-9);
  });

  it("catches a particle at the surface wherever it falls", () => {
    for (const [latitude, longitude] of [
      [0, 0], [0, 90], [0, 180], [0, -90], [90, 0], [-90, 0], [37, 127],
    ]) {
      const world = smoothBall();
      const particle = new Particle(pointOn(latitude, longitude, 5));
      world.addParticle(particle);

      for (let step = 0; step < 300; step++) world.step(1 / 60);

      expect(particle.position.length(), `${latitude},${longitude}`)
        .toBeCloseTo(MOON, 6);
    }
  });

  it("does not slide a particle sideways while it sits on smooth ground", () => {
    // The thing that would give a round world away as a fake: gravity that
    // points the wrong way puts a tangential component on a resting body and
    // it creeps. On a smooth ball nothing should move at all.
    const world = smoothBall();
    const start = pointOn(37, 127);
    const particle = new Particle(start.clone());
    world.addParticle(particle);

    for (let step = 0; step < 600; step++) world.step(1 / 60);

    const moved = particle.position.clone().sub(start).length();

    expect(moved).toBeLessThan(1e-6);
  });

  it("rests a particle on a slope, exactly as the flat floor does", () => {
    // Contact here is a purely normal projection: the ground pushes straight
    // out and gravity pulls straight in, so there is nothing tangential left
    // to start a lone particle moving. The flat floor behaves the same way -
    // a particle put down on `floorField = x` stays where it was put. What
    // rolls a jelly into a crater is its being made of many particles, which
    // the high side holds up and the low side does not, tipping the body.
    //
    // This is pinned down because it is the thing that would look like a bug
    // in the round world and is not one.
    const world = ballWorld((x, _y, z) => MOON + Math.atan2(x, z) * 2);
    world.floorFriction = 0;

    // Dropped from above, not placed inside the ground: a particle that
    // starts below the surface is thrown out of it at the penetration depth
    // over one step, which is a launch rather than a landing. The flat floor
    // tests drop from above for the same reason.
    const start = pointOn(0, 20, 5);
    const particle = new Particle(start.clone());
    world.addParticle(particle);

    for (let step = 0; step < 600; step++) world.step(1 / 60);

    const longitudeOf = (p: Vector3) => Math.atan2(p.x, p.z);

    // It fell straight down and stayed on the meridian it was dropped on.
    expect(longitudeOf(particle.position))
      .toBeCloseTo(longitudeOf(start), 9);
    // Resting on the sloping ground, which is higher here than the base.
    expect(particle.position.length())
      .toBeCloseTo(MOON + (20 * Math.PI / 180) * 2, 6);
  });

  it("is the flat floor again on a ball big enough to look flat", () => {
    // A ball of a million units curves by far less than a particle's width
    // over a step, so the round code path has to agree with the flat one
    // here. If it does not, the difference is the round maths, not the shape.
    const huge = 1_000_000;
    const friction = 0.45;

    const flat = new PhysicsWorld();
    flat.floorCollisionEnabled = true;
    flat.floorFriction = friction;
    const onFlat = new Particle(new Vector3(0, 0, 0));
    onFlat.velocity.set(1, 0, 0);
    flat.addParticle(onFlat);

    const round = smoothBall(huge);
    round.floorFriction = friction;
    const onRound = new Particle(new Vector3(0, huge, 0));
    onRound.velocity.set(1, 0, 0);
    round.addParticle(onRound);

    for (let step = 0; step < 30; step++) {
      flat.step(1 / 60);
      round.step(1 / 60);
    }

    // Friction bit, and it bit by the same amount. Seven digits rather than
    // more because the round path adds and subtracts a centre a million units
    // out, and float64 only resolves that to about a ten-billionth.
    expect(onFlat.velocity.x).toBeLessThan(1);
    expect(onRound.velocity.x).toBeCloseTo(onFlat.velocity.x, 7);
    expect(onRound.position.x).toBeCloseTo(onFlat.position.x, 7);
    expect(onRound.position.length() - huge).toBeCloseTo(onFlat.position.y, 7);
  });

  it("comes back to where it started after going right round", () => {
    // The point of the whole exercise. Walk one way on a flat floor and you
    // reach an edge; walk one way on a ball and you arrive back.
    const world = smoothBall();
    world.floorFriction = 0;

    const start = pointOn(0, 0);
    const particle = new Particle(start.clone());
    // Due east along the equator. A lap is 2 * pi * 173.74 = 1,091 units.
    particle.velocity.set(4, 0, 0);
    world.addParticle(particle);

    const lap = 2 * Math.PI * MOON;
    // A third again, so the lap is certainly finished. A forward integrator
    // does not keep the period exactly, and how near it passes the start is
    // the question here, not when it gets there.
    const steps = Math.round((lap * 1.35 / 4) * 60);

    let furthest = 0;
    let nearestAfterLeaving = Infinity;

    for (let step = 0; step < steps; step++) {
      world.step(1 / 60);

      const away = particle.position.clone().sub(start).length();

      furthest = Math.max(furthest, away);

      // Only once it is properly gone does coming near again mean a lap.
      if (furthest > MOON) {
        nearestAfterLeaving = Math.min(nearestAfterLeaving, away);
      }
    }

    // It really did go round the far side rather than wobble about the start:
    // the far side of this ball is 2 * 173.74 away.
    expect(furthest).toBeGreaterThan(MOON * 1.9);

    // And it came back to the start, not to somewhere else.
    expect(nearestAfterLeaving).toBeLessThan(MOON * 0.02);

    // Never left the ground on the way round.
    expect(particle.position.length()).toBeCloseTo(MOON, 3);
  });

  it("keeps a body's gravity the same across all of its particles", () => {
    // One direction per body, taken at its centre of mass. Were it taken per
    // particle, the two ends of this body would be pulled toward each other
    // as well as down, which is a tidal torque the correction assumes away.
    const world = smoothBall();
    const left = new Particle(pointOn(0, -2, 10));
    const right = new Particle(pointOn(0, 2, 10));
    world.addParticle(left);
    world.addParticle(right);
    world.addBody("one", [left, right]);

    world.step(1 / 60);

    const a = left.velocity.clone().normalize();
    const b = right.velocity.clone().normalize();

    expect(a.dot(b)).toBeCloseTo(1, 12);
  });
});

describe("the angular momentum correction on a ball", () => {
  /** A square of four particles lying on the ground at a latitude. */
  function flatBody(world: PhysicsWorld, latitude: number, longitude: number) {
    const centre = pointOn(latitude, longitude);
    const out = centre.clone().normalize();
    // Two directions across the ground there.
    const east = new Vector3(0, 1, 0).cross(out).normalize();
    const north = out.clone().cross(east).normalize();

    const particles = [
      [-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5],
    ].map(([a, b]) => new Particle(
      centre.clone()
        .add(east.clone().multiplyScalar(a))
        .add(north.clone().multiplyScalar(b)),
    ));

    for (const particle of particles) world.addParticle(particle);
    world.addBody("body", particles);

    return { particles, out };
  }

  it("takes the spin about the body's own up, not about +y", () => {
    const world = smoothBall();
    world.angularMomentumCorrectionEnabled = true;

    // At this latitude "up" is nowhere near +y, so a correction that assumed
    // +y would be cancelling the wrong component.
    const { particles, out } = flatBody(world, 20, 95);

    // Spin the body about its own up.
    for (const particle of particles) {
      const arm = particle.position.clone()
        .sub(PhysicsDiagnostics.calculateCenterOfMass(particles));
      particle.velocity.copy(out.clone().cross(arm)).multiplyScalar(2);
    }

    const before = PhysicsDiagnostics
      .calculateAngularMomentum(particles).dot(out);

    expect(Math.abs(before)).toBeGreaterThan(0.1);

    for (let step = 0; step < 60; step++) world.step(1 / 60);

    const after = PhysicsDiagnostics
      .calculateAngularMomentum(particles).dot(out);

    // The correction holds the spin the body started the step with: it is not
    // a brake, so the spin survives.
    expect(after).toBeCloseTo(before, 3);
  });

  it("does not spin a body that was set down without spin", () => {
    // The behaviour the correction exists for, checked where up is tilted.
    const world = smoothBall();
    world.angularMomentumCorrectionEnabled = true;
    world.floorFriction = 0.45;

    const { particles, out } = flatBody(world, 20, 95);

    for (let step = 0; step < 240; step++) world.step(1 / 60);

    const spin = PhysicsDiagnostics
      .calculateAngularMomentum(particles).dot(out);

    expect(Math.abs(spin)).toBeLessThan(1e-6);
  });
});
