import type { PhysicsWorld } from "../PhysicsWorld";
import { PhysicsDiagnostics } from "./PhysicsDiagnostics";
import type { PhysicsRecord } from "./PhysicsRecorder";
import type { RunMetadata } from "./RunMetadata";
import { GrabConstraint } from "../constraints/GrabConstraint";

/** World state at the moment of the sample, as opposed to the run's settings. */
interface SampledState {
  floorFriction: number;
  /**
   * True only when every body is being corrected. Grabbing one jelly turns off
   * that jelly's correction, which changes how the angularY column reads.
   */
  correctionEnabled: boolean;
  /** Whether a grab was pulling a jelly at this sample, an external torque. */
  grabActive: boolean;
  /** Live bonds between jellies, and their mean maturity (1 is fully merged). */
  bondCount: number;
  bondMaturity: number;
}

type LiveRecord = PhysicsRecord & SampledState & { metadata: RunMetadata };

/** Observes physics at most four times per second; never advances or corrects it. */
export class LiveDiagnostics {
  private enabled = false;
  private lastUpdate = -Infinity;
  private readonly records: LiveRecord[] = [];

  constructor(
    onUpdate: (record: PhysicsRecord | null) => void = () => {},
  ) {
    this.notify = onUpdate;
  }

  private readonly notify: (record: PhysicsRecord | null) => void;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.lastUpdate = -Infinity;
    if (!enabled) this.notify(null);
  }

  clear(): void {
    this.records.length = 0;
    this.lastUpdate = -Infinity;
    this.notify(null);
  }

  requestUpdate(): void { this.lastUpdate = -Infinity; }

  update(
    world: PhysicsWorld,
    step: number,
    time: number,
    nowMs: number,
    metadata: RunMetadata,
  ): void {
    if (!this.enabled || nowMs - this.lastUpdate < 250) return;
    this.lastUpdate = nowMs;
    const constraints = world.getConstraints();
    const snapshot = PhysicsDiagnostics.capture(world.getParticles(), constraints);
    // Metadata is copied per sample so later setting changes cannot rewrite this row.
    const record = {
      step, time, snapshot,
      floorFriction: world.floorFriction,
      correctionEnabled: world.correctionActiveForAllBodies,
      grabActive: constraints.some((constraint) => constraint instanceof GrabConstraint),
      bondCount: world.bondCount,
      bondMaturity: world.bondMaturity,
      metadata: { ...metadata },
    };
    if (this.records.at(-1)?.step !== step) {
      // Bounded history: approximately the latest five minutes at 4 Hz.
      if (this.records.length === 1200) this.records.shift();
      this.records.push(record);
    }
    this.notify(record);
  }

  toCSV(): string {
    const rows = this.records.map((
      {
        step, time, snapshot: s, floorFriction, correctionEnabled, grabActive,
        bondCount, bondMaturity, metadata: m,
      },
    ) => ({
      step, time, floorFriction, correctionEnabled, grabActive, bondCount, bondMaturity,
      kineticEnergy: s.kineticEnergy,
      angularX: s.angularMomentum.x, angularY: s.angularMomentum.y, angularZ: s.angularMomentum.z,
      centerX: s.centerOfMass.x, centerY: s.centerOfMass.y, centerZ: s.centerOfMass.z,
      averageConstraintError: s.averageConstraintError, maxConstraintError: s.maxConstraintError,
      averageRelativeVolumeError: s.averageRelativeVolumeError,
      maxRelativeVolumeError: s.maxRelativeVolumeError,
      invertedTetrahedronCount: s.invertedTetrahedronCount,
      formatVersion: m.formatVersion, runId: m.runId, experiment: m.experiment,
      manualInput: m.manualInput, preset: m.preset, jellyCount: m.jellyCount,
      complianceStructural: m.complianceStructural, complianceShear: m.complianceShear,
      complianceBending: m.complianceBending, complianceVolume: m.complianceVolume,
      playbackSpeed: m.playbackSpeed, fixedDeltaTime: m.fixedDeltaTime,
      solverIterations: m.solverIterations,
    }));
    if (rows.length === 0) return "";
    return [Object.keys(rows[0]).join(","), ...rows.map((row) => Object.values(row).join(","))].join("\n");
  }
}
