import { describe, it, expect } from "vitest";
import { Particle } from "./Particle";
import { Vector3 } from "./math/Vector3";

describe("Particle", () => {
  it("should initialize position", () => {
    const particle = new Particle(new Vector3(1, 2, 3));

    expect(particle.position).toEqual(new Vector3(1, 2, 3));
  });

  it("should initialize previous position", () => {
    const particle = new Particle(new Vector3(1, 2, 3));

    expect(particle.previousPosition).toEqual(particle.position);
  });

  it("should initialize predicted position", () => {
    const particle = new Particle(new Vector3(1, 2, 3));

    expect(particle.predictedPosition).toEqual(particle.position);
  });

  it("should initialize velocity to zero", () => {
    const particle = new Particle(new Vector3());

    expect(particle.velocity).toEqual(new Vector3());
  });

  it("should maintain independent position references", () => {
    const particle = new Particle(new Vector3(1, 2, 3));

    particle.position.x = 10;

    expect(particle.previousPosition.x).toBe(1);
    expect(particle.predictedPosition.x).toBe(1);

    particle.predictedPosition.y = 20;

    expect(particle.previousPosition.y).toBe(2);
    expect(particle.position.y).toBe(2);
  });

  it("should not share the input position reference", () => {
    const position = new Vector3(1, 2, 3);
    const particle = new Particle(position);

    position.x = 100;

    expect(particle.position.x).toBe(1);
    expect(particle.previousPosition.x).toBe(1);
    expect(particle.predictedPosition.x).toBe(1);
  });

  it("should initialize default inverse mass", () => {
    const particle = new Particle(new Vector3());

    expect(particle.inverseMass).toBe(1);
  });

  it("should calculate inverse mass", () => {
    const particle = new Particle(new Vector3(), 2);

    expect(particle.inverseMass).toBe(0.5);
  });

  it("should support fixed particles", () => {
    const particle = new Particle(new Vector3(), 0);

    expect(particle.inverseMass).toBe(0);
    expect(particle.isFixed).toBe(true);
  });

  it("should identify movable particles", () => {
    const particle = new Particle(new Vector3(), 1);

    expect(particle.isFixed).toBe(false);
  });

  it.each([-1, NaN, Infinity, -Infinity])(
    "should reject invalid mass: %s",
    (mass) => {
      expect(() => {
        new Particle(new Vector3(), mass);
      }).toThrow("Mass must be a finite non-negative number");
    },
  );
});