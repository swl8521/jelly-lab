import { mkdir, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { createServer } from "vite";

const output = resolve(process.argv[2] ?? "docs/physics/current-measurement.json");
const server = await createServer({ server: { middlewareMode: true }, appType: "custom" });
try {
  const { measureDemoBaseline } = await server.ssrLoadModule("/src/physics/diagnostics/measureDemoBaseline.ts");
  const report = {
    schemaVersion: 1,
    scenario: "demo-drop-30s",
    runs: [measureDemoBaseline(true), measureDemoBaseline(false)],
  };
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(report, null, 2) + "\n");
  console.log(`Saved measurement: ${output}`);
  for (const run of report.runs) console.log(JSON.stringify({ correction: run.settings.correctionEnabled, ...run.summary }, null, 2));
} finally {
  await server.close();
}
