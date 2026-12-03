import { cpus } from "node:os";
import { writeFileSync } from "node:fs";
import { createServer } from "vite";

/**
 * What one watcher is sent per second, as bytes and as text.
 *
 * The stage-3 budget is 200 KiB/s for a client that can see 24 jellies. This
 * measures the payload itself, not the socket's framing: a frame header is a
 * handful of bytes next to a snapshot, and TCP is the same either way.
 *
 * It builds its own room, so the running one is never touched.
 */
const args = new Map(process.argv.slice(2).map((arg) => {
  const [key, ...value] = arg.replace(/^--/, "").split("=");
  return [key, value.length ? value.join("=") : "true"];
}));
const bodies = Number(args.get("bodies") ?? 24);
const hz = Number(args.get("hz") ?? 20);
const ticks = Number(args.get("ticks") ?? 200);
const out = args.get("out") ?? null;

if (
  !Number.isInteger(bodies) || bodies < 1 || bodies > 64
 || !Number.isFinite(hz) || hz < 1 || hz > 60
 || !Number.isInteger(ticks) || ticks < 20 || ticks > 2000
) {
  throw new Error("Use --bodies=1..64, --hz=1..60, --ticks=20..2000, --out=path.json");
}

const report = {
  timestamp: new Date().toISOString(),
  cpu: cpus()[0]?.model,
  node: process.version,
  conditions: { bodies, snapshotHz: hz, ticks, budgetKiBPerSecond: 200 },
  results: {},
};

const loader = await createServer({
  configFile: false,
  server: { middlewareMode: true },
  appType: "custom",
  optimizeDeps: { noDiscovery: true, include: [] },
});

try {
  const { SharedWorld } = await loader.ssrLoadModule("/src/shared/SharedWorld.ts");
  const { encodeSnapshot } = await loader.ssrLoadModule("/src/shared/snapshotCodec.ts");
  const { createWorldBounds } = await loader.ssrLoadModule("/src/physics/WorldBounds.ts");

  // A world wide enough to hold them, and a sight long enough to see all of
  // them: this measures the payload, not the interest filter.
  const world = new SharedWorld({ bounds: createWorldBounds(60, { interestRadius: 200 }) });
  for (let i = 0; i < bodies; i++) world.addJelly(`watcher-${i}`);
  world.advance(1);

  const held = world.snapshot().bodies.length;

  /**
   * The same room seen as if it held more jellies.
   *
   * A room caps at eight today, and the budget is written for a client that
   * can see 24. Repeating the jellies it does have, each under its own id,
   * measures what that client would be sent: the payload is the same shape
   * either way, and every jelly in it came out of a real simulation.
   */
  const widen = (snapshot) => {
    if (bodies <= snapshot.bodies.length) return snapshot;
    return {
      ...snapshot,
      bodies: Array.from({ length: bodies }, (_, i) => ({
        ...snapshot.bodies[i % snapshot.bodies.length],
        id: `shown-${i}`,
      })),
    };
  };

  let bytes = 0;
  let text = 0;
  let encodeMs = 0;
  let stringifyMs = 0;
  let roomBytes = 0;
  let roomText = 0;

  for (let tick = 0; tick < ticks; tick++) {
    world.advance(1 / hz);
    const room = world.snapshot();
    const snapshot = widen(room);

    let at = performance.now();
    bytes += encodeSnapshot(snapshot).byteLength;
    encodeMs += performance.now() - at;

    at = performance.now();
    text += Buffer.byteLength(JSON.stringify(snapshot), "utf8");
    stringifyMs += performance.now() - at;

    roomBytes += encodeSnapshot(room).byteLength;
    roomText += Buffer.byteLength(JSON.stringify(room), "utf8");
  }

  const perTickBytes = bytes / ticks;
  const perTickText = text / ticks;
  const shown = bodies;

  report.results = {
    ...report.results,
    bodiesInRoom: held,
    bodiesShown: shown,
    roomBytesPerTick: Math.round(roomBytes / ticks),
    roomBinaryKiBPerSecond: Number((((roomBytes / ticks) * hz) / 1024).toFixed(1)),
    roomTextKiBPerSecond: Number((((roomText / ticks) * hz) / 1024).toFixed(1)),
    bytesPerTick: Math.round(perTickBytes),
    textPerTick: Math.round(perTickText),
    bytesPerBody: Math.round(perTickBytes / shown),
    binaryKiBPerSecond: Number(((perTickBytes * hz) / 1024).toFixed(1)),
    textKiBPerSecond: Number(((perTickText * hz) / 1024).toFixed(1)),
    ratio: Number((perTickText / perTickBytes).toFixed(2)),
    encodeMsPerTick: Number((encodeMs / ticks).toFixed(4)),
    stringifyMsPerTick: Number((stringifyMs / ticks).toFixed(4)),
  };
  report.results.withinBudget = report.results.binaryKiBPerSecond <= 200;

  console.log(JSON.stringify(report.results, null, 2));
  if (out) {
    writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`→ ${out}`);
  }
} finally {
  await loader.close();
}
