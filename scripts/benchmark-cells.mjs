import { cpus } from "node:os";
import { writeFileSync } from "node:fs";
import { createServer } from "vite";

/**
 * What the unattended part of a world costs.
 *
 * The stage-4 criterion is that a region with nobody in it does not use CPU.
 * This drops jellies across a world far wider than anyone's sight and steps
 * it three ways: everybody watched, one watcher, nobody at all.
 *
 * It builds its own room, so the running one is never touched.
 */
const args = new Map(process.argv.slice(2).map((arg) => {
  const [key, ...value] = arg.replace(/^--/, "").split("=");
  return [key, value.length ? value.join("=") : "true"];
}));
const bodies = Number(args.get("bodies") ?? 8);
const steps = Number(args.get("steps") ?? 240);
const warmup = Number(args.get("warmup") ?? 60);
const out = args.get("out") ?? null;

if (
  !Number.isInteger(bodies) || bodies < 1 || bodies > 64
 || !Number.isInteger(steps) || steps < 30 || steps > 2000
 || !Number.isInteger(warmup) || warmup < 0 || warmup > 600
) {
  throw new Error("Use --bodies=1..64, --steps=30..2000, --warmup=0..600, --out=path.json");
}

const report = {
  timestamp: new Date().toISOString(),
  cpu: cpus()[0]?.model,
  node: process.version,
  conditions: { bodies, steps, warmup, physicsHz: 60, sleeping: "방 기본값" },
  results: [],
};

const loader = await createServer({
  configFile: false,
  server: { middlewareMode: true },
  appType: "custom",
  optimizeDeps: { noDiscovery: true, include: [] },
});

try {
  const { SharedWorld } = await loader.ssrLoadModule("/src/shared/SharedWorld.ts");
  const { createWorldBounds } = await loader.ssrLoadModule("/src/physics/WorldBounds.ts");
  const { cellKeyOf } = await loader.ssrLoadModule("/src/shared/aoi.ts");

  /** A fresh room each time, so one run does not inherit another's shapes. */
  const build = () => {
    const world = new SharedWorld({
      bounds: createWorldBounds(400, { interestRadius: 12 }),
      random: () => 0.5,
    });
    for (let i = 0; i < bodies; i++) world.addJelly(`client-${i}`);
    return world;
  };

  const far = cellKeyOf(300, 0);

  const cases = [
    { name: "모두 관전", cells: () => [cellKeyOf(0, 0)] },
    { name: "멀리 한 명", cells: () => [far] },
    { name: "아무도 없음", cells: () => [] },
  ];

  for (const { name, cells } of cases) {
    const world = build();
    world.setWatchedCells(cells());
    for (let i = 0; i < warmup; i++) world.advance(1 / 60);

    const at = performance.now();
    for (let i = 0; i < steps; i++) {
      world.setWatchedCells(cells());
      world.advance(1 / 60);
    }
    const msPerStep = (performance.now() - at) / steps;

    report.results.push({
      case: name,
      frozen: world.frozenCount,
      bodies,
      msPerStep: Number(msPerStep.toFixed(4)),
    });
    console.log(`${name}: ${msPerStep.toFixed(4)} ms/step, 정지 ${world.frozenCount}/${bodies}`);
  }

  const [all, one, none] = report.results;
  report.results = {
    cases: report.results,
    // What the empty world still costs next to the watched one: the point of
    // the stage is that this is a small fraction, not that it is zero.
    emptyShareOfWatched: Number((none.msPerStep / all.msPerStep).toFixed(3)),
    oneWatcherShareOfWatched: Number((one.msPerStep / all.msPerStep).toFixed(3)),
  };
  console.log(JSON.stringify(report.results, null, 2));

  if (out) {
    writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`→ ${out}`);
  }
} finally {
  await loader.close();
}
