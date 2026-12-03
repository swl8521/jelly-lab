import { cpus } from "node:os";
import { writeFileSync } from "node:fs";
import { createServer } from "vite";

// Isolated server-physics experiment: never changes the running room or its eight-body cap.
const args = new Map(process.argv.slice(2).map(arg => {
  const [key,...value] = arg.replace(/^--/, "").split("=");
  return [key, value.length ? value.join("=") : "true"];
}));
const counts = (args.get("counts") ?? "1,4,8,12,16,24,32").split(",").map(Number);
const steps = Number(args.get("steps") ?? 180), warmup = Number(args.get("warmup") ?? 60);
const scale = Number(args.get("scale") ?? 2), layout = args.get("layout") ?? "touching";
if (counts.some(n => !Number.isInteger(n) || n<1 || n>64) || !counts.length
 || !Number.isInteger(steps) || steps<30 || steps>1200 || !Number.isInteger(warmup) || warmup<0 || warmup>600
 || !Number.isFinite(scale) || scale<1 || scale>2 || !["spaced", "touching"].includes(layout)) {
  throw new Error("Use --counts=1,4,8,12,16 (1..64), --steps=30..1200, --warmup=0..600, --scale=1..2, --layout=touching|spaced");
}
const report = {timestamp:new Date().toISOString(), cpu:cpus()[0]?.model, node:process.version,
  conditions: {counts, steps, warmup, scale, layout, sleeping: false, solverIterations: 5, physicsHz: 60, snapshotHz: 20},
  results: [], stopReason: null,
};
// Do not load the normal Vite config: that would also create an unrelated shared-room timer.
const loader = await createServer({configFile: false, server: {middlewareMode: true}, appType: "custom", optimizeDeps: {noDiscovery: true, include: []}});
try {
  const {createDemoSimulation, addJellyBody, DEMO_BODY_COLLISION_RADIUS}=await loader.ssrLoadModule("/src/physics/createDemoSimulation.ts");
  const {materialOf}=await loader.ssrLoadModule("/src/physics/materialPresets.ts");
  const {scaleRest}=await loader.ssrLoadModule("/src/physics/JellyGrowth.ts");
  const {Vector3}=await loader.ssrLoadModule("/src/physics/math/Vector3.ts");
  const {PhysicsDiagnostics}=await loader.ssrLoadModule("/src/physics/diagnostics/PhysicsDiagnostics.ts");
  console.log(JSON.stringify({cpu: report.cpu,...report.conditions}));
  for (const count of counts) {
    const {world}=createDemoSimulation();
    world.clear();
    world.bodyBondingEnabled = false;
    world.sleepEnabled = false;
    const columns = Math.ceil(Math.sqrt(count)), rows = Math.ceil(count/columns);
    const spacing = scale+(layout === "touching" ? .02 : .35);
    world.wallHalfExtent = Math.max(7, Math.max(columns, rows)*spacing/2+.3);
    const bodies = Array.from({length: count},(_, i) => {
      const center = new Vector3((i%columns-(columns-1)/2)*spacing, scale/2+.02,(Math.floor(i/columns)-(rows-1)/2)*spacing);
      const body = addJellyBody(world, `load-${i}`, center, materialOf("standard"));
      scaleRest(body, scale);
      for (const p of body.lattice.getParticles()) {
        p.position.sub(center).multiplyScalar(scale).add(center);
        p.previousPosition.copy(p.position);
        p.predictedPosition.copy(p.position);
      }
      world.setBodyCollisionRadius(body.bodyId, DEMO_BODY_COLLISION_RADIUS*scale);
      return body;
    });
    const timings = [];
    let finite = true;
    for (let frame = -warmup;frame<steps;frame++) {
      // Keep deformation active instead of measuring an entirely asleep scene.
      if ((frame+warmup)%30 === 0) bodies.forEach((body, b) => body.lattice.getParticles().forEach((p, i) => {
        p.velocity.x += 0.08 * Math.sin(i + b);
        p.velocity.y += 0.15 * (1 + Math.cos(i * 0.7 + b));
        p.velocity.z += 0.08 * Math.cos(i + b);
      }));
      const begin = performance.now();
      world.step(1/60);
      if (frame >= 0) timings.push(performance.now()-begin);
    }
    const sorted = [...timings].sort((a, b) => a-b);
    const mean = timings.reduce((s, v) => s+v,0)/steps, p95 = sorted[Math.ceil(steps*.95)-1];
    for (const body of bodies) for (const p of body.lattice.getParticles()) finite &&= [p.position.x, p.position.y, p.position.z].every(Number.isFinite);
    const errors = PhysicsDiagnostics.calculateVolumeConstraintErrors(bodies.flatMap(b => b.constraints.volume));
    const snapshot = {version: 4, epoch: 0, sequence: 1, step: steps, simulationTime: steps/60, stepMs: mean,
      bodies: bodies.map((body, i) => ({id: body.bodyId, owner: i+1, color: null, scale, fed: 0,
        positions: body.lattice.getParticles().flatMap(p => [p.position.x, p.position.y, p.position.z]),
      })), pieces: [], piecesToFull: 19, scaleLimit: 2, divisionAt: 2,
    };
    let encoded = "";
    const begin = performance.now();
    for (let i = 0;i<20;i++) encoded = JSON.stringify(snapshot);
    const encodeMs = (performance.now()-begin)/20;
    const bytes = Buffer.byteLength(encoded);
    const row = {jellies: count, particles: count*64, arenaHalfExtent: world.wallHalfExtent,
      meanStepMs: +mean.toFixed(3), p95StepMs: +p95.toFixed(3), maxStepMs: +sorted.at(-1).toFixed(3),
      stepBudgetMs: +(1000/60).toFixed(3), p95BudgetPercent: +(p95/(1000/60)*100).toFixed(1),
      snapshotBytes: bytes, encodeMs: +encodeMs.toFixed(3), rawKiBpsPerClientAt20Hz: +(bytes*20/1024).toFixed(1),
      finite, invertedTetrahedra: errors.invertedTetrahedronCount, averageRelativeVolumeError: errors.averageRelativeVolumeError,
    };
    report.results.push(row);
    console.log(JSON.stringify(row));
    if (args.get("keep-going") !== "true" && (p95>1000/60 || !finite || errors.invertedTetrahedronCount>0)) {
      report.stopReason = `Stopped at ${count}: fixed-step CPU budget or shape quality exceeded. Use --keep-going only to measure overload.`;
      console.log(report.stopReason);
      break;
    }
  }
} finally {
  await loader.close();
}
if (args.has("out")) writeFileSync(args.get("out"), JSON.stringify(report, null,2)+"\n", {flag: "wx"});
