import { performance } from "node:perf_hooks";
import { createServer } from "vite";

// Headless CPU microbenchmark, not a browser FPS or GPU measurement.
const loader = await createServer({ server: { middlewareMode: true }, appType: "custom", optimizeDeps: { noDiscovery: true, include: [] } });
try {
  const { ParticleLattice } = await loader.ssrLoadModule("/src/physics/ParticleLattice.ts");
  const { LatticeConstraintBuilder } = await loader.ssrLoadModule("/src/physics/constraints/LatticeConstraintBuilder.ts");
  const { ParticleColorField } = await loader.ssrLoadModule("/src/objects/ParticleColorField.ts");
  const { Jelly } = await loader.ssrLoadModule("/src/objects/Jelly.ts");
  const { encodePigment, decodePigment } = await loader.ssrLoadModule("/src/objects/PigmentMixing.ts");
  const { Color } = await import("spectral.js");
  const hexOf = (rgb) => "#" + [rgb.r, rgb.g, rgb.b].map((x) => {
    const encoded = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, encoded)) * 255).toString(16).padStart(2, "0");
  }).join("");
  for (const [a, b] of [["#ffff00", "#0000ff"], ["#000000", "#ffffff"], ["#f0d58c", "#7fc8d8"]]) {
    const encode = (hex) => {
      const [r, g, b] = new Color(hex).lRGB;
      return encodePigment({ r, g, b });
    };
    const first = encode(a), second = encode(b);
    const combined = first.map((value, i) => (value + second[i]) / 2);
    console.log(`${a} + ${b}: ${hexOf(decodePigment(combined, { r: 0, g: 0, b: 0 }))}`);
  }
  for (const count of [1, 4, 8]) {
    const lattices = Array.from({ length: count }, () => new ParticleLattice(4));
    const jellies = lattices.map((lattice) => new Jelly(lattice));
    try {
      const assignments = lattices.flatMap((lattice) => [
        { particles: lattice.getParticles().slice(0, 32), color: { r: 1, g: 1, b: 0 } },
        { particles: lattice.getParticles().slice(32), color: { r: 0, g: 0, b: 1 } },
      ]);
      const field = new ParticleColorField(assignments);
      const links = lattices.flatMap((lattice) => LatticeConstraintBuilder.createStructuralConstraints(lattice));
      let diffusionMs = 0, repaintMs = 0;
      const frames = 120;
      for (let frame = -30; frame < frames; frame++) {
        const start = performance.now();
        field.diffuseWithin(links, 1 / 60);
        const middle = performance.now();
        jellies.forEach((jelly, i) => jelly.updateColors(field, lattices[i].getParticles()));
        const end = performance.now();
        if (frame >= 0) { diffusionMs += middle - start; repaintMs += end - middle; }
      }
      console.log(JSON.stringify({ jellies: count, particles: count * 64, frames, diffusionMsPerStep: diffusionMs / frames, repaintMsPerUpdate: repaintMs / frames }));
    } finally { jellies.forEach((jelly) => jelly.dispose()); }
  }
} finally { await loader.close(); }
