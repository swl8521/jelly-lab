import {
  addJellyBody, bondSettingsFor, createDemoSimulation, DEMO_FLOOR_FRICTION,
  DEMO_JELLY_CENTERS, demoBodyId, MAX_DEMO_JELLY_COUNT, type JellyBody,
} from "../physics/createDemoSimulation";
import { Vector3 } from "../physics/math/Vector3";
import {
  clampMaterial, materialOf, matchingPreset,
  type MaterialPreset, type MaterialSettings,
} from "../physics/materialPresets";
import { PhysicsDiagnostics } from "../physics/diagnostics/PhysicsDiagnostics";
import { createRunMetadata, type RunKind, type RunMetadata } from "../physics/diagnostics/RunMetadata";

export type PlaybackSpeed = 0.25 | 0.5 | 1;
export type ExperimentKind = "push" | "spin";

/** Physics lifecycle independent of rendering, so pause/reset can be verified headlessly. */
export class SimulationSession {
  simulation = createDemoSimulation();
  /** Jellies in the world. There is no jelly-to-jelly collision yet. */
  jellyCount = 1;
  preset: MaterialPreset = "standard";
  /** The compliance actually in use. Equals the preset's values until the user edits them. */
  material: MaterialSettings = materialOf("standard");
  paused = false;
  suspended = false;
  frictionEnabled = true;
  /** Body-to-body contact. Off makes the jellies pass through each other. */
  bodyCollisionEnabled = true;
  /** Bonds stick touching jellies together and mature toward a full merge. */
  bondingEnabled = false;
  /** Clay mode: keeps the pushed shape and rounds it out instead of springing back. */
  shapeRelaxationEnabled = false;
  /** How much of its shape relaxing clay refuses to forget, 0 to 1. */
  shapeMemory = 0;
  /** The strain clay holds its shape under, as a fraction of a link. */
  shapeYield = 0;
  /** How far clay may spread, as a ratio of the lengths it was built with. */
  shapeStretchMost = Infinity;
  playbackSpeed: PlaybackSpeed = 1;

  /** Wall time the last physics step took, for the shared room's snapshots. */
  lastStepMs = 0;

  /** Identifies one run so samples from different runs never merge in a CSV. */
  runId: string;
  runKind: RunKind = "free";
  manualInput = false;

  private readonly sessionId = Date.now().toString(36);
  private runSequence = 0;

  constructor() {
    this.runId = this.nextRunId();
  }

  private nextRunId(): string {
    this.runSequence++;
    return `${this.sessionId}-${this.runSequence}`;
  }

  /** Recorded once the user grabs the jelly, because the run is no longer unattended. */
  markManualInput(): void {
    this.manualInput = true;
  }

  /** True when the compliance no longer matches any preset. */
  get isCustomMaterial(): boolean {
    return matchingPreset(this.material) === null;
  }

  /**
   * Replaces the compliance with the user's own values and restarts, the same way a preset
   * change does. Values outside the tested range are clamped rather than rejected.
   */
  setMaterial(values: MaterialSettings): void {
    this.material = clampMaterial(values);
    this.reset(this.preset, this.material);
  }

  /** Leaves a custom material by restoring the preset's own values. */
  restorePreset(preset: MaterialPreset = this.preset): void {
    this.reset(preset, materialOf(preset));
  }

  /** Settings of the current run, copied into each diagnostic sample. */
  describeRun(): RunMetadata {
    return createRunMetadata({
      runId: this.runId,
      experiment: this.runKind,
      manualInput: this.manualInput,
      preset: this.isCustomMaterial ? "custom" : this.preset,
      jellyCount: this.jellyCount,
      material: { ...this.material },
      playbackSpeed: this.playbackSpeed,
      fixedDeltaTime: this.simulation.timestep.fixedDeltaTime,
      solverIterations: this.simulation.world.solverIterations,
    });
  }

  startExperiment(kind: ExperimentKind): boolean {
    if (this.paused || this.suspended) return false;
    if (kind !== "push" && kind !== "spin") throw new Error("Unsupported experiment");
    this.reset();
    this.runKind = kind;
    // Seeded per jelly: a spin about the whole scene's center of mass would
    // throw the jellies sideways instead of spinning each one in place.
    for (const body of this.simulation.bodies) {
      const particles = body.lattice.getParticles();
      const center = PhysicsDiagnostics.calculateCenterOfMass(particles);
      for (const particle of particles) {
        if (particle.isFixed) continue;
        if (kind === "push") {
          particle.velocity.set(-1.5, 0, 0);
        } else {
          const rx = particle.position.x - center.x;
          const rz = particle.position.z - center.z;
          particle.velocity.set(2 * rz, 0, -2 * rx);
        }
      }
    }
    return true;
  }

  setPlaybackSpeed(speed: PlaybackSpeed): void {
    if (![0.25, 0.5, 1].includes(speed)) throw new Error("Unsupported playback speed");
    if (this.playbackSpeed === speed) return;
    this.playbackSpeed = speed;
    this.simulation.timestep.reset();
  }

  stepOnce(onStep: (dt: number) => void = () => {}): boolean {
    if (!this.paused || this.suspended) return false;
    this.simulation.timestep.reset();
    const dt = this.simulation.timestep.fixedDeltaTime;
    this.simulation.world.step(dt);
    onStep(dt);
    return true;
  }

  setFrictionEnabled(enabled: boolean): void {
    this.frictionEnabled = enabled;
    this.simulation.world.floorFriction = enabled ? DEMO_FLOOR_FRICTION : 0;
  }

  setBodyCollisionEnabled(enabled: boolean): void {
    this.bodyCollisionEnabled = enabled;
    this.simulation.world.bodyCollisionEnabled = enabled;
  }

  /** Turning bonding off also releases what is already bonded. */
  setBondingEnabled(enabled: boolean): void {
    this.bondingEnabled = enabled;
    this.simulation.world.bodyBondingEnabled = enabled;
    if (!enabled) this.simulation.world.clearBonds();
  }

  setShapeRelaxationEnabled(enabled: boolean): void {
    this.shapeRelaxationEnabled = enabled;
    this.simulation.world.shapeRelaxationEnabled = enabled;
  }

  /** The two dials between clay and jelly. The world checks the range. */
  setShapeMemory(memory: number): void {
    this.simulation.world.shapeMemory = memory;
    this.shapeMemory = memory;
  }

  setShapeYield(strain: number): void {
    this.simulation.world.shapeYield = strain;
    this.shapeYield = strain;
  }

  setShapeStretchMost(most: number): void {
    this.simulation.world.shapeStretchMost = most;
    this.shapeStretchMost = most;
  }

  /**
   * Makes one body softer than the material it was built with, or puts it
   * back.
   *
   * A factor on compliance, which is inverse stiffness: three means a body
   * that gives three times as easily. Rest volumes are left rigid - a body
   * that can be squeezed smaller is not softer, it is compressible, and the
   * flowing shapes rely on volume being kept.
   *
   * Answers false for a body this session does not have.
   */
  setBodySoftness(bodyId: string, factor: number): boolean {
    if (!Number.isFinite(factor) || factor <= 0) {
      throw new Error("Softness factor must be finite and positive");
    }

    const body = this.simulation.bodies.find((one) => one.bodyId === bodyId);
    if (!body) return false;

    for (const link of body.constraints.structural) {
      link.compliance = this.material.structural * factor;
    }
    for (const link of body.constraints.shear) {
      link.compliance = this.material.shear * factor;
    }
    for (const link of body.constraints.bending) {
      link.compliance = this.material.bending * factor;
    }

    return true;
  }

  /** Releases every bond without changing the setting or restarting. */
  releaseBonds(): void {
    this.simulation.world.clearBonds();
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    this.simulation.timestep.reset();
  }

  setSuspended(suspended: boolean): void {
    if (this.suspended === suspended) return;
    this.suspended = suspended;
    this.simulation.timestep.reset();
  }

  /**
   * Restarts with a preset, or with explicit compliance values. Passing only a preset
   * returns to that preset's values, which is how the user leaves a custom material.
   */
  /**
   * Drops another jelly in without disturbing the ones already there.
   * Returns false when the scene is full.
   */
  addJelly(): boolean {
    if (this.jellyCount >= MAX_DEMO_JELLY_COUNT) return false;

    const world = this.simulation.world;
    // Reuse the first free slot, so a jelly removed from the middle leaves a
    // place for the next one rather than stacking them all at the end.
    const index = DEMO_JELLY_CENTERS.findIndex(
      (_, slot) => world.getBodyParticles(demoBodyId(slot)).length === 0,
    );

    if (index === -1) return false;

    this.simulation.bodies.push(
      addJellyBody(world, demoBodyId(index), DEMO_JELLY_CENTERS[index], this.material),
    );
    this.jellyCount = this.simulation.bodies.length;
    this.refreshWorldFromBodies();

    return true;
  }

  /**
   * Puts a jelly at a chosen place, outside the lab's eight slots.
   *
   * The lab offers a fixed set of starting places and a count to pick from
   * them; a shared world decides where a jelly goes itself, and how many it
   * holds is a question about cells rather than about slots. The id is the
   * first free one, so a jelly removed from the middle leaves its name for
   * the next.
   */
  addJellyAt(centre: Vector3): JellyBody | null {
    const world = this.simulation.world;

    let index = 0;
    while (world.getBodyParticles(demoBodyId(index)).length > 0) index++;

    const body = addJellyBody(world, demoBodyId(index), centre, this.material);
    this.simulation.bodies.push(body);
    this.jellyCount = this.simulation.bodies.length;
    this.refreshWorldFromBodies();

    return body;
  }

  /**
   * Takes one jelly out, leaving the rest as they are. The scene may end up
   * empty: there is an add button, so nothing needs to be kept back.
   */
  removeJelly(index: number): boolean {

    const [removed] = this.simulation.bodies.splice(index, 1);
    if (!removed) return false;

    this.simulation.world.removeBody(removed.bodyId);
    this.jellyCount = this.simulation.bodies.length;
    this.refreshWorldFromBodies();

    return true;
  }

  /** Settings that depend on which bodies exist right now. */
  private refreshWorldFromBodies(): void {
    const world = this.simulation.world;

    world.bondSettings = bondSettingsFor(this.material);
    world.setRelaxationLinks(
      this.simulation.bodies.flatMap((body) => body.constraints.structural),
    );
    world.setForgetLinks(this.simulation.bodies.flatMap(
      (body) => [...body.constraints.shear, ...body.constraints.bending],
    ));
  }

  /** Changes how many jellies the world holds and restarts, like a preset change does. */
  setJellyCount(count: number): void {
    if (!Number.isInteger(count) || count < 1 || count > MAX_DEMO_JELLY_COUNT) {
      throw new Error(`Jelly count must be an integer from 1 to ${MAX_DEMO_JELLY_COUNT}`);
    }
    this.jellyCount = count;
    this.reset();
  }

  reset(preset: MaterialPreset = this.preset, material?: MaterialSettings): void {
    const next = material ?? (preset === this.preset ? this.material : materialOf(preset));
    this.simulation.world.clear();
    // The factory always makes at least one; an empty scene drops it again.
    this.simulation = createDemoSimulation(next, Math.max(1, this.jellyCount));
    this.setFrictionEnabled(this.frictionEnabled);
    this.setBodyCollisionEnabled(this.bodyCollisionEnabled);
    this.setBondingEnabled(this.bondingEnabled);
    this.setShapeRelaxationEnabled(this.shapeRelaxationEnabled);
    this.setShapeMemory(this.shapeMemory);
    this.setShapeYield(this.shapeYield);
    this.setShapeStretchMost(this.shapeStretchMost);
    this.preset = preset;
    this.material = next;
    this.runKind = "free";
    this.manualInput = false;
    this.runId = this.nextRunId();

    if (this.jellyCount === 0) this.removeJelly(0);
  }

  advance(deltaTime: number, onStep: (dt: number) => void = () => {}): void {
    if (this.paused || this.suspended) return;
    if (!Number.isFinite(deltaTime) || deltaTime < 0) {
      throw new Error("Delta time must be a finite non-negative number");
    }
    const frameTime = Math.min(deltaTime, this.simulation.timestep.maxFrameTime);
    this.simulation.timestep.update(frameTime * this.playbackSpeed, (dt) => {
      const begin = performance.now();
      this.simulation.world.step(dt);
      this.lastStepMs = performance.now() - begin;
      onStep(dt);
    });
  }
}
