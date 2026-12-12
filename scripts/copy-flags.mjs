/**
 * Puts the country flags the game needs into `public/flags/`.
 *
 * The drawings come from the MIT-licensed `flag-icons` package, which carries
 * 278 of them. Only the codes `src/shared/countries.ts` lists are copied, and
 * the folder is not kept in version control - it is built from the package,
 * before `npm run dev` and `npm run build`, the way `dist/` is.
 *
 * A flag is read into a canvas through an `<img>`, and an SVG without width
 * and height has no size of its own there, so one is written in where the
 * package left it out.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "node_modules", "flag-icons", "flags", "4x3");
const into = join(root, "public", "flags");

const table = readFileSync(join(root, "src", "shared", "countries.ts"), "utf8");
const codes = [...table.matchAll(/^([A-Z]{2})\|/gm)].map(found => found[1].toLowerCase());

let held;
try { held = new Set(readdirSync(from)); }
catch { console.error("flag-icons is not installed; run npm install"); process.exit(0); }

rmSync(into, { recursive: true, force: true });
mkdirSync(into, { recursive: true });

let written = 0;
const missing = [];
for (const code of codes) {
  const name = `${code}.svg`;
  if (!held.has(name)) { missing.push(code); continue; }
  let drawing = readFileSync(join(from, name), "utf8");
  if (!/<svg[^>]*\swidth=/.test(drawing)) {
    drawing = drawing.replace(/<svg\b/, "<svg width=\"640\" height=\"480\"");
  }
  writeFileSync(join(into, name), drawing);
  written += 1;
}
console.log(`flags: ${written} copied${missing.length ? `, missing ${missing.join(" ")}` : ""}`);
