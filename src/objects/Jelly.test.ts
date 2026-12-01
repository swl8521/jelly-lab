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
