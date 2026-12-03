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

it("holds a dragged jelly still when the view catches up with it", () => {
  // The camera follows this client's jelly into the next room, which moves
  // the point a still pointer lands on. Without taking that step back out,
  // the jelly being held would be yanked a room's width.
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

  const sent: { x: number; z: number }[] = [];
  const interaction = new PointerInteraction(
    camera, canvas as unknown as HTMLElement, [mesh],
    () => ({ particles: [particle], weights: [1] }), world, () => {},
    {
      begin: () => true,
      move: (point) => void sent.push({ x: point.x, z: point.z }),
      end: () => {},
    },
  );

  const at = (clientX: number, type: string, pointerId = 7) =>
    canvas.dispatchEvent(Object.assign(new Event(type), {
      button: 0, pointerId, clientX, clientY: 50,
    }));

  try {
    at(50, "pointerdown");
    at(50, "pointermove");
    const held = sent[sent.length - 1];

    // The view steps a room over, the pointer does not move.
    const step = 16;
    camera.position.x += step;
    camera.updateMatrixWorld();
    interaction.shiftView(step, 0);
    at(50, "pointermove");

    expect(sent[sent.length - 1].x).toBeCloseTo(held.x, 6);

    // And the drag still works afterwards: moving the pointer moves it.
    at(70, "pointermove");
    expect(sent[sent.length - 1].x).toBeGreaterThan(held.x);
  } finally {
    interaction.dispose();
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});

it("forgets a view step once the next grab begins", () => {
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

  const sent: number[] = [];
  const interaction = new PointerInteraction(
    camera, canvas as unknown as HTMLElement, [mesh],
    () => ({ particles: [particle], weights: [1] }), world, () => {},
    { begin: () => true, move: (point) => void sent.push(point.x), end: () => {} },
  );

  const at = (type: string) => canvas.dispatchEvent(Object.assign(new Event(type), {
    button: 0, pointerId: 7, clientX: 50, clientY: 50,
  }));

  try {
    at("pointerdown");
    at("pointermove");
    const first = sent[sent.length - 1];

    interaction.shiftView(16, 0);
    at("pointerup");

    // A new grab is a new hold on the jelly: the old step is not still
    // being taken out of where the pointer is pointing.
    at("pointerdown");
    at("pointermove");

    expect(sent[sent.length - 1]).toBeCloseTo(first, 6);
  } finally {
    interaction.dispose();
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});
