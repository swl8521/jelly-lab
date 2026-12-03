import { cpus } from "node:os";
import { writeFileSync } from "node:fs";
import { createServer } from "vite";

/**
 * Whether food survives a world nobody could cross, and what it costs.
 *
 * A fixed number of morsels spread over the whole world is what this
 * replaced: at a half extent of 2000 that was 577 paces between one morsel
 * and the next, with a jelly one pace wide, so growing stopped. Food is
 * stocked region by region now, which keeps it within reach at any size but
 * puts more of it in each message.
 *
 * It builds its own rooms, so the running room is never touched.
 */
const args = new Map(process.argv.slice(2).map((arg) => {
  const [key, ...value] = arg.replace(/^--/, "").split("=");
  return [key, value.length ? value.join("=") : "true"];
}));
const sizes = (args.get("sizes") ?? "14,200,2000").split(",").map(Number);
const steps = Number(args.get("steps") ?? 120);
const out = args.get("out") ?? null;

if (
  !sizes.length || sizes.some((n) => !Number.isFinite(n) || n < 3 || n > 2000)
  || !Number.isInteger(steps) || steps < 1 || steps > 6000
) {
  throw new Error("Use --sizes=14,200 (3..2000), --steps=1..6000, --out=<file>");
}

const loader = await createServer({
  configFile: false,
  server: { middlewareMode: true },
  appType: "custom",
  optimizeDeps: { noDiscovery: true, include: [] },
});

try {
  const { SharedWorld } = await loader.ssrLoadModule("/src/shared/SharedWorld.ts");
  const { createWorldBounds } = await loader.ssrLoadModule("/src/physics/WorldBounds.ts");
  const { encodeSnapshot } = await loader.ssrLoadModule("/src/shared/snapshotCodec.ts");
  const { cellKeyOf } = await loader.ssrLoadModule("/src/shared/aoi.ts");

  const report = {
    timestamp: new Date().toISOString(),
    cpu: cpus()[0]?.model,
    node: process.version,
    conditions: { sizes, steps, snapshotHz: 20, budgetKiBPerSecond: 200 },
    results: [],
  };

  for (const halfExtent of sizes) {
    const world = new SharedWorld({ bounds: createWorldBounds(halfExtent) });
    const at = { x: 0, z: 0 };
    world.setView("mine", at);
    world.addJelly("mine");
    const cell = cellKeyOf(at.x, at.z);
    world.setWatchedCells([cell]);
    for (let i = 0; i < 60; i++) world.advance(1 / 60);

    const seen = [...world.snapshotsByCell([cell]).values()][0];
    const nearest = seen.pieces.length === 0
      ? Number.POSITIVE_INFINITY
      : Math.min(...seen.pieces.map((piece) => Math.hypot(piece.x - at.x, piece.z - at.z)));
    const bytes = encodeSnapshot(seen).byteLength;

    const begin = performance.now();
    for (let i = 0; i < steps; i++) world.advance(1 / 60);
    const stepMs = (performance.now() - begin) / steps;

    const row = {
      halfExtent,
      morselsHeld: world.snapshot().pieces.length,
      morselsSent: seen.pieces.length,
      nearestMorsel: Number(nearest.toFixed(2)),
      snapshotBytes: bytes,
      kiBPerSecond: Number(((bytes * 20) / 1024).toFixed(1)),
      meanStepMs: Number(stepMs.toFixed(3)),
    };
    report.results.push(row);
    console.log(
      `반경 ${halfExtent}: 가장 가까운 먹이 ${row.nearestMorsel}, 보낸 먹이 ${row.morselsSent}개, `
      + `${row.kiBPerSecond} KiB/s, 스텝 ${row.meanStepMs}ms`,
    );
  }

  if (out) {
    writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`→ ${out}`);
  }
} finally {
  await loader.close();
}
