import { describe, expect, it } from "vitest";
import { GRAB_REACH, holdBinding } from "./grabHold";
import { ParticleLattice } from "../physics/ParticleLattice";
import { Particle } from "../physics/Particle";
import { Vector3 } from "../physics/math/Vector3";

const lattice = () => new ParticleLattice(4, 1, new Vector3());

describe("holdBinding", () => {
  it("shares a pull out instead of pinning one particle", () => {
    const particles = lattice().getParticles();
    const held = particles[0];

    const binding = holdBinding(particles, held);

    expect(binding).not.toBeNull();
    expect(binding!.particles.length).toBeGreaterThan(1);
    expect(binding!.particles).toContain(held);
  });

  it("leaves the held particle with the largest share, but not all of it", () => {
    const particles = lattice().getParticles();
    // A corner is the worst case: half its neighbours are not there.
    const held = particles[0];

    const binding = holdBinding(particles, held)!;
    const total = binding.weights.reduce((sum, weight) => sum + weight, 0);
    const share = binding.weights[binding.particles.indexOf(held)] / total;

    expect(share).toBe(Math.max(...binding.weights) / total);
    expect(share).toBeLessThan(0.7);
  });

  it("reaches the same part of a jelly whatever size it is", () => {
    const small = new ParticleLattice(4, 1, new Vector3()).getParticles();
    const large = new ParticleLattice(4, 3, new Vector3()).getParticles();

    const held = holdBinding(small, small[0])!;
    const grown = holdBinding(large, large[0])!;

    expect(grown.particles.length).toBe(held.particles.length);
  });

  it("falls off to nothing at the edge of its reach", () => {
    const particles = lattice().getParticles();
    const held = particles[0];
    const spacing = 1 / 3;

    const binding = holdBinding(particles, held)!;

    for (let i = 0; i < binding.particles.length; i++) {
      const particle = binding.particles[i];
      const away = Math.hypot(
        particle.position.x - held.position.x,
        particle.position.y - held.position.y,
        particle.position.z - held.position.z,
      );
      expect(away).toBeLessThan(spacing * GRAB_REACH + 1e-9);
      expect(binding.weights[i]).toBeGreaterThan(0);
    }
  });

  it("holds a lone particle on its own", () => {
    const only = new Particle(new Vector3(0, 1, 0));

    const binding = holdBinding([only], only)!;

    expect(binding.particles).toEqual([only]);
    expect(binding.weights).toEqual([1]);
  });

  it("refuses a particle that is not part of the body", () => {
    const particles = lattice().getParticles();
    const stranger = new Particle(new Vector3(9, 9, 9));

    expect(holdBinding(particles, stranger)).toBeNull();
  });
});
