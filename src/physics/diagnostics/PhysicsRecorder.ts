import {
  PhysicsDiagnostics,
  type PhysicsSnapshot,
} from "./PhysicsDiagnostics";

import type { PhysicsWorld } from "../PhysicsWorld";

export interface PhysicsRecord {
  step: number;
  time: number;
  snapshot: PhysicsSnapshot;
}

export class PhysicsRecorder {
  private readonly records: PhysicsRecord[] = [];

  public readonly maxRecords: number;

  constructor(maxRecords: number = 1801) {
    if (
      !Number.isInteger(maxRecords) ||
      maxRecords < 1
    ) {
      throw new Error(
        "Max records must be a positive integer",
      );
    }

    this.maxRecords = maxRecords;
  }

  get recordCount(): number {
    return this.records.length;
  }

  get isFull(): boolean {
    return this.records.length >= this.maxRecords;
  }

  capture(
    world: PhysicsWorld,
    step: number,
    time: number,
  ): void {
    if (this.isFull) return;

    const snapshot = PhysicsDiagnostics.capture(
      world.getParticles(),
      world.getConstraints(),
    );

    this.records.push({
      step,
      time,
      snapshot,
    });
  }

  getRecords(): readonly PhysicsRecord[] {
    return this.records;
  }

  clear(): void {
    this.records.length = 0;
  }
}