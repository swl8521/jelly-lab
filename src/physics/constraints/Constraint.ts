import type { Particle } from "../Particle";

export interface Constraint {
  beginStep(): void;
  solve(deltaTime: number): void;
  containsParticle(particle: Particle): boolean;
}
