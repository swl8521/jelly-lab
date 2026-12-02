import { describe, expect, it } from "vitest";
import { PhysicsWorld } from "./PhysicsWorld";
import { Particle } from "./Particle";
import { Vector3 } from "./math/Vector3";
import { DistanceConstraint } from "./constraints/DistanceConstraint";
import { VolumeConstraint } from "./constraints/VolumeConstraint";
import { SimulationSession } from "../engine/SimulationSession";
import { PhysicsDiagnostics } from "./diagnostics/PhysicsDiagnostics";

describe("Constraint cache after topology changes", () => {
  it("solves replacement distance constraints even when counts stay the same", () => {
    const world = new PhysicsWorld(new Vector3());
    const a = new Particle(new Vector3(), 0);
    const b = new Particle(new Vector3(1, 0, 0));
    world.addBody("body", [a, b]);
    const old = new DistanceConstraint(a, b);
    world.addConstraint(old);
    world.step(1 / 60);
    world.removeConstraint(old);
    b.position.x = 2;
    world.addConstraint(new DistanceConstraint(a, b));
    b.position.x = 3;
    world.step(1 / 60);
    expect(b.position.x).toBeCloseTo(2, 12);
  });

  it("solves replacement volume constraints even when counts stay the same", () => {
    const world = new PhysicsWorld(new Vector3());
    const a = new Particle(new Vector3(), 0);
    const b = new Particle(new Vector3(1, 0, 0), 0);
    const c = new Particle(new Vector3(0, 1, 0), 0);
    const d = new Particle(new Vector3(0, 0, 1));
    world.addBody("body", [a, b, c, d]);
    const old = new VolumeConstraint(a, b, c, d);
    world.addConstraint(old);
    world.step(1 / 60);
    world.removeConstraint(old);
    d.position.z = 2;
    world.addConstraint(new VolumeConstraint(a, b, c, d));
    d.position.z = 3;
    world.step(1 / 60);
    expect(d.position.z).toBeCloseTo(2, 12);
  });

  it("does not reuse cached constraints after clear and reconstruction", () => {
    const world = new PhysicsWorld(new Vector3());
    const build = (restLength: number) => {
      const a = new Particle(new Vector3(), 0);
      const b = new Particle(new Vector3(restLength, 0, 0));
      world.addBody("body", [a, b]);
      world.addConstraint(new DistanceConstraint(a, b));
      return b;
    };
    const old = build(1);
    world.step(1 / 60);
    world.clear();
    const fresh = build(2);
    fresh.position.x = 3;
    world.step(1 / 60);
    expect(fresh.position.x).toBeCloseTo(2, 12);
    expect(old.position.x).toBe(1);
  });

  it("keeps a reused jelly slot's new lattice constrained after a paused delete/add", () => {
    const session = new SimulationSession();
    session.addJelly();
    session.advance(1 / 60);
    session.setPaused(true);
    const existing = session.simulation.bodies[0].lattice.getParticles();
    const before = existing.map((particle) => ({ position: particle.position.clone(), velocity: particle.velocity.clone() }));
    const oldBody = session.simulation.bodies[1];
    expect(session.removeJelly(1)).toBe(true);
    expect(session.addJelly()).toBe(true);
    expect(session.paused).toBe(true);
    expect(existing.map((particle) => ({ position: particle.position, velocity: particle.velocity }))).toEqual(before);
    const fresh = session.simulation.bodies[1];
    expect(fresh.bodyId).toBe(oldBody.bodyId);
    expect(fresh.lattice).not.toBe(oldBody.lattice);
    session.setPaused(false);
    for (let i = 0; i < 80; i++) session.advance(1 / 60);
    const volume = PhysicsDiagnostics.calculateVolumeConstraintErrors(fresh.constraints.volume);
    expect(volume.totalCurrentSignedVolume / volume.totalRestVolume).toBeGreaterThan(0.8);
    expect(volume.invertedTetrahedronCount).toBe(0);
  }, 15000);
});
