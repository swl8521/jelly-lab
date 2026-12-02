import { createDemoSimulation } from "../physics/createDemoSimulation";

export interface SharedSnapshot {
  version: 1;
  epoch: number;
  sequence: number;
  step: number;
  simulationTime: number;
  stepMs: number;
  positions: number[];
}

/** One authoritative world, independent of client count and tab visibility. */
export class SharedWorld {
  private simulation = createDemoSimulation();
  private epoch = 0;
  private sequence = 0;
  private step = 0;
  private stepMs = 0;
  reset(): void {
    this.simulation = createDemoSimulation();
    this.epoch++;
    this.step = 0;
    this.stepMs = 0;
  }
  advance(seconds: number): void {
    this.simulation.timestep.update(seconds, (dt) => {
      const begin = performance.now();
      this.simulation.world.step(dt);
      this.stepMs = performance.now() - begin;
      this.step++;
    });
  }
  snapshot(): SharedSnapshot {
    return {
      version: 1, epoch: this.epoch, sequence: ++this.sequence, step: this.step,
      simulationTime: this.step / 60, stepMs: this.stepMs,
      positions: this.simulation.bodies[0].lattice.getParticles().flatMap((p) => [p.position.x, p.position.y, p.position.z]),
    };
  }
}

export function isSharedSnapshot(value: unknown): value is SharedSnapshot {
  if (!value || typeof value !== "object") return false;
  const s = value as SharedSnapshot;
  return s.version === 1 && [s.epoch, s.sequence, s.step].every((n) => Number.isSafeInteger(n) && n >= 0)
    && Number.isFinite(s.simulationTime) && Number.isFinite(s.stepMs)
    && Array.isArray(s.positions) && s.positions.length === 192
    && s.positions.every((n) => Number.isFinite(n) && Math.abs(n) < 1000);
}
