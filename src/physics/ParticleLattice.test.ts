import { describe, expect, it } from "vitest";
import { ParticleLattice } from "./ParticleLattice";
import { Vector3 } from "./math/Vector3";

describe("ParticleLattice", () => {
  describe("initialization", () => {
    it("should initialize with default values", () => {
      const lattice = new ParticleLattice();

      expect(lattice.resolution).toBe(4);
      expect(lattice.size).toBe(1);
      expect(lattice.spacing).toBeCloseTo(1 / 3);
    });

    it("should generate 64 particles by default", () => {
      const lattice = new ParticleLattice();

      expect(lattice.particleCount).toBe(64);
      expect(lattice.getParticles()).toHaveLength(64);
    });

    it("should support custom resolution", () => {
      const lattice = new ParticleLattice(5);

      expect(lattice.particleCount).toBe(125);
    });

    it("should calculate spacing correctly", () => {
      const lattice = new ParticleLattice(5, 2);

      expect(lattice.spacing).toBeCloseTo(0.5);
    });
  });

  describe("particle generation", () => {
    it("should generate particles within the expected bounds", () => {
      const lattice = new ParticleLattice();
      const particles = lattice.getParticles();

      for (const particle of particles) {
        expect(particle.position.x)
          .toBeGreaterThanOrEqual(-0.5);
        expect(particle.position.x)
          .toBeLessThanOrEqual(0.5);

        expect(particle.position.y)
          .toBeGreaterThanOrEqual(-0.5);
        expect(particle.position.y)
          .toBeLessThanOrEqual(0.5);

        expect(particle.position.z)
          .toBeGreaterThanOrEqual(-0.5);
        expect(particle.position.z)
          .toBeLessThanOrEqual(0.5);
      }
    });

    it("should generate particles around a custom center", () => {
      const lattice = new ParticleLattice(
        4,
        1,
        new Vector3(2, 3, 4),
      );

      const first = lattice.getParticle(0, 0, 0);
      const last = lattice.getParticle(3, 3, 3);

      expect(first.position.x).toBeCloseTo(1.5);
      expect(first.position.y).toBeCloseTo(2.5);
      expect(first.position.z).toBeCloseTo(3.5);

      expect(last.position.x).toBeCloseTo(2.5);
      expect(last.position.y).toBeCloseTo(3.5);
      expect(last.position.z).toBeCloseTo(4.5);
    });

    it("should maintain uniform spacing between neighbors", () => {
      const lattice = new ParticleLattice();

      const a = lattice.getParticle(0, 0, 0);
      const b = lattice.getParticle(1, 0, 0);
      const c = lattice.getParticle(0, 1, 0);
      const d = lattice.getParticle(0, 0, 1);

      for (const neighbor of [b, c, d]) {
        const distance = neighbor.position
          .clone()
          .sub(a.position)
          .length();

        expect(distance).toBeCloseTo(lattice.spacing);
      }
    });

    it("should assign mass to every particle", () => {
      const lattice = new ParticleLattice(
        4,
        1,
        new Vector3(),
        2,
      );

      for (const particle of lattice.getParticles()) {
        expect(particle.inverseMass).toBeCloseTo(0.5);
      }
    });

    it("should support fixed particles", () => {
      const lattice = new ParticleLattice(
        4,
        1,
        new Vector3(),
        0,
      );

      for (const particle of lattice.getParticles()) {
        expect(particle.isFixed).toBe(true);
      }
    });

    it("should create independent particles", () => {
      const lattice = new ParticleLattice();

      const a = lattice.getParticle(0, 0, 0);
      const b = lattice.getParticle(1, 0, 0);

      const originalPosition = b.position.clone();

      a.position.set(100, 100, 100);

      expect(a).not.toBe(b);
      expect(a.position).not.toBe(b.position);
      expect(b.position).toEqual(originalPosition);
    });
  });

  describe("index mapping", () => {
    it("should return the first particle index", () => {
      const lattice = new ParticleLattice(4);

      expect(lattice.getIndex(0, 0, 0)).toBe(0);
    });

    it("should return the last particle index", () => {
      const lattice = new ParticleLattice(4);

      expect(lattice.getIndex(3, 3, 3)).toBe(63);
    });

    it("should calculate indices for arbitrary coordinates", () => {
      const lattice = new ParticleLattice(4);

      expect(lattice.getIndex(1, 0, 0)).toBe(1);
      expect(lattice.getIndex(0, 1, 0)).toBe(4);
      expect(lattice.getIndex(0, 0, 1)).toBe(16);
      expect(lattice.getIndex(1, 2, 3)).toBe(57);
    });

    it("should retrieve the correct particle", () => {
      const lattice = new ParticleLattice(4);

      const particle = lattice.getParticle(1, 2, 3);

      expect(particle).toBe(lattice.getParticles()[57]);

      expect(particle.position.x).toBeCloseTo(-1 / 6);
      expect(particle.position.y).toBeCloseTo(1 / 6);
      expect(particle.position.z).toBeCloseTo(0.5);
    });
  });

  describe("validation", () => {
    it.each([0, 1, -1, 2.5, NaN, Infinity])(
      "should reject invalid resolution: %s",
      (resolution) => {
        expect(() => new ParticleLattice(resolution))
          .toThrow(
            "Resolution must be an integer greater than or equal to 2",
          );
      },
    );

    it.each([0, -1, NaN, Infinity])(
      "should reject invalid size: %s",
      (size) => {
        expect(() => new ParticleLattice(4, size))
          .toThrow(
            "Size must be a finite positive number",
          );
      },
    );

    it.each([
      [-1, 0, 0],
      [0, -1, 0],
      [0, 0, -1],
      [4, 0, 0],
      [0, 4, 0],
      [0, 0, 4],
      [1.5, 0, 0],
    ])(
      "should reject invalid coordinates: (%s, %s, %s)",
      (x, y, z) => {
        const lattice = new ParticleLattice(4);

        expect(() => lattice.getIndex(x, y, z))
          .toThrow("Lattice coordinates out of bounds");
      },
    );
  });
});