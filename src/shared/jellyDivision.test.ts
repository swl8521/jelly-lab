import { describe, expect, it } from "vitest";
import { SharedWorld, isSharedSnapshot } from "./SharedWorld";
import type { SimulationSession } from "../engine/SimulationSession";
import type { JellyGrowth } from "../physics/JellyGrowth";
import type { JellyBody } from "../physics/createDemoSimulation";
import { Tetrahedron } from "../physics/math/Tetrahedron";
import { PhysicsDiagnostics } from "../physics/diagnostics/PhysicsDiagnostics";

function setup() {
  const world = new SharedWorld({ random: () => 0 });
  world.addJelly("mine");
  const internal = world as unknown as {
    session: SimulationSession;
    growth: JellyGrowth;
    grabs: Map<string, { bodyId: string }>;
  };
  const parent = internal.session.simulation.bodies[0];
  return {world,...internal, parent};
}
function makeFull(growth: JellyGrowth, body: JellyBody) {
  const points = body.lattice.getParticles();
  const c = points[0].position.clone().multiplyScalar(0);
  for (const p of points) c.add(p.position);
  c.multiplyScalar(1/points.length);
  const factor = 2/growth.scaleOf(body.bodyId);
  for (const p of points) {p.position.sub(c).multiplyScalar(factor).add(c);p.previousPosition.copy(p.position);p.predictedPosition.copy(p.position);}
  growth.rebase(body.bodyId,2);
}
function volume(body: JellyBody) {
  return body.constraints.volume.reduce((sum, t) => sum+Math.abs(Tetrahedron.calculateSignedVolume(t.particleA.position, t.particleB.position, t.particleC.position, t.particleD.position)),0);
}
describe("shared jelly division",() => {
  it("creates two separated, owned children with conserved volume, rest volume, mass and momentum",() => {
    const {world, growth, session, parent}=setup();
    makeFull(growth, parent);
    world.setColor("mine",0x123456);
    for (const p of parent.lattice.getParticles()) p.velocity.set(.2,.1,-.3);
    const before = volume(parent);
    const rest = parent.constraints.volume.reduce((s, t) => s+Math.abs(t.restVolume),0);
    world.advance(0);
    const snapshot = world.snapshot();
    const bodies = session.simulation.bodies;
    expect(snapshot.bodies).toHaveLength(2);
    expect(snapshot.bodies.every(b => b.owner === world.ownerNumber("mine") && b.color === 0x123456)).toBe(true);
    expect(snapshot.bodies.every(b => Math.abs(b.scale-Math.cbrt(4))<1e-10 && b.fed === 0)).toBe(true);
    expect(bodies.reduce((s, b) => s+volume(b),0)).toBeCloseTo(before,10);
    expect(bodies.reduce((s, b) => s+b.constraints.volume.reduce((v, t) => v+Math.abs(t.restVolume),0),0)).toBeCloseTo(rest,10);
    const particles = bodies.flatMap(b => [...b.lattice.getParticles()]);
    expect(particles.reduce((s, p) => s+1/p.inverseMass,0)).toBeCloseTo(64,10);
    expect(particles.reduce((s, p) => s+p.velocity.x/p.inverseMass,0)).toBeCloseTo(64*.2,10);
    const boxes = bodies.map(b => {
      const p = b.lattice.getParticles();
      return {minX: Math.min(...p.map(p => p.position.x)), maxX: Math.max(...p.map(p => p.position.x)), minZ: Math.min(...p.map(p => p.position.z)), maxZ: Math.max(...p.map(p => p.position.z))};
    });
    expect(boxes[0].maxX<boxes[1].minX || boxes[0].maxZ<boxes[1].minZ).toBe(true);
    expect(isSharedSnapshot(snapshot)).toBe(true);
    expect(world.addJelly("mine")).toBeNull(); // Division is not an unlimited manual-add loophole.
  });
  it("waits at room capacity, splits when a place opens, and releases an old hold",() => {
    const {world, growth, parent}=setup();
    const capacity = world.bounds.roomCapacity;
    // Full but for the one that is about to split in two.
    for (let i = 0;i<capacity-1;i++) world.addJelly(`other-${i}`);
    makeFull(growth, parent);
    const point = parent.lattice.getParticles()[0].position;
    world.beginGrab("mine", point);
    world.advance(0);
    expect(world.countOwnedBy("mine")).toBe(1);
    expect(world.jellyCount).toBe(capacity);
    world.removeJellies(`other-${capacity-2}`);
    world.advance(0);
    expect(world.countOwnedBy("mine")).toBe(2);
    expect(world.jellyCount).toBe(capacity);
    expect(world.endGrab("mine")).toBe(false);
  });
  it("allows either offspring to be dragged, paints and pushes both, then removes both",() => {
    const {world, growth, session, parent, grabs}=setup();
    makeFull(growth, parent);
    world.advance(0);
    const children = session.simulation.bodies;
    for (const child of children) {
      const point = child.lattice.getParticles()[0].position;
      expect(world.beginGrab("mine", point)).toBe(true);
      expect(grabs.get("mine")?.bodyId).toBe(child.bodyId);
      world.endGrab("mine");
    }
    expect(world.beginGrab("stranger", children[0].lattice.getParticles()[0].position)).toBe(false);
    world.push("mine",1,0);
    expect(children.every(b => b.lattice.getParticles().every(p => p.velocity.x>0))).toBe(true);
    world.setColor("mine",0xaabbcc);
    expect(world.snapshot().bodies.every(b => b.color === 0xaabbcc)).toBe(true);
    expect(world.removeJellies("mine")).toBe(2);
    expect(world.snapshot().bodies).toHaveLength(0);
  });
  it("does not divide below applied 2x or immediately divide a child again",() => {
    const {world, growth, parent}=setup();
    growth.rebase(parent.bodyId,1.99);
    world.advance(0);
    expect(world.jellyCount).toBe(1);
    makeFull(growth, parent);
    world.advance(0);
    world.advance(0);
    expect(world.jellyCount).toBe(2);
  });
  it("lets an offspring grow and divide again without changing another offspring",() => {
    const {world, growth, session, parent}=setup();
    makeFull(growth, parent);
    world.advance(0);
    const sibling = session.simulation.bodies[1];
    const before = volume(sibling);
    makeFull(growth, parent);
    world.advance(0);
    expect(world.countOwnedBy("mine")).toBe(3);
    expect(volume(sibling)).toBeCloseTo(before,10);
    expect(world.snapshot().bodies.every(b => b.scale<2)).toBe(true);
  });
  it("keeps offspring finite and upright through landing after division near a wall",() => {
    const {world, growth, session, parent}=setup();
    for (const p of parent.lattice.getParticles()) p.position.x += 4;
    makeFull(growth, parent);
    world.advance(0);
    for (const b of session.simulation.bodies) for (const p of b.lattice.getParticles()) {
      expect(Math.abs(p.position.x)).toBeLessThan(world.bounds.halfExtent);
      expect(Math.abs(p.position.z)).toBeLessThan(world.bounds.halfExtent);
    }
    for (let i = 0;i<180;i++) world.advance(1/60);
    expect(isSharedSnapshot(world.snapshot())).toBe(true);
    for (const b of session.simulation.bodies) {
      const errors = PhysicsDiagnostics.calculateVolumeConstraintErrors(b.constraints.volume);
      expect(errors.invertedTetrahedronCount).toBe(0);
      expect(errors.averageRelativeVolumeError).toBeLessThan(.15);
    }
  });
  it("does not release a different offspring that is currently held",() => {
    const {world, growth, session, parent, grabs}=setup();
    makeFull(growth, parent);
    world.advance(0);
    const sibling = session.simulation.bodies[1];
    world.beginGrab("mine", sibling.lattice.getParticles()[0].position);
    expect(grabs.get("mine")?.bodyId).toBe(sibling.bodyId);
    makeFull(growth, parent);
    world.advance(0);
    expect(world.countOwnedBy("mine")).toBe(3);
    expect(grabs.get("mine")?.bodyId).toBe(sibling.bodyId);
  });
});
