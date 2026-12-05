import { describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { createWorldBounds } from "../physics/WorldBounds";

/** A room with a clock the test winds itself. */
function roomAt(clock: { ms: number }): SharedWorld {
  return new SharedWorld({
    bounds: createWorldBounds(400, { cellCapacity: 4 }),
    random: () => 0.5,
    now: () => clock.ms,
  });
}

/** How fast this body is travelling along the floor. */
function speedOf(world: SharedWorld, bodyId: string): number {
  const internal = world as unknown as {
    session: { simulation: { bodies: { bodyId: string; lattice: { getParticles(): { velocity: { x: number; y: number; z: number } }[] } }[] } };
  };
  const body = internal.session.simulation.bodies.find((one) => one.bodyId === bodyId);
  if (!body) return 0;

  return Math.max(...body.lattice.getParticles()
    .map((particle) => Math.hypot(particle.velocity.x, particle.velocity.z)));
}

/** How fast this body is going up. */
function riseOf(world: SharedWorld, bodyId: string): number {
  const internal = world as unknown as {
    session: { simulation: { bodies: {
      bodyId: string;
      lattice: { getParticles(): {
        position: { x: number; y: number; z: number };
        velocity: { x: number; y: number; z: number };
      }[] };
    }[] } };
  };
  const body = internal.session.simulation.bodies.find((one) => one.bodyId === bodyId);
  if (!body) return 0;

  // Away from the Moon's centre, which is the only "up" there is: +y is up
  // only where you happen to be standing on the north pole.
  return Math.max(...body.lattice.getParticles().map((particle) => {
    const at = particle.position;
    const far = Math.hypot(at.x, at.y, at.z) || 1;
    const speed = particle.velocity;

    return (speed.x * at.x + speed.y * at.y + speed.z * at.z) / far;
  }));
}

describe("the one jelly a client is moving", () => {
  it("is the jelly it was given, before it has chosen anything", () => {
    const clock = { ms: 1000 };
    const world = roomAt(clock);

    const mine = world.addJelly("mine");

    expect(world.chosenBody("mine")).toBe(mine);
  });

  it("is nothing for a client with no jelly", () => {
    const world = roomAt({ ms: 0 });

    expect(world.chosenBody("stranger")).toBeNull();
    expect(world.push("stranger", 1, 0)).toBe(false);
    expect(world.jump("stranger")).toBe(false);
  });

  it("is never a stranger's, however it is asked for", () => {
    const world = roomAt({ ms: 0 });
    const mine = world.addJelly("mine") ?? "";

    expect(world.choose("stranger", mine)).toBe(false);
    expect(world.chosenBody("stranger")).toBeNull();
  });

  it("is the only one a push moves", () => {
    const world = roomAt({ ms: 1000 });
    const mine = world.addJelly("mine") ?? "";
    world.addJelly("yours");

    world.push("mine", 1, 0);

    // Only the jelly this client is moving. A push that went to everything
    // it owned moved a crowd nobody could steer, and jellies shoving each
    // other awake is what a step costs.
    expect(speedOf(world, mine)).toBeGreaterThan(0);
    for (const body of world.snapshot().bodies) {
      if (body.id === mine) continue;
      expect(speedOf(world, body.id)).toBe(0);
    }
  });

  it("is whichever jelly the player took hold of", () => {
    const world = roomAt({ ms: 1000 });
    const mine = world.addJelly("mine") ?? "";
    const internal = world as unknown as {
      session: { simulation: { bodies: { bodyId: string; lattice: { getParticles(): { position: { x: number; y: number; z: number } }[] } }[] } };
    };
    const at = internal.session.simulation.bodies[0].lattice.getParticles()[0].position;

    expect(world.beginGrab("mine", { x: at.x, y: at.y, z: at.z })).toBe(true);

    // Taking hold of a jelly is how a player says which one they mean, so
    // no separate way of choosing one is needed.
    expect(world.chosenBody("mine")).toBe(mine);
  });
});

describe("jumping", () => {
  it("leaves the floor", () => {
    const world = roomAt({ ms: 0 });
    const mine = world.addJelly("mine") ?? "";
    for (let i = 0; i < 120; i++) world.advance(1 / 60);

    expect(world.jump("mine")).toBe(true);
    expect(riseOf(world, mine)).toBeGreaterThan(0);
  });

  it("is refused in the air, so nobody climbs the sky on a held key", () => {
    const world = roomAt({ ms: 0 });
    world.addJelly("mine");
    for (let i = 0; i < 120; i++) world.advance(1 / 60);

    expect(world.jump("mine")).toBe(true);
    for (let i = 0; i < 6; i++) world.advance(1 / 60);

    expect(world.jump("mine")).toBe(false);
  });

  it("comes back down", () => {
    const world = roomAt({ ms: 0 });
    const mine = world.addJelly("mine") ?? "";
    for (let i = 0; i < 120; i++) world.advance(1 / 60);

    world.jump("mine");
    for (let i = 0; i < 120; i++) world.advance(1 / 60);

    // Landed, and able to jump again.
    expect(world.jump("mine")).toBe(true);
    expect(mine).not.toBe("");
  }, 20000);
});
