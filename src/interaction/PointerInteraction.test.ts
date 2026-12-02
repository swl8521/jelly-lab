import { expect, it, vi } from "vitest";
import * as THREE from "three";
import { PointerInteraction } from "./PointerInteraction";
import { Particle } from "../physics/Particle";
import { PhysicsWorld } from "../physics/PhysicsWorld";
import { Vector3 } from "../physics/math/Vector3";

it("releases pointer capture and grab constraints when paused, and can grab again after resume", () => {
  class CanvasTarget extends EventTarget {
    captured: number | null = null;
    getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 100 }; }
    setPointerCapture(id: number) { this.captured = id; }
    hasPointerCapture(id: number) { return this.captured === id; }
    releasePointerCapture() { this.captured = null; }
  }
  const canvas = new CanvasTarget();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.set(0, 0, 5);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  mesh.updateMatrixWorld();
  const world = new PhysicsWorld();
  const particle = new Particle(new Vector3());
  world.addParticle(particle, "jelly");
  const onGrab = vi.fn();
  const interaction = new PointerInteraction(
    camera, canvas as unknown as HTMLElement, [mesh], () => ({ particles: [particle], weights: [1] }), world, onGrab,
  );
  const press = () => canvas.dispatchEvent(Object.assign(new Event("pointerdown"), {
    button: 0, pointerId: 7, clientX: 50, clientY: 50,
  }));
  try {
    press();
    expect(world.constraintCount).toBe(1);
    expect(canvas.captured).toBe(7);
    interaction.setEnabled(false);
    expect(world.constraintCount).toBe(0);
    expect(canvas.captured).toBeNull();
    // The grabbed body is reported both ways, so only that body is affected.
    expect(onGrab.mock.calls).toEqual([[true, "jelly"], [false, "jelly"]]);
    press();
    expect(world.constraintCount).toBe(0);
    interaction.setEnabled(true);
    press();
    expect(world.constraintCount).toBe(1);
    interaction.dispose();
    expect(world.constraintCount).toBe(0);
    expect(canvas.captured).toBeNull();
    press();
    expect(world.constraintCount).toBe(0);
  } finally {
    interaction.dispose();
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});
