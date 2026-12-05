import { expect, it, vi } from "vitest";
import * as THREE from "three";
import { Jelly } from "./Jelly";
import { ParticleLattice } from "../physics/ParticleLattice";
import { Vector3 } from "../physics/math/Vector3";
import { GrabConstraint } from "../physics/constraints/GrabConstraint";

it("avoids normal and bounds recalculation until the rendered shape changes", () => {
  const lattice = new ParticleLattice(4);
  const jelly = new Jelly(lattice);
  const geometry = jelly.mesh.geometry;
  const normals = vi.spyOn(geometry, "computeVertexNormals");
  const bounds = vi.spyOn(geometry, "computeBoundingSphere");
  const positions = geometry.attributes.position as THREE.BufferAttribute;
  const version = positions.version;
  try {
    for (let frame = 0; frame < 10; frame++) expect(jelly.update()).toBe(false);
    expect(normals).not.toHaveBeenCalled();
    expect(bounds).not.toHaveBeenCalled();
    expect(positions.version).toBe(version);
    for (const particle of lattice.getParticles()) particle.position.x += 0.25;
    expect(jelly.update()).toBe(true);
    expect(normals).toHaveBeenCalledTimes(1);
    expect(bounds).toHaveBeenCalledTimes(1);
    expect(positions.version).toBe(version + 1);
    expect(geometry.boundingBox!.min.x).toBeCloseTo(-0.25, 6);
    expect(jelly.update()).toBe(false);
  } finally {
    normals.mockRestore();
    bounds.mockRestore();
    jelly.dispose();
  }
});

it.each([false, true])("binds the actual rendered surface without snapping (deformed=%s)", (deformed) => {
  const lattice = new ParticleLattice(4);
  if (deformed) {
    for (const particle of lattice.getParticles()) {
      particle.position.x += 0.15 * particle.position.y * particle.position.y;
      particle.position.z += 0.12 * Math.sin(particle.position.x * 5);
      particle.predictedPosition.copy(particle.position);
    }
  }
  const jelly = new Jelly(lattice);
  try {
    jelly.mesh.updateMatrixWorld();
    const ray = new THREE.Raycaster(new THREE.Vector3(0.13, 0.12, 5), new THREE.Vector3(0, 0, -1));
    const hit = ray.intersectObject(jelly.mesh)[0];
    expect(hit).toBeDefined();
    const binding = jelly.createSurfaceBinding(hit)!;
    expect(binding.particles.length).toBeGreaterThan(1);
    expect(binding.weights.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(1, 12);
    const point = new Vector3();
    binding.particles.forEach((particle, i) => {
      point.add(particle.position.clone().multiplyScalar(binding.weights[i]));
    });
    expect(point.x).toBeCloseTo(hit.point.x, 6);
    expect(point.y).toBeCloseTo(hit.point.y, 6);
    expect(point.z).toBeCloseTo(hit.point.z, 6);
    const grab = new GrabConstraint(binding, point);
    grab.beginStep();
    grab.solve(1 / 60);
    for (const particle of lattice.getParticles()) {
      expect(particle.predictedPosition.clone().sub(particle.position).length()).toBeLessThan(1e-12);
    }
  } finally {
    jelly.dispose();
  }
});

it("draws itself as a ball without touching the body or the mesh it had", () => {
  // The option is a skin: the same lattice, the same vertices, the same
  // triangles - so colours, picking and the physics all carry over.
  const lattice = new ParticleLattice(4);
  const jelly = new Jelly(lattice);
  const geometry = jelly.mesh.geometry;
  const positions = geometry.attributes.position as THREE.BufferAttribute;
  const vertices = positions.count;
  const particles = lattice.getParticles().map(
    (particle) => ({ ...particle.position }),
  );

  expect(jelly.drawnAs).toBe("box");
  jelly.update();
  const asBox = Array.from(positions.array as ArrayLike<number>);

  expect(jelly.setShape("ball")).toBe(true);
  expect(jelly.drawnAs).toBe("ball");
  expect(jelly.mesh.geometry).toBe(geometry);
  expect(positions.count).toBe(vertices);

  // Round: every vertex the same distance from the middle of a lattice at
  // rest, which the box's corners were not.
  const away = [];
  for (let i = 0; i < positions.count; i++) {
    away.push(Math.hypot(positions.getX(i), positions.getY(i), positions.getZ(i)));
  }
  expect(Math.max(...away) - Math.min(...away)).toBeLessThan(1e-3);
  expect(Math.max(...away)).toBeCloseTo(0.5, 3);

  // The body never heard about it.
  lattice.getParticles().forEach((particle, at) => {
    expect(particle.position.x).toBe(particles[at].x);
    expect(particle.position.y).toBe(particles[at].y);
    expect(particle.position.z).toBe(particles[at].z);
  });

  // And back, exactly where it was.
  expect(jelly.setShape("box")).toBe(true);
  expect(jelly.setShape("box")).toBe(false);
  for (let i = 0; i < asBox.length; i++) {
    expect(positions.array[i]).toBeCloseTo(asBox[i], 6);
  }
});

it("squashes as a ball the way it squashes as a box", () => {
  // The ball is bound to the same lattice, so the body pressing down is
  // the body pressing down: the skin follows wherever the particles go.
  const lattice = new ParticleLattice(4);
  const jelly = new Jelly(lattice, undefined, "ball");
  const positions = jelly.mesh.geometry.attributes.position as THREE.BufferAttribute;

  jelly.update();
  const tall = positions.getY(0);

  for (const particle of lattice.getParticles()) particle.position.y *= 0.5;
  expect(jelly.update()).toBe(true);

  let highest = -Infinity;
  for (let i = 0; i < positions.count; i++) highest = Math.max(highest, positions.getY(i));

  expect(highest).toBeCloseTo(0.25, 6);
  expect(positions.getY(0)).toBeCloseTo(tall * 0.5, 6);
});
