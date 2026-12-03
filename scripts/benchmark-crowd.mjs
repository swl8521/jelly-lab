import { cpus } from "node:os";
import { writeFileSync } from "node:fs";
import { createServer } from "vite";

/**
 * What a crowd in one cell costs, and what the far ring saves.
 *
 * The stage-5 criterion is that p95 stays inside the 60Hz budget even when
 * everybody stands in the same place. Two knobs decide that: how many jellies
 * one cell may hold, and how often the ones further away are sent.
 *
 * The crowd is built at the physics layer, because a room caps at eight and
 * places them where it likes: the question here is what N in one spot costs,
 * which is what the cap is then set from.
 *
 * It builds its own worlds, so the running room is never touched.
 */
const args = new Map(process.argv.slice(2).map((arg) => {
  const [key, ...value] = arg.replace(/^--/, "").split("=");
  return [key, value.length ? value.join("=") : "true"];
}));
const counts = (args.get("counts") ?? "4,8,12,16,20,24").split(",").map(Number);
const steps = Number(args.get("steps") ?? 300);
const warmup = Number(args.get("warmup") ?? 60);
const shown = Number(args.get("shown") ?? 24);
const near = Number(args.get("near") ?? 8);
const out = args.get("out") ?? null;

if (
  !counts.length || counts.some((n) => !Number.isInteger(n) || n < 1 || n > 64)
 || !Number.isInteger(steps) || steps < 60 || steps > 5000
 || !Number.isInteger(warmup) || warmup < 0 || warmup > 600
 || !Number.isInteger(shown) || shown < 1 || shown > 64
 || !Number.isInteger(near) || near < 0 || near > shown
) {
  throw new Error(
    "Use --counts=4,8,16 (1..64), --steps=60..5000, --warmup=0..600, --shown=1..64, --near=0..shown",
  );
}

/** The 60Hz step budget, which is what p95 is measured against. */
const BUDGET_MS = 1000 / 60;

const report = {
  timestamp: new Date().toISOString(),
  cpu: cpus()[0]?.model,
  node: process.version,
  conditions: {
    counts, steps, warmup, shown, near,
    physicsHz: 60, snapshotHz: 20, budgetMs: Number(BUDGET_MS.toFixed(3)),
    layout: "한 셀 안에 맞닿게",
  },
  results: {},
};

const loader = await createServer({
  configFile: false,
  server: { middlewareMode: true },
  appType: "custom",
  optimizeDeps: { noDiscovery: true, include: [] },
});

function percentile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))];
}

try {
  const { createDemoSimulation, addJellyBody, DEMO_BODY_COLLISION_RADIUS } =
    await loader.ssrLoadModule("/src/physics/createDemoSimulation.ts");
  const { materialOf } = await loader.ssrLoadModule("/src/physics/materialPresets.ts");
  const { Vector3 } = await loader.ssrLoadModule("/src/physics/math/Vector3.ts");
  const { SharedWorld } = await loader.ssrLoadModule("/src/shared/SharedWorld.ts");
  const { encodeSnapshot } = await loader.ssrLoadModule("/src/shared/snapshotCodec.ts");
  const { createWorldBounds, DEFAULT_CELL_CAPACITY } =
    await loader.ssrLoadModule("/src/physics/WorldBounds.ts");
  const { AOI_CELL_SIZE, cellKeyOf } = await loader.ssrLoadModule("/src/shared/aoi.ts");

  const crowding = [];

  for (const count of counts) {
    const { world } = createDemoSimulation();
    world.clear();
    world.bodyBondingEnabled = false;

    // Shoulder to shoulder, and all of it inside one cell: this is the worst
    // case a per-cell cap exists to bound.
    const columns = Math.ceil(Math.sqrt(count));
    const spacing = 1.02;
    const bodies = Array.from({ length: count }, (_, i) => {
      const centre = new Vector3(
        (i % columns - (columns - 1) / 2) * spacing,
        0.52,
        (Math.floor(i / columns) - (columns - 1) / 2) * spacing,
      );
      const body = addJellyBody(world, `crowd-${i}`, centre, materialOf("standard"));
      world.setBodyCollisionRadius(body.bodyId, DEMO_BODY_COLLISION_RADIUS);
      return body;
    });

    const spread = (columns - 1) * spacing;
    const times = [];

    for (let frame = -warmup; frame < steps; frame++) {
      // Keep them deforming rather than measuring a scene that has settled.
      if ((frame + warmup) % 30 === 0) {
        bodies.forEach((body, b) => body.lattice.getParticles().forEach((p, i) => {
          p.velocity.x += 0.08 * Math.sin(i + b);
          p.velocity.y += 0.15 * (1 + Math.cos(i * 0.7 + b));
          p.velocity.z += 0.08 * Math.cos(i + b);
        }));
      }

      const at = performance.now();
      world.step(1 / 60);
      if (frame >= 0) times.push(performance.now() - at);
    }

    const p95 = percentile(times, 0.95);
    crowding.push({
      count,
      fitsInOneCell: spread <= AOI_CELL_SIZE,
      meanMs: Number((times.reduce((sum, n) => sum + n, 0) / times.length).toFixed(4)),
      p95Ms: Number(p95.toFixed(4)),
      withinBudget: p95 <= BUDGET_MS,
    });
    console.log(
      `${count}개 한 곳: p95 ${p95.toFixed(3)}ms ${p95 <= BUDGET_MS ? "예산 내" : "예산 초과"}`,
    );
  }

  const fits = crowding.filter((row) => row.withinBudget).map((row) => row.count);
  const largest = fits.length ? Math.max(...fits) : 0;

  // The real room, filled to its own limit: what a full arena costs the
  // server now that the limit is what measurement allows rather than eight.
  const full = new SharedWorld({ random: () => 0.5 });
  let joined = 0;
  while (full.addJelly(`client-${joined++}`) !== null && joined < 200) { /* until refused */ }
  full.setWatchedCells([cellKeyOf(0, 0)]);
  for (let i = 0; i < warmup; i++) full.advance(1 / 60);

  const roomTimes = [];
  for (let i = 0; i < steps; i++) {
    const at = performance.now();
    full.advance(1 / 60);
    roomTimes.push(performance.now() - at);
  }

  const roomP95 = percentile(roomTimes, 0.95);
  const defaultRoom = {
    held: full.snapshot().bodies.length,
    capacity: full.bounds.roomCapacity,
    meanMs: Number((roomTimes.reduce((sum, n) => sum + n, 0) / roomTimes.length).toFixed(4)),
    p95Ms: Number(roomP95.toFixed(4)),
    withinBudget: roomP95 <= BUDGET_MS,
  };
  console.log(`기본 방 ${defaultRoom.held}개 가득: p95 ${roomP95.toFixed(3)}ms`);

  // What the far ring costs when it goes out every message rather than every
  // fourth. A room caps at eight and spawns them all within sight of each
  // other, so the tiers are projected from a real snapshot: `shown` bodies in
  // a complete message, `near` of them in the messages between.
  const world = new SharedWorld({
    bounds: createWorldBounds(400, { interestRadius: 200, nearRadius: 12 }),
    random: () => 0.5,
  });
  let asked = 0;
  while (world.addJelly(`client-${asked++}`) !== null && asked < 64) { /* until refused */ }
  world.advance(1);

  const middle = cellKeyOf(0, 0);
  const sized = (snapshot, bodies) => ({
    ...snapshot,
    near: bodies === shown ? undefined : true,
    bodies: Array.from({ length: bodies }, (_, i) => ({
      ...snapshot.bodies[i % snapshot.bodies.length],
      id: `shown-${i}`,
    })),
  });

  let everyMessage = 0;
  let tiered = 0;
  const ticks = 200;

  for (let tick = 0; tick < ticks; tick++) {
    world.advance(1 / 20);
    const [whole] = [...world.snapshotsByCell([middle]).values()];

    everyMessage += encodeSnapshot(sized(whole, shown)).byteLength;
    tiered += encodeSnapshot(sized(whole, tick % 4 === 0 ? shown : near)).byteLength;
  }

  const kib = (bytes) => Number((((bytes / ticks) * 20) / 1024).toFixed(1));

  report.results = {
    crowding,
    largestCrowdWithinBudget: largest,
    defaultRoom,
    defaultCellCapacity: DEFAULT_CELL_CAPACITY,
    traffic: {
      shown,
      near,
      everyMessageKiBPerSecond: kib(everyMessage),
      tieredKiBPerSecond: kib(tiered),
      saved: Number((1 - tiered / everyMessage).toFixed(3)),
    },
  };
  console.log(JSON.stringify(
    { largestCrowdWithinBudget: largest, traffic: report.results.traffic }, null, 2,
  ));

  if (out) {
    writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`→ ${out}`);
  }
} finally {
  await loader.close();
}
