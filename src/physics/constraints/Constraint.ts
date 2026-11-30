import type { Particle } from "../Particle";

export interface Constraint {
  solve(): void;
  containsParticle(particle: Particle): boolean;
}