import { cpus } from "node:os";
import { writeFileSync } from "node:fs";
import { createServer } from "vite";

/**
 * What crowding costs, by dragging one jelly through a room.
 *
 * A room's step cost is not how many jellies it holds. A room left alone is
 * nearly free whatever it holds, because every jelly is asleep; what costs is
 * how many are *awake*, and a jelly shoved by its neighbour wakes up. So the
 * question a cap cannot answer is how far apart the room puts people.
 *
 * One jelly is carried in a circle through the middle, as a player would, and
 * this counts how many others that wakes. `--spread` lays the room out by
 * hand instead of letting it choose, to separate "how many" from "how close".
 *
 * Each case is run twice, because one run of this is worth several ms of
 * noise. It builds its own rooms, so the running room is never touched.
 */
const args = new Map(process.argv.slice(2).map((arg) => {
  const [key, ...value] = arg.replace(/^--/, "").split("=");
  return [key, value.length ? value.join("=") : "true"];
}));
const seconds = Number(args.get("seconds") ?? 30);
const rounds = Number(args.get("rounds") ?? 2);
const out = args.get("out") ?? null;

if (
  !Number.isInteger(seconds) || seconds < 5 || seconds > 300
  || !Number.isInteger(rounds) || rounds < 1 || rounds > 10
) {
  throw new Error("Use --seconds=5..300, --rounds=1..10, --out=<file>");
}

/** The 60Hz step budget. A tick is 50ms, which is three of these. */
const BUDGET_MS = 1000 / 60;

/**
 * capacity, arena half extent, and the spacing to lay the room out at by hand.
 * `null` for the half extent means the room's own size, which is what runs.
 */
const CASES = [
  [8, 7, 0],
  [16, 7, 0],
  [8, null, 0],
  [16, null, 0],
  [16, null, 6],
  [24, null, 4],
];

const loader = await createServer({
  configFile: false,
  server: { middlewareMode: true },
  appType: "custom",
  optimizeDeps: { noDiscovery: true, include: [] },
});

function percentile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)];
}

try {
  const { SharedWorld } = await loader.ssrLoadModule("/src/shared/SharedWorld.ts");
  const { cellKeyOf } = await loader.ssrLoadModule("/src/shared/aoi.ts");
  const { createWorldBounds, DEFAULT_SHARED_ROOM_BOUNDS } =
    await loader.ssrLoadModule("/src/physics/WorldBounds.ts");

  /** Moves a body so its middle sits at this place, velocity and all. */
  function carry(body, to, share = 1) {
    const points = body.lattice.getParticles();
    const centre = { x: 0, y: 0, z: 0 };
    for (const point of points) {
      centre.x += point.position.x / points.length;
      centre.y += point.position.y / points.length;
      centre.z += point.position.z / points.length;
    }
    for (const point of points) {
      point.position.x += (to.x - centre.x) * share;
      point.position.y += (to.y - centre.y) * share;
      point.position.z += (to.z - centre.z) * share;
      if (share === 1) {
        point.previousPosition.copy(point.position);
        point.predictedPosition.copy(point.position);
      }
    }
  }

  function measure(capacity, halfExtent, spread) {
    const bounds = halfExtent === null
      ? createWorldBounds(DEFAULT_SHARED_ROOM_BOUNDS.halfExtent, { roomCapacity: capacity })
      : createWorldBounds(halfExtent, { roomCapacity: capacity });
    const world = new SharedWorld({ bounds, random: () => 0.5 });
    let joined = 0;
    while (joined < capacity && world.addJelly(`client-${joined}`) !== null) joined++;
    world.setWatchedCells([cellKeyOf(0, 0)]);

    const engine = world.session.simulation.world;
    const bodies = world.session.simulation.bodies;

    if (spread > 0) {
      const columns = Math.ceil(Math.sqrt(bodies.length));
      bodies.forEach((body, i) => carry(body, {
        x: (i % columns - (columns - 1) / 2) * spread,
        y: bodies[0].lattice.getParticles()[0].position.y,
        z: (Math.floor(i / columns) - (columns - 1) / 2) * spread,
      }));
    }

    for (let i = 0; i < 120; i++) world.advance(1 / 60);
    const sleepingWhenLeftAlone = engine.sleepingBodyCount;

    const dragged = bodies[0];
    const times = [];
    const awake = [];
    const steps = seconds * 60;

    for (let i = 0; i < steps; i++) {
      // Round the arena and back through the middle: the dragged jelly goes
      // where the player takes it and the others are shoved aside.
      const angle = (i / steps) * Math.PI * 4;
      carry(dragged, {
        x: Math.cos(angle) * (bounds.halfExtent / 3),
        y: 1,
        z: Math.sin(angle) * (bounds.halfExtent / 3),
      }, 0.2);
      engine.wakeBody(dragged.bodyId);

      const at = performance.now();
      world.advance(1 / 60);
      times.push(performance.now() - at);
      awake.push(world.snapshot().bodies.length - engine.sleepingBodyCount);
    }

    const p95 = percentile(times, 0.95);

    return {
      capacity,
      arenaHalfExtent: bounds.halfExtent,
      arenaIsTheRoomsOwn: halfExtent === null,
      layout: spread > 0 ? `${spread} 간격으로 직접 배치` : "방이 고른 자리",
      held: world.snapshot().bodies.length,
      sleepingWhenLeftAlone,
      meanAwakeWhileDragged: Number(
        (awake.reduce((sum, n) => sum + n, 0) / awake.length).toFixed(1),
      ),
      meanMs: Number((times.reduce((sum, n) => sum + n, 0) / times.length).toFixed(3)),
      p95Ms: Number(p95.toFixed(3)),
      withinBudget: p95 <= BUDGET_MS,
      // A 50ms tick runs three steps, so this is what one tick spends.
      perTickMs: Number((p95 * 3).toFixed(2)),
    };
  }

  const report = {
    timestamp: new Date().toISOString(),
    cpu: cpus()[0]?.model,
    node: process.version,
    conditions: {
      seconds, rounds, physicsHz: 60, snapshotHz: 20,
      budgetMs: Number(BUDGET_MS.toFixed(3)),
      tickMs: 50,
      drag: "젤리 하나를 아레나 둘레로 두 바퀴",
    },
    results: [],
  };

  for (let round = 1; round <= rounds; round++) {
    for (const [capacity, halfExtent, spread] of CASES) {
      const row = { round, ...measure(capacity, halfExtent, spread) };
      report.results.push(row);
      console.log(
        `${round}회차 ${row.held}개 반경 ${row.arenaHalfExtent} ${row.layout}`
        + `: 깨어있는 ${row.meanAwakeWhileDragged}개, 평균 ${row.meanMs}ms, p95 ${row.p95Ms}ms`,
      );
    }
  }

  if (out) {
    writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`→ ${out}`);
  }
} finally {
  await loader.close();
}
