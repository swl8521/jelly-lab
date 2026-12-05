import { createDemoSimulation } from "../createDemoSimulation";
import { PhysicsDiagnostics } from "./PhysicsDiagnostics";

/**
 * `roundness` is which body is being measured. It defaults to the cube the
 * saved baselines were taken on rather than to the body the game now uses:
 * a baseline is a record of a run, and a record whose subject changed
 * under it is not one. A measurement of the round body goes in its own
 * file beside the old ones - see `docs/physics/README.md`.
 */
export function measureDemoBaseline(correctionEnabled: boolean, roundness: number = 0) {
  const { world, lattice, timestep, constraints } = createDemoSimulation(
    "standard", 1, roundness,
  );
  world.angularMomentumCorrectionEnabled = correctionEnabled;
  // Measurements must keep stepping the jelly for the whole run, or the
  // samples after it settles would just repeat the moment it fell asleep and
  // would not compare with the recorded baselines.
  world.sleepEnabled = false;
  const dt = timestep.fixedDeltaTime;
  const steps = 1800;
  const referenceStep = 120;
  const particles = world.getParticles();
  const heading = () => {
    let x = 0;
    let z = 0;
    for (let y = 0; y < lattice.resolution; y++) {
      for (let k = 0; k < lattice.resolution; k++) {
        const a = lattice.getParticle(0, y, k).position;
        const b = lattice.getParticle(lattice.resolution - 1, y, k).position;
        x += b.x - a.x;
        z += b.z - a.z;
      }
    }
    if (Math.hypot(x, z) < 1e-8) throw new Error("Projected lattice heading is undefined");
    return Math.atan2(z, x);
  };
  let previousHeading = heading();
  let yaw = 0;
  let referenceYaw = 0;
  let referencePositions = particles.map((particle) => particle.position.clone());
  let firstContactStep: number | null = null;
  let minHeight = Infinity;
  let maxAbsAngularMomentumY = 0;
  let maxRelativeVolumeError = 0;
  let maxAverageRelativeVolumeError = 0;
  let maxInvertedTetrahedronCount = 0;
  let maxDisplacementAfter2s = 0;
  let maxAbsYawAfter2s = 0;
  let maxKineticEnergyLast5s = 0;
  let lastUnsettledStep = 0;
  const samples = [];

  for (let step = 0; step <= steps; step++) {
    if (step > 0) timestep.update(dt, (fixedDt) => world.step(fixedDt));
    const currentHeading = heading();
    const delta = currentHeading - previousHeading;
    yaw += Math.atan2(Math.sin(delta), Math.cos(delta));
    previousHeading = currentHeading;
    const snapshot = PhysicsDiagnostics.capture(particles, world.getConstraints());
    let maxSpeed = 0;
    for (const particle of particles) {
      if (![particle.position.x, particle.position.y, particle.position.z,
        particle.velocity.x, particle.velocity.y, particle.velocity.z].every(Number.isFinite)) {
        throw new Error(`Non-finite particle state at step ${step}`);
      }
      minHeight = Math.min(minHeight, particle.position.y);
      maxSpeed = Math.max(maxSpeed, particle.velocity.length());
      if (firstContactStep === null && particle.position.y <= world.floorHeight) firstContactStep = step;
    }
    maxAbsAngularMomentumY = Math.max(maxAbsAngularMomentumY, Math.abs(snapshot.angularMomentum.y));
    maxRelativeVolumeError = Math.max(maxRelativeVolumeError, snapshot.maxRelativeVolumeError);
    maxAverageRelativeVolumeError = Math.max(maxAverageRelativeVolumeError, snapshot.averageRelativeVolumeError);
    maxInvertedTetrahedronCount = Math.max(maxInvertedTetrahedronCount, snapshot.invertedTetrahedronCount);
    if (snapshot.kineticEnergy > 1e-6 || maxSpeed > 1e-4) lastUnsettledStep = step;
    if (step >= 1500) maxKineticEnergyLast5s = Math.max(maxKineticEnergyLast5s, snapshot.kineticEnergy);
    if (step === referenceStep) {
      referencePositions = particles.map((particle) => particle.position.clone());
      referenceYaw = yaw;
    }
    if (step >= referenceStep) {
      maxAbsYawAfter2s = Math.max(maxAbsYawAfter2s, Math.abs(yaw - referenceYaw));
      particles.forEach((particle, index) => {
        const origin = referencePositions[index];
        maxDisplacementAfter2s = Math.max(maxDisplacementAfter2s, Math.hypot(
          particle.position.x - origin.x, particle.position.y - origin.y, particle.position.z - origin.z,
        ));
      });
    }
    if (step % 60 === 0) samples.push({ step, time: step * dt, yawRadians: yaw, maxSpeed, ...snapshot });
  }

  return {
    settings: {
      correctionEnabled, fixedDeltaTime: dt, duration: steps * dt,
      particleCount: world.particleCount, constraintCount: world.constraintCount,
      solverIterations: world.solverIterations, floorHeight: world.floorHeight,
      floorFriction: world.floorFriction,
      gravity: world.gravity, resolution: lattice.resolution, size: lattice.size,
      initialCenter: { x: 2, y: 3, z: 0 }, particleMass: 1,
      solver: "XPBD",
      compliance: Object.fromEntries(Object.entries(constraints).map(([name, group]) => [name, group[0].compliance])),
    },
    summary: {
      firstContactTime: firstContactStep === null ? null : firstContactStep * dt,
      minHeight, maxAbsAngularMomentumY, maxRelativeVolumeError,
      maxAverageRelativeVolumeError, maxInvertedTetrahedronCount,
      maxDisplacementAfter2s, maxAbsYawAfter2sRadians: maxAbsYawAfter2s,
      finalYawRadians: yaw, maxKineticEnergyLast5s,
      // Retrospective: all remaining samples through 30s satisfy both thresholds.
      settledFromTime: lastUnsettledStep === steps ? null : (lastUnsettledStep + 1) * dt,
    },
    samples,
  };
}
