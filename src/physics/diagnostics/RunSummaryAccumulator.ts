import type { PhysicsWorld } from "../PhysicsWorld";
import { PhysicsDiagnostics } from "./PhysicsDiagnostics";
import { GrabConstraint } from "../constraints/GrabConstraint";
import type { RunMetadata } from "./RunMetadata";

/** Same thresholds the headless baseline measurement uses, so numbers stay comparable. */
export const SETTLE_KINETIC_ENERGY = 1e-6;
export const RECENT_WINDOW_SECONDS = 5;

/**
 * Aggregated over every physics step, unlike the 4 Hz display samples and CSV rows.
 * `fromStep`/`fromTime` say where the aggregation began, because collection starts
 * when diagnostics are turned on rather than at the beginning of the run.
 */
export interface RunSummary {
  metadata: RunMetadata;
  fromStep: number;
  fromTime: number;
  toStep: number;
  toTime: number;
  stepCount: number;
  maxKineticEnergy: number;
  maxAbsAngularMomentumY: number;
  maxConstraintError: number;
  maxAverageRelativeVolumeError: number;
  maxRelativeVolumeError: number;
  maxInvertedTetrahedronCount: number;
  minHeight: number;
  /** Highest kinetic energy within the last RECENT_WINDOW_SECONDS of aggregation. */
  recentMaxKineticEnergy: number;
  /**
   * When motion last fell below the settle threshold and stayed there, or null while still
   * moving. Equals `fromTime` when the aggregated range never exceeded the threshold.
   */
  settledFromTime: number | null;
  /** Whether a grab was pulling the jelly during any aggregated step. */
  grabbed: boolean;
  /** Friction at the last aggregated step; `frictionChanged` warns that it was not constant. */
  floorFriction: number;
  frictionChanged: boolean;
}

/** Collects exact per-step maxima; never advances or corrects the simulation. */
export class RunSummaryAccumulator {
  private metadata: RunMetadata | null = null;
  private fromStep = 0;
  private fromTime = 0;
  private toStep = 0;
  private toTime = 0;
  private stepCount = 0;
  private maxKineticEnergy = 0;
  private maxAbsAngularMomentumY = 0;
  private maxConstraintError = 0;
  private maxAverageRelativeVolumeError = 0;
  private maxRelativeVolumeError = 0;
  private maxInvertedTetrahedronCount = 0;
  private minHeight = Infinity;
  private grabbed = false;
  private floorFriction = 0;
  private frictionChanged = false;
  private unsettledTime: number | null = null;
  private settled = true;
  private readonly recent: { time: number; kineticEnergy: number }[] = [];

  reset(): void {
    this.metadata = null;
    this.stepCount = 0;
    this.maxKineticEnergy = 0;
    this.maxAbsAngularMomentumY = 0;
    this.maxConstraintError = 0;
    this.maxAverageRelativeVolumeError = 0;
    this.maxRelativeVolumeError = 0;
    this.maxInvertedTetrahedronCount = 0;
    this.minHeight = Infinity;
    this.grabbed = false;
    this.floorFriction = 0;
    this.frictionChanged = false;
    this.unsettledTime = null;
    this.settled = true;
    this.recent.length = 0;
  }

  recordStep(world: PhysicsWorld, step: number, time: number, metadata: RunMetadata): void {
    const constraints = world.getConstraints();
    const snapshot = PhysicsDiagnostics.capture(world.getParticles(), constraints);
    if (this.stepCount === 0) {
      this.fromStep = step;
      this.fromTime = time;
    } else if (world.floorFriction !== this.floorFriction) {
      this.frictionChanged = true;
    }
    this.floorFriction = world.floorFriction;
    this.stepCount++;
    this.toStep = step;
    this.toTime = time;
    this.metadata = { ...metadata };

    this.maxKineticEnergy = Math.max(this.maxKineticEnergy, snapshot.kineticEnergy);
    this.maxAbsAngularMomentumY =
      Math.max(this.maxAbsAngularMomentumY, Math.abs(snapshot.angularMomentum.y));
    this.maxConstraintError = Math.max(this.maxConstraintError, snapshot.maxConstraintError);
    this.maxAverageRelativeVolumeError =
      Math.max(this.maxAverageRelativeVolumeError, snapshot.averageRelativeVolumeError);
    this.maxRelativeVolumeError =
      Math.max(this.maxRelativeVolumeError, snapshot.maxRelativeVolumeError);
    this.maxInvertedTetrahedronCount =
      Math.max(this.maxInvertedTetrahedronCount, snapshot.invertedTetrahedronCount);
    for (const particle of world.getParticles()) {
      this.minHeight = Math.min(this.minHeight, particle.position.y);
    }
    if (constraints.some((constraint) => constraint instanceof GrabConstraint)) this.grabbed = true;

    // Settling is only claimed once motion has stayed below the threshold since unsettledTime.
    if (snapshot.kineticEnergy > SETTLE_KINETIC_ENERGY) {
      this.unsettledTime = time;
      this.settled = false;
    } else {
      this.settled = true;
    }

    this.recent.push({ time, kineticEnergy: snapshot.kineticEnergy });
    while (this.recent.length > 1 && time - this.recent[0].time > RECENT_WINDOW_SECONDS) {
      this.recent.shift();
    }
  }

  summarize(): RunSummary | null {
    if (this.metadata === null) return null;
    // A detached copy, so saving a comparison slot is unaffected by later steps or a reset.
    return {
      metadata: { ...this.metadata },
      fromStep: this.fromStep,
      fromTime: this.fromTime,
      toStep: this.toStep,
      toTime: this.toTime,
      stepCount: this.stepCount,
      maxKineticEnergy: this.maxKineticEnergy,
      maxAbsAngularMomentumY: this.maxAbsAngularMomentumY,
      maxConstraintError: this.maxConstraintError,
      maxAverageRelativeVolumeError: this.maxAverageRelativeVolumeError,
      maxRelativeVolumeError: this.maxRelativeVolumeError,
      maxInvertedTetrahedronCount: this.maxInvertedTetrahedronCount,
      minHeight: this.minHeight,
      recentMaxKineticEnergy: this.recent.reduce(
        (max, entry) => Math.max(max, entry.kineticEnergy), 0,
      ),
      // Never moved: settled for the whole aggregation. Still moving: no settle time yet.
      settledFromTime: !this.settled ? null : (this.unsettledTime ?? this.fromTime),
      grabbed: this.grabbed,
      floorFriction: this.floorFriction,
      frictionChanged: this.frictionChanged,
    };
  }
}
